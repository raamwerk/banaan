import * as opaque from '@serenity-kit/opaque';
import type { Account, AccountKeyBundle, ItemRecord, SessionResponse, Tokens, Vault } from '@banaan/protocol';
import { recoveryFinishMessage } from '@banaan/protocol/constants';
import { type Api, ApiError, type InviteInfo, KSF, type SessionInfo, type TokenProvider } from './api';

/**
 * In-browser mock of the Banaan server for local UI development (`pnpm dev:mock`) and unit tests.
 * It runs the REAL OPAQUE server code over in-memory state, mirrors the server's rules
 * (bootstrap/invites, single-use login state, refresh rotation, revisions, conflicts), and is
 * only bundled in the `mock` build configuration (see environments/). Never used in production.
 */
export const MOCK_BOOTSTRAP_TOKEN = 'mock-bootstrap-token-for-local-development-only';

interface UserRec {
  id: string;
  username: string;
  isAdmin: boolean;
  record: string;
  epoch: number;
  keys: AccountKeyBundle;
  recoveryVerifier: string;
}
interface SessionRec {
  id: string;
  userId: string;
  deviceName: string;
  access: string;
  refresh: string;
  accessExp: number;
  createdAt: number;
  lastUsedAt: number;
}

const rnd = (prefix: string) =>
  prefix +
  btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');

const fromB64Url = (t: string) => {
  const b = t.replaceAll('-', '+').replaceAll('_', '/');
  return Uint8Array.from(atob(b + '='.repeat((4 - (b.length % 4)) % 4)), (c) => c.charCodeAt(0));
};

async function verifyEd25519(publicKey: string, signature: string, message: string): Promise<boolean> {
  try {
    const key = await crypto.subtle.importKey('raw', fromB64Url(publicKey), { name: 'Ed25519' }, false, ['verify']);
    return await crypto.subtle.verify('Ed25519', key, fromB64Url(signature), new TextEncoder().encode(message));
  } catch {
    return false;
  }
}

export interface MockApiOptions {
  /** Artificial latency so loading states and animations can be seen. */
  latencyMs?: number;
}

export class MockApi implements Api {
  private readonly ready = opaque.ready;
  private readonly setup: Promise<string>;
  private tokens?: TokenProvider;
  readonly db = {
    users: new Map<string, UserRec>(),
    sessions: new Map<string, SessionRec>(),
    retired: new Map<string, string>(),
    pending: new Map<string, { username: string; userId?: string; state: string; exp: number }>(),
    challenges: new Map<string, { userId: string; challenge: string; exp: number }>(),
    invites: new Map<string, { id: string; code: string; createdAt: number; expiresAt: number; usedBy?: string }>(),
    vaults: new Map<string, { id: string; revision: number; meta: string; createdAt: number; members: Map<string, { role: Vault['role']; key: string }> }>(),
    items: new Map<string, Map<string, ItemRecord>>(),
  };

  constructor(private readonly options: MockApiOptions = {}) {
    this.setup = this.ready.then(() => opaque.server.createSetup());
  }

  setTokenProvider(provider: TokenProvider): void {
    this.tokens = provider;
  }

  private async delay(): Promise<void> {
    if (this.options.latencyMs) await new Promise((r) => setTimeout(r, this.options.latencyMs));
  }

  private fail(code: ApiError['code'], status: number): never {
    throw new ApiError(code, status);
  }

  /** Authenticates like the server, including one transparent renewal on 401. */
  private async authed(): Promise<SessionRec> {
    await this.delay();
    const find = (token: string | undefined) =>
      [...this.db.sessions.values()].find((s) => s.access === token && s.accessExp > Date.now());
    const token = this.tokens?.accessToken();
    let s = find(token);
    if (!s && this.tokens) s = find(await this.tokens.renew(token));
    if (!s) this.fail('unauthorized', 401);
    return s;
  }

  private userByName(username: string) {
    return [...this.db.users.values()].find((u) => u.username === username);
  }

  private toAccount(u: UserRec): Account {
    return { userId: u.id, username: u.username, isAdmin: u.isAdmin, ksf: KSF, passwordEpoch: u.epoch, keys: u.keys };
  }

