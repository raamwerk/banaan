import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { api, blob, BOOTSTRAP, bootstrapAdmin, invite, login, register, signedRecovery } from './helpers';

describe('instance & registration', () => {
  it('reports bootstrap mode until the admin exists', async () => {
    expect((await api('/instance')).json).toEqual({ protocol: 1, registration: 'bootstrap' });
    await bootstrapAdmin();
    expect((await api('/instance')).json.registration).toBe('invite');
  });

  it('requires the correct bootstrap token', async () => {
    const r = await register('admin', 'pw pw pw pw 1', { kind: 'bootstrap', token: 'x'.repeat(32) });
    expect(r.status).toBe(400);
    expect(r.json).toEqual({ error: 'registration_failed' });
  });

  it('allows bootstrap only once', async () => {
    const admin = await bootstrapAdmin();
    expect(admin.userId).toBeTruthy();
    const second = await register('mallory', 'pw pw pw pw 1', { kind: 'bootstrap', token: BOOTSTRAP });
    expect(second.status).toBe(400);
    const users = await env.DB.prepare('SELECT count(*) AS n FROM users').first<{ n: number }>();
    expect(users?.n).toBe(1);
  });

  it('makes the bootstrap user admin and creates a personal vault', async () => {
    const admin = await bootstrapAdmin();
    const account = await api('/auth/account', { token: admin.accessToken });
    expect(account.json.isAdmin).toBe(true);
    const vaults = await api('/vaults', { token: admin.accessToken });
    expect(vaults.json.vaults).toHaveLength(1);
    expect(vaults.json.vaults[0]).toMatchObject({ id: admin.vaultId, role: 'owner', revision: 0 });
  });

  it('registers invited users exactly once per invite', async () => {
    const admin = await bootstrapAdmin();
    const code = await invite(admin);
    const bob = await register('bob', 'bob password 123', { kind: 'invite', code });
    expect(bob.status).toBe(200);
    expect(bob.json.account.isAdmin).toBe(false);
    const again = await register('carol', 'carol password 1', { kind: 'invite', code });
    expect(again.status).toBe(400);
  });

  it('rejects unknown, expired and missing invites', async () => {
    const admin = await bootstrapAdmin();
    expect((await register('eve', 'eve password 12', { kind: 'invite', code: 'bni_' + 'x'.repeat(43) })).status).toBe(400);
    const code = await invite(admin);
    await env.DB.prepare('UPDATE invites SET expires_at = 1').run();
    expect((await register('eve', 'eve password 12', { kind: 'invite', code })).status).toBe(400);
  });

  it('rejects duplicate usernames without consuming the invite', async () => {
    const admin = await bootstrapAdmin();
    const code = await invite(admin);
    expect((await register('admin', 'other password 1', { kind: 'invite', code })).status).toBe(400);
    const row = await env.DB.prepare('SELECT used_by FROM invites').first<{ used_by: string | null }>();
    expect(row?.used_by).toBeNull();
    expect((await register('dave', 'dave password 12', { kind: 'invite', code })).status).toBe(200);
  });

  it('validates bodies strictly', async () => {
    expect((await api('/auth/register/start', { body: { username: 'Bad Name' } })).status).toBe(400);
    expect((await api('/auth/login/start', { body: 'nope' })).status).toBe(400);
  });
});

describe('login', () => {
  it('logs in with the right password and fails with the wrong one', async () => {
    await bootstrapAdmin();
    const ok = await login('admin', 'admin password 123');
    expect(ok.status).toBe(200);
    expect(ok.json.tokens.accessToken).toMatch(/^bna_/);
    expect(ok.json.account.username).toBe('admin');
    const bad = await login('admin', 'wrong password 123');
    expect(bad.ok).toBe(false);
  });

  it('answers unknown users like real ones at login/start', async () => {
    await bootstrapAdmin();
    const known = await api('/auth/login/start', { body: { username: 'admin', startLoginRequest: blob(44) } });
    const unknown = await api('/auth/login/start', { body: { username: 'ghost', startLoginRequest: blob(44) } });
    // Invalid OPAQUE message → both fail identically; with valid messages see next test.
    expect(known.status).toBe(unknown.status);
  });

  it('gives indistinguishable responses for unknown users and fails at finish', async () => {
    await bootstrapAdmin();
    const ghost = await login('ghost', 'whatever 12345');
    expect(ghost.ok).toBe(false);
    expect(ghost.status).toBe(401);
  });

  it('makes login state single-use', async () => {
    await bootstrapAdmin();
    const first = await login('admin', 'admin password 123');
    expect(first.ok).toBe(true);
    const replay = await api('/auth/login/finish', {
      body: { loginId: first.loginId, finishLoginRequest: first.finishLoginRequest, deviceName: 'x' },
    });
    expect(replay.status).toBe(401);
  });

  it('rate limits login attempts per username', async () => {
    await bootstrapAdmin();
    let last = 0;
    for (let i = 0; i < 11; i++) {
      last = (await api('/auth/login/start', { body: { username: 'admin', startLoginRequest: blob(44) } })).status;
    }
    expect(last).toBe(429);
  });
});

