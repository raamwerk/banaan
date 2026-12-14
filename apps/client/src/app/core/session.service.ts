import { Service, computed, inject, signal } from '@angular/core';
import { normalizeUsername, USERNAME_PATTERN } from '@banaan/crypto/identity';
import type { RegistrationCredential, SessionResponse, Tokens } from '@banaan/protocol';
import { API, ApiError, KSF } from './api/api';
import { CRYPTO_ENGINE, EngineError } from './crypto/crypto-engine';
import { PlatformService } from './platform.service';
import { ServerConfig } from './server-config';
import { DEFAULT_PREFERENCES, type DeviceRecord, LOCAL_STORE, type Preferences, type StoredAccount } from './storage/local-store';

/**
 * Session state machine (docs/architecture/client.md):
 *   booting → server (native, no server configured) → setup (fresh instance) | signin → unlocked
 *   unlocked ⇄ locked
 */
export type SessionState = 'booting' | 'server' | 'setup' | 'signin' | 'locked' | 'unlocked';

export class SessionError extends Error {
  constructor(
    public readonly kind: 'wrong-credentials' | 'invalid-username' | 'offline' | 'rate-limited' | 'rejected' | 'recovery-key' | 'uncertain',
  ) {
    super(kind);
    this.name = 'SessionError';
  }
}

function mapApiError(e: unknown): never {
  if (e instanceof ApiError) {
    if (e.code === 'network') throw new SessionError('offline');
    if (e.code === 'rate_limited') throw new SessionError('rate-limited');
    if (e.code === 'login_failed') throw new SessionError('wrong-credentials');
    throw new SessionError('rejected');
  }
  throw e;
}

@Service()
export class SessionService {
  private readonly api = inject(API);
  private readonly engine = inject(CRYPTO_ENGINE);
  private readonly store = inject(LOCAL_STORE);
  private readonly platform = inject(PlatformService);
  private readonly server = inject(ServerConfig);

  readonly state = signal<SessionState>('booting');
  readonly account = signal<StoredAccount | undefined>(undefined);
  readonly preferences = signal<Preferences>(DEFAULT_PREFERENCES);
  /** Recovery key text to show once (after signup or recovery); cleared when acknowledged. */
  readonly pendingRecoveryKit = signal<string | undefined>(undefined);
  /** True when the kit is shown because the server outcome is unknown (see failFlow). */
  readonly recoveryKitUncertain = signal(false);
  /** False while the server is unreachable (vault is read-only from cache). */
  readonly online = signal(true);
  readonly isAdmin = computed(() => this.account()?.isAdmin ?? false);

  private deviceId = '';
  /** Incremented on every lock; async work started before a lock must not resurrect state. */
  private lockEpoch = 0;
  private accessToken: string | undefined;
  private accessExpiresAt = 0;

  constructor() {
    this.api.setTokenProvider({
      accessToken: () => (this.accessExpiresAt > Date.now() ? this.accessToken : undefined),
      renew: (rejected?: string) => this.renew(rejected),
    });
  }

  async boot(): Promise<void> {
    const device = (await this.store.get<DeviceRecord>('device')) ?? { deviceId: crypto.randomUUID() };
    await this.store.set('device', device);
    this.deviceId = device.deviceId;
    this.preferences.set({ ...DEFAULT_PREFERENCES, ...(await this.store.get<Preferences>('preferences')) });
    this.server.url.set(this.preferences().serverUrl ?? '');
    const account = await this.store.get<StoredAccount>('account');
    if (account) {
      this.account.set(account);
      this.state.set('locked');
      return;
    }
    await this.chooseEntry();
  }

  /** Decides between server setup, first-admin setup and sign-in. */
  async chooseEntry(): Promise<void> {
    if (this.platform.needsServerUrl && !this.preferences().serverUrl) {
      this.state.set('server');
      return;
    }
    try {
      const info = await this.api.instance();
      this.online.set(true);
      this.state.set(info.registration === 'bootstrap' ? 'setup' : 'signin');
    } catch {
      this.online.set(false);
      this.state.set('signin');
    }
  }