  private newSession(userId: string, deviceName: string): Tokens {
    const now = Date.now();
    const s: SessionRec = {
      id: crypto.randomUUID(),
      userId,
      deviceName,
      access: rnd('bna_'),
      refresh: rnd('bnr_'),
      accessExp: now + 15 * 60_000,
      createdAt: now,
      lastUsedAt: now,
    };
    this.db.sessions.set(s.id, s);
    return { sessionId: s.id, accessToken: s.access, accessExpiresAt: s.accessExp, refreshToken: s.refresh, refreshExpiresAt: now + 30 * 86_400_000 };
  }

  private credentialValid(c: { kind: 'bootstrap'; token: string } | { kind: 'invite'; code: string }): boolean {
    if (c.kind === 'bootstrap') return this.db.users.size === 0 && c.token === MOCK_BOOTSTRAP_TOKEN;
    const inv = [...this.db.invites.values()].find((i) => i.code === c.code);
    return !!inv && !inv.usedBy && inv.expiresAt > Date.now();
  }

  private member(vaultId: string, userId: string) {
    const v = this.db.vaults.get(vaultId);
    const m = v?.members.get(userId);
    if (!v || !m) this.fail('not_found', 404);
    return { v, m };
  }

  // --- API ---------------------------------------------------------------------------------

  async instance() {
    await this.delay();
    return { protocol: 1 as const, registration: this.db.users.size ? ('invite' as const) : ('bootstrap' as const) };
  }

  registerStart: Api['registerStart'] = async (req) => {
    await this.delay();
    if (!this.credentialValid(req.credential)) this.fail('registration_failed', 400);
    const { registrationResponse } = opaque.server.createRegistrationResponse({
      serverSetup: await this.setup,
      userIdentifier: req.username,
      registrationRequest: req.registrationRequest,
    });
    return { registrationResponse };
  };

  registerFinish: Api['registerFinish'] = async (req) => {
    await this.delay();
    if (!this.credentialValid(req.credential) || this.userByName(req.username)) this.fail('registration_failed', 400);
    const u: UserRec = {
      id: req.userId,
      username: req.username,
      isAdmin: req.credential.kind === 'bootstrap',
      record: req.registrationRecord,
      epoch: 0,
      keys: req.keys,
      recoveryVerifier: req.recoveryAuthKey,
    };
    this.db.users.set(u.id, u);
    if (req.credential.kind === 'invite') {
      const code = req.credential.code;
      const inv = [...this.db.invites.values()].find((i) => i.code === code)!;
      inv.usedBy = u.id;
    }
    this.db.vaults.set(req.personalVault.id, {
      id: req.personalVault.id,
      revision: 0,
      meta: req.personalVault.encryptedMeta,
      createdAt: Date.now(),
      members: new Map([[u.id, { role: 'owner', key: req.personalVault.wrappedVaultKey }]]),
    });
    this.db.items.set(req.personalVault.id, new Map());
    return { tokens: this.newSession(u.id, req.deviceName), account: this.toAccount(u) } satisfies SessionResponse;
  };

  loginStart: Api['loginStart'] = async (req) => {
    await this.delay();
    const u = this.userByName(req.username);
    const { serverLoginState, loginResponse } = opaque.server.startLogin({
      serverSetup: await this.setup,
      userIdentifier: req.username,
      registrationRecord: u?.record ?? null,
      startLoginRequest: req.startLoginRequest,
      identifiers: { client: req.username },
    });
    const loginId = crypto.randomUUID();
    this.db.pending.set(loginId, { username: req.username, ...(u ? { userId: u.id } : {}), state: serverLoginState, exp: Date.now() + 60_000 });
    return { loginId, loginResponse };
  };

  loginFinish: Api['loginFinish'] = async (req) => {
    await this.delay();
    const p = this.db.pending.get(req.loginId);
    this.db.pending.delete(req.loginId);
    if (!p || p.exp < Date.now() || !p.userId) this.fail('login_failed', 401);
    try {
      opaque.server.finishLogin({ serverLoginState: p.state, finishLoginRequest: req.finishLoginRequest, identifiers: { client: p.username } });
    } catch {
      this.fail('login_failed', 401);
    }
    const u = this.db.users.get(p.userId)!;
    return { tokens: this.newSession(u.id, req.deviceName), account: this.toAccount(u) };
  };