describe('sessions', () => {
  it('requires a valid bearer token', async () => {
    expect((await api('/vaults')).status).toBe(401);
    expect((await api('/vaults', { token: 'bna_' + 'A'.repeat(43) })).status).toBe(401);
    expect((await api('/vaults', { headers: { authorization: 'Basic abc' } })).status).toBe(401);
  });

  it('stores only token hashes', async () => {
    const admin = await bootstrapAdmin();
    const row = await env.DB.prepare('SELECT access_hash, refresh_hash FROM sessions').first<Record<string, string>>();
    expect(row?.['access_hash']).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(row)).not.toContain(admin.accessToken.slice(4));
  });

  it('rotates refresh tokens and revokes the session on reuse', async () => {
    const admin = await bootstrapAdmin();
    const r1 = await api('/auth/refresh', { body: { refreshToken: admin.refreshToken } });
    expect(r1.status).toBe(200);
    expect(r1.json.tokens.refreshToken).not.toBe(admin.refreshToken);
    // old access token no longer valid after rotation
    expect((await api('/vaults', { token: admin.accessToken })).status).toBe(401);
    expect((await api('/vaults', { token: r1.json.tokens.accessToken })).status).toBe(200);
    // reuse of the rotated token kills the session
    expect((await api('/auth/refresh', { body: { refreshToken: admin.refreshToken } })).status).toBe(401);
    expect((await api('/vaults', { token: r1.json.tokens.accessToken })).status).toBe(401);
    expect((await api('/auth/refresh', { body: { refreshToken: r1.json.tokens.refreshToken } })).status).toBe(401);
  });

  it('expires access tokens', async () => {
    const admin = await bootstrapAdmin();
    await env.DB.prepare('UPDATE sessions SET access_expires_at = 1').run();
    expect((await api('/vaults', { token: admin.accessToken })).status).toBe(401);
  });

  it('lists and revokes own sessions only', async () => {
    const admin = await bootstrapAdmin();
    const second = await login('admin', 'admin password 123');
    const list = await api('/sessions', { token: admin.accessToken });
    expect(list.json.sessions).toHaveLength(2);
    const other = list.json.sessions.find((s: { current: boolean }) => !s.current);
    expect((await api(`/sessions/${other.id}`, { method: 'DELETE', token: admin.accessToken })).status).toBe(204);
    expect((await api('/vaults', { token: second.json.tokens.accessToken })).status).toBe(401);

    const code = await invite(admin);
    const bob = (await register('bob', 'bob password 123', { kind: 'invite', code })).reg!;
    const adminSession = (await api('/sessions', { token: admin.accessToken })).json.sessions[0].id;
    expect((await api(`/sessions/${adminSession}`, { method: 'DELETE', token: bob.accessToken })).status).toBe(404);
  });

  it('logs out', async () => {
    const admin = await bootstrapAdmin();
    expect((await api('/auth/logout', { method: 'POST', token: admin.accessToken })).status).toBe(204);
    expect((await api('/vaults', { token: admin.accessToken })).status).toBe(401);
  });
});

describe('invites', () => {
  it('is admin only', async () => {
    const admin = await bootstrapAdmin();
    const code = await invite(admin);
    const bob = (await register('bob', 'bob password 123', { kind: 'invite', code })).reg!;
    expect((await api('/invites', { body: { expiresInDays: 7 }, token: bob.accessToken })).status).toBe(403);
    expect((await api('/invites', { token: bob.accessToken })).status).toBe(403);
  });

  it('stores only hashes and can revoke unused invites', async () => {
    const admin = await bootstrapAdmin();
    const code = await invite(admin);
    const row = await env.DB.prepare('SELECT id, code_hash FROM invites').first<{ id: string; code_hash: string }>();
    expect(row?.code_hash).not.toContain(code);
    expect((await api(`/invites/${row!.id}`, { method: 'DELETE', token: admin.accessToken })).status).toBe(204);
    expect((await register('bob', 'bob password 123', { kind: 'invite', code })).status).toBe(400);
  });
});