  /**
   * Back to the server-address step (native shells), e.g. after a typo or a move. Only while no
   * account is stored on this device: a stored account and its keys belong to its server, so
   * switching then would need a sign-out first.
   */
  changeServer(): void {
    if (!this.platform.needsServerUrl || this.account() || this.pendingRecoveryKit() || this.authInFlight() > 0) return;
    if (this.state() !== 'signin' && this.state() !== 'setup') return;
    this.state.set('server');
  }

  async savePreferences(patch: Partial<Preferences>): Promise<void> {
    const next = { ...this.preferences(), ...patch };
    this.preferences.set(next);
    this.server.url.set(next.serverUrl ?? '');
    await this.store.set('preferences', next);
  }

  // --- signup / login / recovery -----------------------------------------------------------------

  private parseUsername(input: string): string {
    const u = normalizeUsername(input);
    if (!USERNAME_PATTERN.test(u)) throw new SessionError('invalid-username');
    return u;
  }

  /** Sign-in / sign-up / recovery flows running now; the server must not change under them. */
  readonly authInFlight = signal(0);

  private async inFlight<T>(flow: () => Promise<T>): Promise<T> {
    this.authInFlight.update((n) => n + 1);
    try {
      return await flow();
    } finally {
      this.authInFlight.update((n) => n - 1);
    }
  }

  register(usernameInput: string, password: string, credential: RegistrationCredential): Promise<void> {
    return this.inFlight(() => this.registerFlow(usernameInput, password, credential));
  }

  login(usernameInput: string, password: string): Promise<void> {
    return this.inFlight(() => this.loginFlow(usernameInput, password));
  }

  recover(usernameInput: string, recoveryKeyText: string, newPassword: string): Promise<void> {
    return this.inFlight(() => this.recoverFlow(usernameInput, recoveryKeyText, newPassword));
  }

  private async registerFlow(usernameInput: string, password: string, credential: RegistrationCredential): Promise<void> {
    const username = this.parseUsername(usernameInput);
    const userId = crypto.randomUUID();
    const vaultId = crypto.randomUUID();
    let kit: string | undefined;
    let sent = false;
    try {
      const { registrationRequest } = await this.engine.registerStart(password);
      const { registrationResponse } = await this.api.registerStart({ username, credential, registrationRequest });
      const r = await this.engine.registerFinish({ username, userId, deviceId: this.deviceId, vaultId, registrationResponse });
      kit = r.recoveryKeyText;
      sent = true;
      const session = await this.api.registerFinish({
        username,
        userId,
        credential,
        registrationRecord: r.registrationRecord,
        ksf: KSF,
        keys: r.keys,
        recoveryAuthKey: r.recoveryAuthKey,
        personalVault: r.personalVault,
        deviceName: this.platform.deviceName(),
      });
      this.expectIdentity(session, userId, username);
      await this.adoptSession(session, r.localUnlock);
      this.pendingRecoveryKit.set(kit);
    } catch (e) {
      await this.failFlow(e, sent ? kit : undefined);
    }
  }

  private async loginFlow(usernameInput: string, password: string): Promise<void> {
    const username = this.parseUsername(usernameInput);
    try {
      const { startLoginRequest } = await this.engine.loginStart(password);
      const { loginId, loginResponse } = await this.api.loginStart({ username, startLoginRequest });
      const fin = await this.engine.loginFinish({ username, loginResponse });
      if (!fin) throw new SessionError('wrong-credentials');
      const session = await this.api.loginFinish({ loginId, finishLoginRequest: fin.finishLoginRequest, deviceName: this.platform.deviceName() });
      this.expectIdentity(session, undefined, username);
      const { localUnlock } = await this.engine.loginComplete({ userId: session.account.userId, deviceId: this.deviceId, keys: session.account.keys });
      await this.adoptSession(session, localUnlock);
    } catch (e) {
      await this.failFlow(e);
    }
  }

