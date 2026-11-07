import { exports } from 'cloudflare:workers';
import * as opaque from '../src/vendor/opaque/index.js';

export const BOOTSTRAP = 'test-bootstrap-token-0123456789abcdef0123456789';
export const KSF = 'argon2id-m65536-t3-p4' as const;
// Light parameters for the *test client only*; the server never sees or enforces them, and
// production code paths (packages/crypto) are fixed to OPAQUE_KSF.
const TEST_KSF = { 'argon2id-custom': { iterations: 1, memory: 1024, parallelism: 1 } } as const;

/** Fake but well-formed base64url blobs; the server treats all of these as opaque. */
export const blob = (n = 64) => 'A'.repeat(n);
const b64url = (b: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');

/** Ed25519 signing keys per username, so tests can authorise recovery like a real client. */
export const signingKeys = new Map<string, CryptoKey>();

export async function newSigningKey(username: string): Promise<string> {
  const kp = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  signingKeys.set(username, kp.privateKey);
  return b64url((await crypto.subtle.exportKey('raw', kp.publicKey)) as ArrayBuffer);
}

export async function signAs(username: string, message: string): Promise<string> {
  const key = signingKeys.get(username);
  if (!key) throw new Error('no signing key for ' + username);
  return b64url(await crypto.subtle.sign('Ed25519', key, new TextEncoder().encode(message)));
}

export const keyBundle = (signPublicKey: string = blob(43)) => ({
  wrappedAccountKeyPassword: blob(98),
  wrappedAccountKeyRecovery: blob(98),
  boxPublicKey: blob(43),
  signPublicKey,
  boxPublicKeySignature: blob(86),
  wrappedBoxPrivateKey: blob(98),
  wrappedSignPrivateKey: blob(140),
});

export async function api(path: string, init: { method?: string; body?: unknown; token?: string; headers?: Record<string, string> } = {}) {
  const headers: Record<string, string> = { 'content-type': 'application/json', ...init.headers };
  if (init.token) headers['authorization'] = `Bearer ${init.token}`;
  const res = await exports.default.fetch(
    new Request(`https://banaan.test/api${path}`, {
      method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
      headers,
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    }),
  );
  const text = await res.text();
  return { status: res.status, headers: res.headers, json: text ? JSON.parse(text) : null };
}

export interface Registered {
  userId: string;
  username: string;
  password: string;
  vaultId: string;
  recoveryAuthKey: string;
  accessToken: string;
  refreshToken: string;
}

/** Runs register/start and builds (but does not send) the register/finish body. */
export async function prepareRegistration(
  username: string,
  password: string,
  credential: { kind: 'bootstrap'; token: string } | { kind: 'invite'; code: string },
  userId: string = crypto.randomUUID(),
) {
  await opaque.ready;
  const start = opaque.client.startRegistration({ password });
  const s = await api('/auth/register/start', { body: { username, credential, registrationRequest: start.registrationRequest } });
  if (s.status !== 200) throw new Error(`register/start ${s.status}`);
  const fin = opaque.client.finishRegistration({
    password,
    clientRegistrationState: start.clientRegistrationState,
    registrationResponse: s.json.registrationResponse,
    identifiers: { client: username },
    keyStretching: TEST_KSF,
  });
  return {
    username,
    userId,
    credential,
    registrationRecord: fin.registrationRecord,
    ksf: KSF,
    keys: keyBundle(await newSigningKey(username)),
    recoveryAuthKey: 'R'.repeat(43),
    personalVault: { id: crypto.randomUUID(), wrappedVaultKey: blob(98), encryptedMeta: blob(400) },
    deviceName: 'test',
  };
}

export async function register(
  username: string,
  password: string,
  credential: { kind: 'bootstrap'; token: string } | { kind: 'invite'; code: string },
): Promise<{ status: number; json: any; reg?: Registered }> {
  await opaque.ready;
  const start = opaque.client.startRegistration({ password });
  const s = await api('/auth/register/start', {
    body: { username, credential, registrationRequest: start.registrationRequest },
  });
  if (s.status !== 200) return s;
  const fin = opaque.client.finishRegistration({
    password,
    clientRegistrationState: start.clientRegistrationState,
    registrationResponse: s.json.registrationResponse,
    identifiers: { client: username },
    keyStretching: TEST_KSF,
  });
  const userId = crypto.randomUUID();
  const vaultId = crypto.randomUUID();
  const recoveryAuthKey = 'R'.repeat(43);
  const f = await api('/auth/register/finish', {
    body: {
      username,
      userId,
      credential,
      registrationRecord: fin.registrationRecord,
      ksf: KSF,
      keys: keyBundle(await newSigningKey(username)),
      recoveryAuthKey,
      personalVault: { id: vaultId, wrappedVaultKey: blob(98), encryptedMeta: blob(400) },
      deviceName: 'test',
    },
  });
  if (f.status !== 200) return f;
  return {
    ...f,
    reg: {
      userId,
      username,
      password,
      vaultId,
      recoveryAuthKey,
      accessToken: f.json.tokens.accessToken,
      refreshToken: f.json.tokens.refreshToken,
    },
  };
}

export async function login(username: string, password: string, headers: Record<string, string> = {}) {
  await opaque.ready;
  const start = opaque.client.startLogin({ password });
  const s = await api('/auth/login/start', { body: { username, startLoginRequest: start.startLoginRequest }, headers });
  if (s.status !== 200) return { ...s, ok: false as const, loginId: '', finishLoginRequest: '' };
  const fin = opaque.client.finishLogin({
    password,
    clientLoginState: start.clientLoginState,
    loginResponse: s.json.loginResponse,
    identifiers: { client: username },
    keyStretching: TEST_KSF,
  });
  if (!fin) return { status: 401, json: { error: 'login_failed' }, ok: false as const, loginId: s.json.loginId as string, finishLoginRequest: '' };
  const f = await api('/auth/login/finish', {
    body: { loginId: s.json.loginId, finishLoginRequest: fin.finishLoginRequest, deviceName: 'test' },
    headers,
  });
  return { ...f, ok: f.status === 200, loginId: s.json.loginId as string, finishLoginRequest: fin.finishLoginRequest };
}

export async function bootstrapAdmin(): Promise<Registered> {
  const r = await register('admin', 'admin password 123', { kind: 'bootstrap', token: BOOTSTRAP });
  if (!r.reg) throw new Error(`bootstrap failed: ${r.status} ${JSON.stringify(r.json)}`);
  return r.reg;
}

export async function invite(admin: Registered): Promise<string> {
  const r = await api('/invites', { body: { expiresInDays: 7 }, token: admin.accessToken });
  if (r.status !== 201) throw new Error(`invite failed ${r.status}`);
  return r.json.code;
}

export async function signedRecovery(
  username: string,
  start: { userId: string; challengeId: string; challenge: string },
  body: Record<string, unknown>,
) {
  const { recoveryFinishMessage } = await import('@banaan/protocol/constants');
  const message = recoveryFinishMessage({
    userId: start.userId,
    challengeId: start.challengeId,
    challenge: start.challenge,
    registrationRecord: body['registrationRecord'] as string,
    wrappedAccountKeyPassword: body['wrappedAccountKeyPassword'] as string,
    newWrappedAccountKeyRecovery: body['newWrappedAccountKeyRecovery'] as string,
    newRecoveryAuthKey: body['newRecoveryAuthKey'] as string,
  });
  return { ...body, challengeId: start.challengeId, signature: await signAs(username, message) };
}