describe('vaults & items', () => {
  const id = () => crypto.randomUUID();

  it('creates, updates, deletes with optimistic concurrency and delta sync', async () => {
    const a = await bootstrapAdmin();
    const item = id();
    const put = (baseRevision: number, ciphertext = blob(100)) =>
      api(`/vaults/${a.vaultId}/items/${item}`, { method: 'PUT', body: { ciphertext, baseRevision }, token: a.accessToken });

    const created = await put(0);
    expect(created.status).toBe(200);
    expect(created.json.revision).toBe(1);
    expect((await put(0)).status).toBe(409); // already exists

    const updated = await put(created.json.revision, blob(200));
    expect(updated.status).toBe(200);
    expect((await put(created.json.revision)).status).toBe(409); // stale base

    const full = await api(`/vaults/${a.vaultId}/items`, { token: a.accessToken });
    expect(full.json.items).toHaveLength(1);
    expect(full.json.items[0].ciphertext).toBe(blob(200));

    const del = await api(`/vaults/${a.vaultId}/items/${item}`, {
      method: 'DELETE',
      body: { baseRevision: updated.json.revision },
      token: a.accessToken,
    });
    expect(del.status).toBe(200);
    const delta = await api(`/vaults/${a.vaultId}/items?since=${updated.json.revision}`, { token: a.accessToken });
    expect(delta.json.items).toEqual([expect.objectContaining({ id: item, ciphertext: null })]);
    expect(delta.json.revision).toBe(del.json.revision);
  });

  it('batch-creates items atomically', async () => {
    const a = await bootstrapAdmin();
    const items = Array.from({ length: 40 }, () => ({ id: id(), ciphertext: blob(100) }));
    const r = await api(`/vaults/${a.vaultId}/items/batch`, { body: { items }, token: a.accessToken });
    expect(r.status).toBe(200);
    const dup = await api(`/vaults/${a.vaultId}/items/batch`, {
      body: { items: [{ id: id(), ciphertext: blob() }, items[0]] },
      token: a.accessToken,
    });
    expect(dup.status).toBe(409);
    const all = await api(`/vaults/${a.vaultId}/items`, { token: a.accessToken });
    expect(all.json.items).toHaveLength(40);
    expect((await api(`/vaults/${a.vaultId}/items/batch`, { body: { items: [...items, ...items].slice(0, 41) }, token: a.accessToken })).status).toBe(400);
  });

  it('isolates vaults between users (no IDOR)', async () => {
    const admin = await bootstrapAdmin();
    const code = await invite(admin);
    const bob = (await register('bob', 'bob password 123', { kind: 'invite', code })).reg!;
    const item = id();
    await api(`/vaults/${admin.vaultId}/items/${item}`, { method: 'PUT', body: { ciphertext: blob(), baseRevision: 0 }, token: admin.accessToken });

    expect((await api(`/vaults/${admin.vaultId}/items`, { token: bob.accessToken })).status).toBe(404);
    expect(
      (await api(`/vaults/${admin.vaultId}/items/${item}`, { method: 'PUT', body: { ciphertext: blob(), baseRevision: 1 }, token: bob.accessToken })).status,
    ).toBe(404);
    expect((await api(`/vaults/${admin.vaultId}/items/${item}`, { method: 'DELETE', body: { baseRevision: 1 }, token: bob.accessToken })).status).toBe(404);
    expect((await api(`/vaults/${admin.vaultId}/items/batch`, { body: { items: [{ id: id(), ciphertext: blob() }] }, token: bob.accessToken })).status).toBe(404);
    const bobVaults = (await api('/vaults', { token: bob.accessToken })).json.vaults;
    expect(bobVaults.map((v: { id: string }) => v.id)).toEqual([bob.vaultId]);
  });

  it('enforces read-only membership', async () => {
    const admin = await bootstrapAdmin();
    const code = await invite(admin);
    const bob = (await register('bob', 'bob password 123', { kind: 'invite', code })).reg!;
    await env.DB.prepare(`INSERT INTO vault_members (vault_id, user_id, role, wrapped_vault_key) VALUES (?1, ?2, 'read', 'AA')`)
      .bind(admin.vaultId, bob.userId)
      .run();
    expect((await api(`/vaults/${admin.vaultId}/items`, { token: bob.accessToken })).status).toBe(200);
    expect(
      (await api(`/vaults/${admin.vaultId}/items/${id()}`, { method: 'PUT', body: { ciphertext: blob(), baseRevision: 0 }, token: bob.accessToken })).status,
    ).toBe(403);
  });

  it('rejects oversized and malformed payloads', async () => {
    const a = await bootstrapAdmin();
    const big = await api(`/vaults/${a.vaultId}/items/${id()}`, {
      method: 'PUT',
      body: { ciphertext: 'A'.repeat(140_000), baseRevision: 0 },
      token: a.accessToken,
    });
    expect(big.status).toBe(413);
    expect((await api(`/vaults/not-a-uuid/items`, { token: a.accessToken })).status).toBe(400);
    expect(
      (await api(`/vaults/${a.vaultId}/items/${id()}`, { method: 'PUT', body: { ciphertext: 'not base64!', baseRevision: 0 }, token: a.accessToken })).status,
    ).toBe(400);
  });

  it('creates additional vaults', async () => {
    const a = await bootstrapAdmin();
    const v = await api('/vaults', { body: { id: id(), wrappedVaultKey: blob(98), encryptedMeta: blob(400) }, token: a.accessToken });
    expect(v.status).toBe(201);
    expect((await api('/vaults', { token: a.accessToken })).json.vaults).toHaveLength(2);
  });
});