  private async recoverFlow(usernameInput: string, recoveryKeyText: string, newPassword: string): Promise<void> {
    const username = this.parseUsername(usernameInput);
    let started;
    try {
      started = await this.engine.recoveryStart({ recoveryKeyText, newPassword });
    } catch {
      throw new SessionError('recovery-key');
    }
    let kit: string | undefined;
    let sent = false;
    try {
      const s = await this.api.recoveryStart({ username, recoveryAuthKey: started.recoveryAuthKey, registrationRequest: started.registrationRequest });
      // The engine verifies s.keys against the private keys it decrypts with the recovery key
      // and signs the finish request with the account signing key.
      const r = await this.engine.recoveryFinish({
        username,
        userId: s.userId,
        deviceId: this.deviceId,
        wrappedAccountKeyRecovery: s.wrappedAccountKeyRecovery,
        registrationResponse: s.registrationResponse,
        keys: s.keys,
        challengeId: s.challengeId,
        challenge: s.challenge,
      });
      kit = r.newRecoveryKeyText;
      sent = true;
      const session = await this.api.recoveryFinish({
        username,
        recoveryAuthKey: started.recoveryAuthKey,
        registrationRecord: r.registrationRecord,
        ksf: KSF,
        wrappedAccountKeyPassword: r.wrappedAccountKeyPassword,
        newWrappedAccountKeyRecovery: r.newWrappedAccountKeyRecovery,
        newRecoveryAuthKey: r.newRecoveryAuthKey,
        deviceName: this.platform.deviceName(),
        challengeId: s.challengeId,
        signature: r.signature,
      });
      this.expectIdentity(session, s.userId, username);
      await this.adoptSession(session, r.localUnlock);
      this.pendingRecoveryKit.set(kit);
    } catch (e) {
      await this.failFlow(e, sent ? kit : undefined);
    }
  }

  /** The server must return the identity we asked for (crypto audit #2, I3). */
  private expectIdentity(session: SessionResponse, userId: string | undefined, username: string): void {
    const a = session.account;
    if ((userId && a.userId !== userId) || a.username !== username || !Number.isSafeInteger(a.passwordEpoch) || a.passwordEpoch < 0) {
      throw new SessionError('rejected');
    }
  }

  /**
   * Common failure handling for signup/login/recovery. If a NEW recovery key was already sent to
   * the server and the outcome is unknown (network error, 5xx, or failure after the server
   * accepted), the kit is kept and shown so it can never be silently lost (crypto audit #2, M1).
   */
  private async failFlow(e: unknown, sentKit?: string): Promise<never> {
    await this.engine.lock();
    const definitive = e instanceof SessionError || (e instanceof ApiError && e.code !== 'network' && e.code !== 'server_error');
    if (sentKit && !definitive) {
      this.recoveryKitUncertain.set(true);
      this.pendingRecoveryKit.set(sentKit);
      throw new SessionError('uncertain');
    }
    if (e instanceof SessionError) throw e;
    // Crypto failures (tampered/malformed server data) are reported as a generic rejection.
    if (e instanceof EngineError) throw new SessionError('rejected');
    mapApiError(e);
  }

  acknowledgeRecoveryKit(): void {
    this.pendingRecoveryKit.set(undefined);
    this.recoveryKitUncertain.set(false);
  }

  // --- unlock / lock ---------------------------------------------------------------------------

  /** Offline-capable unlock with the master password (SECURITY.md §4.5). */
  async unlock(password: string): Promise<void> {
    const acc = this.account();
    if (!acc) throw new SessionError('rejected');
    const ok = await this.engine.unlockLocal({ userId: acc.userId, deviceId: this.deviceId, password, record: acc.localUnlock, keys: acc.keys });
    if (!ok) throw new SessionError('wrong-credentials');
    this.state.set('unlocked');
    void this.resumeSession();
  }

  /**
   * Locks immediately (state, token and UI first, synchronously), then wipes the worker. An
   * in-flight token refresh may finish sealing its new refresh token first (bounded wait), so a
   * lock never throws away a rotated token. The engine kills the worker if it does not respond.
   */
  async lock(): Promise<void> {
    this.lockEpoch++;
    this.accessToken = undefined;
    this.accessExpiresAt = 0;
    if (this.state() === 'unlocked') this.state.set('locked');
    const locks = (globalThis.navigator as Navigator | undefined)?.locks;
    const waitForRefresh = locks ? locks.request('banaan-refresh', async () => undefined) : Promise.resolve();
    await Promise.race([waitForRefresh, new Promise((r) => setTimeout(r, 3_000))]);
    if (this.state() !== 'unlocked') await this.engine.lock();
  }