  refresh = async (refreshToken: string) => {
    await this.delay();
    const s = [...this.db.sessions.values()].find((x) => x.refresh === refreshToken);
    if (!s) {
      // Reuse of a rotated token revokes that session (same as the server).
      const sessionId = this.db.retired.get(refreshToken);
      if (sessionId) this.db.sessions.delete(sessionId);
      this.fail('unauthorized', 401);
    }
    this.db.retired.set(refreshToken, s.id);
    s.access = rnd('bna_');
    s.refresh = rnd('bnr_');
    s.accessExp = Date.now() + 15 * 60_000;
    s.lastUsedAt = Date.now();
    return { sessionId: s.id, accessToken: s.access, accessExpiresAt: s.accessExp, refreshToken: s.refresh, refreshExpiresAt: Date.now() + 30 * 86_400_000 };
  };

  logout = async () => {
    const s = await this.authed();
    this.db.sessions.delete(s.id);
  };

  account = async () => {
    const s = await this.authed();
    return this.toAccount(this.db.users.get(s.userId)!);
  };

  recoveryStart: Api['recoveryStart'] = async (req) => {
    await this.delay();
    const u = this.userByName(req.username);
    if (!u || u.recoveryVerifier !== req.recoveryAuthKey) this.fail('recovery_failed', 400);
    const { registrationResponse } = opaque.server.createRegistrationResponse({
      serverSetup: await this.setup,
      userIdentifier: u.username,
      registrationRequest: req.registrationRequest,
    });
    const challengeId = crypto.randomUUID();
    const challenge = rnd('').slice(0, 43);
    this.db.challenges.set(challengeId, { userId: u.id, challenge, exp: Date.now() + 5 * 60_000 });
    return { userId: u.id, wrappedAccountKeyRecovery: u.keys.wrappedAccountKeyRecovery, keys: u.keys, registrationResponse, challengeId, challenge };
  };

  recoveryFinish: Api['recoveryFinish'] = async (req) => {
    await this.delay();
    const u = this.userByName(req.username);
    if (!u || u.recoveryVerifier !== req.recoveryAuthKey) this.fail('recovery_failed', 400);
    const ch = this.db.challenges.get(req.challengeId);
    this.db.challenges.delete(req.challengeId);
    if (!ch || ch.userId !== u.id || ch.exp < Date.now()) this.fail('recovery_failed', 400);
    const message = recoveryFinishMessage({
      userId: u.id,
      challengeId: req.challengeId,
      challenge: ch.challenge,
      registrationRecord: req.registrationRecord,
      wrappedAccountKeyPassword: req.wrappedAccountKeyPassword,
      newWrappedAccountKeyRecovery: req.newWrappedAccountKeyRecovery,
      newRecoveryAuthKey: req.newRecoveryAuthKey,
    });
    if (!(await verifyEd25519(u.keys.signPublicKey, req.signature, message))) this.fail('recovery_failed', 400);
    u.record = req.registrationRecord;
    u.epoch += 1;
    u.recoveryVerifier = req.newRecoveryAuthKey;
    u.keys = { ...u.keys, wrappedAccountKeyPassword: req.wrappedAccountKeyPassword, wrappedAccountKeyRecovery: req.newWrappedAccountKeyRecovery };
    for (const [id, s] of this.db.sessions) if (s.userId === u.id) this.db.sessions.delete(id);
    return { tokens: this.newSession(u.id, req.deviceName), account: this.toAccount(u) };
  };

  sessions = async (): Promise<SessionInfo[]> => {
    const me = await this.authed();
    return [...this.db.sessions.values()]
      .filter((s) => s.userId === me.userId)
      .map((s) => ({ id: s.id, deviceName: s.deviceName, createdAt: s.createdAt, lastUsedAt: s.lastUsedAt, current: s.id === me.id }));
  };

  revokeSession = async (id: string) => {
    const me = await this.authed();
    const s = this.db.sessions.get(id);
    if (!s || s.userId !== me.userId) this.fail('not_found', 404);
    this.db.sessions.delete(id);
  };