describe('recovery', () => {
  it('requires the recovery auth key, rotates it and revokes sessions', async () => {
    const opaque = await import('../src/vendor/opaque/index.js');
    const admin = await bootstrapAdmin();
    const wrongStart = await api('/auth/recovery/start', {
      body: { username: 'admin', recoveryAuthKey: 'W'.repeat(43), registrationRequest: blob(44) },
    });
    expect(wrongStart.status).toBe(400);
    expect((await api('/auth/recovery/start', { body: { username: 'ghost', recoveryAuthKey: 'W'.repeat(43), registrationRequest: blob(44) } })).json).toEqual(
      wrongStart.json,
    );

    const reg = opaque.client.startRegistration({ password: 'new password 123' });
    const start = await api('/auth/recovery/start', {
      body: { username: 'admin', recoveryAuthKey: admin.recoveryAuthKey, registrationRequest: reg.registrationRequest },
    });
    expect(start.status).toBe(200);
    expect(start.json.userId).toBe(admin.userId);
    const fin = opaque.client.finishRegistration({
      password: 'new password 123',
      clientRegistrationState: reg.clientRegistrationState,
      registrationResponse: start.json.registrationResponse,
      identifiers: { client: 'admin' },
      keyStretching: { 'argon2id-custom': { iterations: 1, memory: 1024, parallelism: 1 } },
    });
    const done = await api('/auth/recovery/finish', {
      body: await signedRecovery('admin', start.json, {
        username: 'admin',
        recoveryAuthKey: admin.recoveryAuthKey,
        registrationRecord: fin.registrationRecord,
        ksf: 'argon2id-m65536-t3-p4',
        wrappedAccountKeyPassword: blob(98),
        newWrappedAccountKeyRecovery: blob(98),
        newRecoveryAuthKey: 'N'.repeat(43),
        deviceName: 'recovered',
      }),
    });
    expect(done.status).toBe(200);
    expect(done.json.account.passwordEpoch).toBe(1);
    // old sessions revoked
    expect((await api('/vaults', { token: admin.accessToken })).status).toBe(401);
    // old recovery key no longer works
    expect(
      (await api('/auth/recovery/start', { body: { username: 'admin', recoveryAuthKey: admin.recoveryAuthKey, registrationRequest: blob(44) } })).status,
    ).toBe(400);
    expect((await login('admin', 'admin password 123')).ok).toBe(false);
    expect((await login('admin', 'new password 123')).ok).toBe(true);
  });
});

describe('headers', () => {
  it('sets security headers and CORS allowlist', async () => {
    const r = await api('/instance', { headers: { origin: 'http://tauri.localhost' } });
    expect(r.headers.get('strict-transport-security')).toContain('max-age=');
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(r.headers.get('x-robots-tag')).toContain('noindex');
    expect(r.headers.get('access-control-allow-origin')).toBe('http://tauri.localhost');
    const evil = await api('/instance', { headers: { origin: 'https://evil.example' } });
    expect(evil.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('returns generic 404s', async () => {
    expect((await api('/nope')).json).toEqual({ error: 'not_found' });
  });
});