  async logout(): Promise<void> {
    try {
      if (this.accessToken) await this.api.logout();
    } catch {
      /* best effort */
    }
    await this.forget();
    await this.chooseEntry();
  }

  /** Removes the account from this device (keeps device id and preferences). */
  private async forget(): Promise<void> {
    this.accessToken = undefined;
    this.accessExpiresAt = 0;
    await this.engine.lock();
    await this.store.clearAccount();
    this.account.set(undefined);
  }

  // --- tokens ------------------------------------------------------------------------------------

  private async adoptSession(session: SessionResponse, localUnlock: StoredAccount['localUnlock']): Promise<void> {
    const a = session.account;
    const stored: StoredAccount = {
      userId: a.userId,
      username: a.username,
      isAdmin: a.isAdmin,
      passwordEpoch: a.passwordEpoch,
      keys: a.keys,
      localUnlock,
      sealedRefresh: await this.engine.sealRefresh(this.deviceId, session.tokens.refreshToken),
    };
    await this.store.clearAccount();
    await this.store.set('account', stored);
    this.account.set(stored);
    this.setAccess(session.tokens);
    this.online.set(true);
    this.state.set('unlocked');
  }

  private setAccess(tokens: Tokens): void {
    this.accessToken = tokens.accessToken;
    // Renew a little early to avoid using a token at the edge of expiry.
    this.accessExpiresAt = tokens.accessExpiresAt - 30_000;
  }

  /** After a local unlock: renew the session in the background and check the password epoch. */
  private async resumeSession(): Promise<void> {
    const token = await this.renew();
    if (!token) return;
    try {
      const server = await this.api.account();
      const local = this.account();
      if (!Number.isSafeInteger(server.passwordEpoch)) return;
      if (local && server.passwordEpoch > local.passwordEpoch) {
        // Password was changed / recovered elsewhere: this device's local unlock is stale.
        await this.forget();
        await this.chooseEntry();
      }
    } catch {
      /* offline: keep working from cache */
    }
  }

  /**
   * Renews the access token with the sealed refresh token. Serialized across tabs with the Web
   * Locks API so concurrent rotations never trigger the server's reuse detection (SECURITY.md §5).
   */
  renew(rejected?: string): Promise<string | undefined> {
    const run = async (): Promise<string | undefined> => {
      if (this.state() !== 'unlocked') return undefined;
      // Another caller (or tab) may already have renewed: reuse a token that was not rejected.
      if (this.accessToken && this.accessToken !== rejected && this.accessExpiresAt > Date.now()) return this.accessToken;
      const epoch = this.lockEpoch;
      const acc = await this.store.get<StoredAccount>('account');
      if (!acc?.sealedRefresh || epoch !== this.lockEpoch) return undefined;
      let refreshToken: string;
      try {
        refreshToken = await this.engine.openRefresh(this.deviceId, acc.sealedRefresh);
      } catch {
        return undefined;
      }
      let tokens: Tokens;
      try {
        tokens = await this.api.refresh(refreshToken);
      } catch (e) {
        if (e instanceof ApiError && e.code === 'unauthorized') {
          // Session revoked or expired: sign in again (data stays on the server).
          await this.forget();
          await this.chooseEntry();
        } else if (e instanceof ApiError && e.code === 'network') {
          this.online.set(false);
        }
        // Rate limits / server errors: keep the device signed in and retry later (audit #2, L5).
        return undefined;
      }
      // lock() waits for this Web Lock before wiping the worker, so sealing still works even if
      // the user locked meanwhile: the rotated refresh token is never lost.
      const sealedRefresh = await this.engine.sealRefresh(this.deviceId, tokens.refreshToken);
      await this.store.set('account', { ...acc, sealedRefresh });
      this.account.set({ ...acc, sealedRefresh });
      if (epoch !== this.lockEpoch || this.state() !== 'unlocked') return undefined; // locked meanwhile
      this.setAccess(tokens);
      this.online.set(true);
      return tokens.accessToken;
    };
    const locks = (globalThis.navigator as Navigator | undefined)?.locks;
    return locks ? locks.request('banaan-refresh', run) : run();
  }
}