  private async admin() {
    const s = await this.authed();
    if (!this.db.users.get(s.userId)?.isAdmin) this.fail('forbidden', 403);
    return s;
  }

  invites = async (): Promise<InviteInfo[]> => {
    await this.admin();
    return [...this.db.invites.values()].map((i) => ({ id: i.id, createdAt: i.createdAt, expiresAt: i.expiresAt, used: !!i.usedBy }));
  };

  createInvite = async (days: number) => {
    await this.admin();
    const inv = { id: crypto.randomUUID(), code: rnd('bni_'), createdAt: Date.now(), expiresAt: Date.now() + days * 86_400_000 };
    this.db.invites.set(inv.id, inv);
    return { id: inv.id, code: inv.code, expiresAt: inv.expiresAt };
  };

  revokeInvite = async (id: string) => {
    await this.admin();
    const inv = this.db.invites.get(id);
    if (!inv || inv.usedBy) this.fail('not_found', 404);
    this.db.invites.delete(id);
  };

  vaults = async (): Promise<Vault[]> => {
    const s = await this.authed();
    return [...this.db.vaults.values()]
      .filter((v) => v.members.has(s.userId))
      .map((v) => {
        const m = v.members.get(s.userId)!;
        return { id: v.id, role: m.role, revision: v.revision, wrappedVaultKey: m.key, encryptedMeta: v.meta, updatedAt: v.createdAt };
      });
  };

  createVault: Api['createVault'] = async (nv) => {
    const s = await this.authed();
    if (this.db.vaults.has(nv.id)) this.fail('conflict', 409);
    this.db.vaults.set(nv.id, { id: nv.id, revision: 0, meta: nv.encryptedMeta, createdAt: Date.now(), members: new Map([[s.userId, { role: 'owner', key: nv.wrappedVaultKey }]]) });
    this.db.items.set(nv.id, new Map());
  };

  items = async (vaultId: string, since: number) => {
    const s = await this.authed();
    const { v } = this.member(vaultId, s.userId);
    const items = [...(this.db.items.get(vaultId)?.values() ?? [])].filter((i) => i.revision > since).sort((a, b) => a.revision - b.revision);
    return { revision: v.revision, items, hasMore: false };
  };

  private write(vaultId: string, userId: string) {
    const { v, m } = this.member(vaultId, userId);
    if (m.role === 'read') this.fail('forbidden', 403);
    return v;
  }

  putItem = async (vaultId: string, itemId: string, ciphertext: string, baseRevision: number) => {
    const s = await this.authed();
    const v = this.write(vaultId, s.userId);
    const items = this.db.items.get(vaultId)!;
    const existing = items.get(itemId);
    v.revision += 1;
    if (baseRevision === 0 ? existing : !existing || existing.revision !== baseRevision || existing.ciphertext === null) {
      this.fail('conflict', 409);
    }
    items.set(itemId, { id: itemId, revision: v.revision, ciphertext, updatedAt: Date.now() });
    return v.revision;
  };

  deleteItem = async (vaultId: string, itemId: string, baseRevision: number) => {
    const s = await this.authed();
    const v = this.write(vaultId, s.userId);
    const items = this.db.items.get(vaultId)!;
    const existing = items.get(itemId);
    v.revision += 1;
    if (!existing || existing.revision !== baseRevision || existing.ciphertext === null) this.fail('conflict', 409);
    items.set(itemId, { id: itemId, revision: v.revision, ciphertext: null, updatedAt: Date.now() });
    return v.revision;
  };

  batchCreate = async (vaultId: string, batch: { id: string; ciphertext: string }[]) => {
    const s = await this.authed();
    const v = this.write(vaultId, s.userId);
    const items = this.db.items.get(vaultId)!;
    if (batch.length > 40 || batch.some((b) => items.has(b.id))) this.fail(batch.length > 40 ? 'bad_request' : 'conflict', batch.length > 40 ? 400 : 409);
    v.revision += 1;
    for (const b of batch) items.set(b.id, { id: b.id, revision: v.revision, ciphertext: b.ciphertext, updatedAt: Date.now() });
    return v.revision;
  };
}
