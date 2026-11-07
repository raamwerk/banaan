import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { ipBucket } from '../src/lib/http';
import * as opaque from '../src/vendor/opaque/index.js';
import { api, blob, bootstrapAdmin, invite, login, prepareRegistration, register, signedRecovery, signingKeys } from './helpers';

/** Regression tests for the milestone-3 API security review (SECURITY.md §11). */

describe('H1: registration cannot be raced into an existing account', () => {
  it('rejects a finish that re-uses an existing userId, even with a valid invite', async () => {
    const admin = await bootstrapAdmin();
    const code = await invite(admin);
    const evil = await prepareRegistration('mallory', 'mallory password 1', { kind: 'invite', code }, admin.userId);
    const r = await api('/auth/register/finish', { body: evil });
    expect(r.status).toBe(400);
    const sessions = await env.DB.prepare('SELECT count(*) AS n FROM sessions WHERE user_id = ?1').bind(admin.userId).first<{ n: number }>();
    expect(sessions?.n).toBe(1);
    const vaults = await env.DB.prepare('SELECT count(*) AS n FROM vault_members WHERE user_id = ?1').bind(admin.userId).first<{ n: number }>();
    expect(vaults?.n).toBe(1);
    // the invite was NOT consumed
    expect((await register('bob', 'bob password 123', { kind: 'invite', code })).status).toBe(200);
  });

  it('lets exactly one of two concurrent finishes with the same invite succeed, without side effects', async () => {
    const admin = await bootstrapAdmin();
    const code = await invite(admin);
    const a = await prepareRegistration('alice', 'alice password 1', { kind: 'invite', code });
    const b = await prepareRegistration('mallory', 'mallory password 1', { kind: 'invite', code }, admin.userId);
    const c2 = await prepareRegistration('carol', 'carol password 1', { kind: 'invite', code });
    const results = await Promise.all([a, b, c2].map((body) => api('/auth/register/finish', { body })));
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(results[1]!.status).toBe(400);
    const users = await env.DB.prepare('SELECT count(*) AS n FROM users').first<{ n: number }>();
    expect(users?.n).toBe(2);
    const adminSessions = await env.DB.prepare('SELECT count(*) AS n FROM sessions WHERE user_id = ?1').bind(admin.userId).first<{ n: number }>();
    expect(adminSessions?.n).toBe(1);
    const orphanVaults = await env.DB.prepare(
      'SELECT count(*) AS n FROM vaults v WHERE NOT EXISTS (SELECT 1 FROM vault_members m WHERE m.vault_id = v.id)',
    ).first<{ n: number }>();
    expect(orphanVaults?.n).toBe(0);
  });

  it('does not let an invite be reused after its user is deleted (L5)', async () => {
    const admin = await bootstrapAdmin();
    const code = await invite(admin);
    const bob = (await register('bob', 'bob password 123', { kind: 'invite', code })).reg!;
    await env.DB.prepare('DELETE FROM users WHERE id = ?1').bind(bob.userId).run();
    expect((await register('eve', 'eve password 123', { kind: 'invite', code })).status).toBe(400);
  });
});

describe('M2: rate limiting does not write once over the limit', () => {
  it('stops incrementing after the limit', async () => {
    for (let i = 0; i < 15; i++) {
      await api('/auth/login/start', { body: { username: 'ghost', startLoginRequest: blob(44) } });
    }
    const row = await env.DB.prepare(`SELECT count FROM rate_limits WHERE key = 'login:u:ghost'`).first<{ count: number }>();
    expect(row?.count).toBe(10);
  });
});

describe('M3: IPv6 bucketing', () => {
  it('buckets IPv6 by /64 and keeps IPv4 as is', () => {
    expect(ipBucket('2001:db8:1:2:3:4:5:6')).toBe('2001:db8:1:2::/64');
    expect(ipBucket('2001:db8:1:2::9')).toBe('2001:db8:1:2::/64');
    expect(ipBucket('2001:DB8::1')).toBe('2001:db8:0:0::/64');
    expect(ipBucket('::1')).toBe('0:0:0:0::/64');
    expect(ipBucket('203.0.113.7')).toBe('203.0.113.7');
    expect(ipBucket(undefined)).toBe('no-ip');
  });

  it('applies one limit to a whole /64', async () => {
    let last = 0;
    for (let i = 0; i < 31; i++) {
      last = (
        await api('/auth/login/start', {
          body: { username: `user${i}`, startLoginRequest: blob(44) },
          headers: { 'cf-connecting-ip': `2001:db8:aa:bb::${i.toString(16)}` },
        })
      ).status;
    }
    expect(last).toBe(429);
  });
});

describe('L1/L2: recovery races and in-flight logins', () => {
  async function recoveryFinishBody(username: string, rak: string, newRak: string) {
    await opaque.ready;
    const reg = opaque.client.startRegistration({ password: 'new password 123' });
    const start = await api('/auth/recovery/start', { body: { username, recoveryAuthKey: rak, registrationRequest: reg.registrationRequest } });
    expect(start.status).toBe(200);
    expect(start.json.keys.boxPublicKey).toBeTruthy();
    const fin = opaque.client.finishRegistration({
      password: 'new password 123',
      clientRegistrationState: reg.clientRegistrationState,
      registrationResponse: start.json.registrationResponse,
      identifiers: { client: username },
      keyStretching: { 'argon2id-custom': { iterations: 1, memory: 1024, parallelism: 1 } },
    });
    return signedRecovery(username, start.json, {
      username,
      recoveryAuthKey: rak,
      registrationRecord: fin.registrationRecord,
      ksf: 'argon2id-m65536-t3-p4',
      wrappedAccountKeyPassword: blob(98),
      newWrappedAccountKeyRecovery: blob(98),
      newRecoveryAuthKey: newRak,
      deviceName: 'recovered',
    });
  }

  it('a losing concurrent recovery changes nothing', async () => {
    const admin = await bootstrapAdmin();
    const one = await recoveryFinishBody('admin', admin.recoveryAuthKey, 'N'.repeat(43));
    const two = await recoveryFinishBody('admin', admin.recoveryAuthKey, 'M'.repeat(43));
    const [r1, r2] = await Promise.all([api('/auth/recovery/finish', { body: one }), api('/auth/recovery/finish', { body: two })]);
    const winner = r1.status === 200 ? r1 : r2;
    expect([r1.status, r2.status].sort()).toEqual([200, 400]);
    // the winner's session survives
    expect((await api('/auth/account', { token: winner.json.tokens.accessToken })).status).toBe(200);
    const n = await env.DB.prepare('SELECT count(*) AS n FROM sessions').first<{ n: number }>();
    expect(n?.n).toBe(1);
    const epoch = await env.DB.prepare('SELECT password_epoch FROM users').first<{ password_epoch: number }>();
    expect(epoch?.password_epoch).toBe(1);
  });

  it('kills logins that were started before the recovery', async () => {
    const admin = await bootstrapAdmin();
    await opaque.ready;
    const start = opaque.client.startLogin({ password: 'admin password 123' });
    const s = await api('/auth/login/start', { body: { username: 'admin', startLoginRequest: start.startLoginRequest } });
    const fin = opaque.client.finishLogin({
      password: 'admin password 123',
      clientLoginState: start.clientLoginState,
      loginResponse: s.json.loginResponse,
      identifiers: { client: 'admin' },
      keyStretching: { 'argon2id-custom': { iterations: 1, memory: 1024, parallelism: 1 } },
    })!;
    expect((await api('/auth/recovery/finish', { body: await recoveryFinishBody('admin', admin.recoveryAuthKey, 'N'.repeat(43)) })).status).toBe(200);
    const late = await api('/auth/login/finish', { body: { loginId: s.json.loginId, finishLoginRequest: fin.finishLoginRequest, deviceName: 'x' } });
    expect(late.status).toBe(401);
  });
});

describe('L4: malformed OPAQUE messages are client errors', () => {
  it('returns 400, not 500', async () => {
    await bootstrapAdmin();
    expect((await api('/auth/login/start', { body: { username: 'admin', startLoginRequest: blob(44) } })).json).toEqual({ error: 'bad_request' });
    const code = 'bni_' + 'x'.repeat(43);
    expect((await api('/auth/register/start', { body: { username: 'x1x', credential: { kind: 'invite', code }, registrationRequest: blob(44) } })).status).toBe(400);
  });
});

describe('L6: write permission is re-checked inside the write transaction', () => {
  it('rejects a write once the member was demoted', async () => {
    const admin = await bootstrapAdmin();
    await env.DB.prepare(`UPDATE vault_members SET role = 'read'`).run();
    const r = await api(`/vaults/${admin.vaultId}/items/${crypto.randomUUID()}`, {
      method: 'PUT',
      body: { ciphertext: blob(), baseRevision: 0 },
      token: admin.accessToken,
    });
    expect(r.status).toBe(403);
  });
});

describe('L7: paginated pulls and batch byte cap', () => {
  it('pages on revision boundaries without skipping items', async () => {
    const a = await bootstrapAdmin();
    for (let i = 0; i < 13; i++) {
      const items = Array.from({ length: 40 }, () => ({ id: crypto.randomUUID(), ciphertext: blob(20) }));
      expect((await api(`/vaults/${a.vaultId}/items/batch`, { body: { items }, token: a.accessToken })).status).toBe(200);
    }
    const seen = new Set<string>();
    let since = 0;
    let pages = 0;
    for (;;) {
      const r = await api(`/vaults/${a.vaultId}/items?since=${since}`, { token: a.accessToken });
      for (const it of r.json.items) seen.add(it.id);
      since = r.json.revision;
      pages++;
      if (!r.json.hasMore) break;
    }
    expect(seen.size).toBe(520);
    expect(pages).toBe(2);
    expect(since).toBe(13);
  });

  it('rejects batches over 1 MiB', async () => {
    const a = await bootstrapAdmin();
    const items = Array.from({ length: 20 }, () => ({ id: crypto.randomUUID(), ciphertext: 'A'.repeat(60_000) }));
    expect((await api(`/vaults/${a.vaultId}/items/batch`, { body: { items }, token: a.accessToken })).status).toBe(413);
  });
});

describe('logins still work end to end after the fixes', () => {
  it('logs in', async () => {
    await bootstrapAdmin();
    expect((await login('admin', 'admin password 123')).ok).toBe(true);
  });
});

describe('crypto audit #2 L3: recovery/finish must be signed with the account key', () => {
  it('rejects the recovery auth key without a valid signature, tampering, and challenge replay', async () => {
    const admin = await bootstrapAdmin();
    await opaque.ready;
    const reg = opaque.client.startRegistration({ password: 'new password 123' });
    const start = await api('/auth/recovery/start', {
      body: { username: 'admin', recoveryAuthKey: admin.recoveryAuthKey, registrationRequest: reg.registrationRequest },
    });
    const fin = opaque.client.finishRegistration({
      password: 'new password 123',
      clientRegistrationState: reg.clientRegistrationState,
      registrationResponse: start.json.registrationResponse,
      identifiers: { client: 'admin' },
      keyStretching: { 'argon2id-custom': { iterations: 1, memory: 1024, parallelism: 1 } },
    });
    const body = {
      username: 'admin',
      recoveryAuthKey: admin.recoveryAuthKey,
      registrationRecord: fin.registrationRecord,
      ksf: 'argon2id-m65536-t3-p4',
      wrappedAccountKeyPassword: blob(98),
      newWrappedAccountKeyRecovery: blob(98),
      newRecoveryAuthKey: 'N'.repeat(43),
      deviceName: 'x',
    };
    // An observer who captured the recovery auth key but has no account signing key:
    const attacker = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair;
    const real = signingKeys.get('admin')!;
    signingKeys.set('admin', attacker.privateKey);
    expect((await api('/auth/recovery/finish', { body: await signedRecovery('admin', start.json, body) })).status).toBe(400);
    signingKeys.set('admin', real);
    const good = await signedRecovery('admin', start.json, body);
    expect((await api('/auth/recovery/finish', { body: { ...good, newRecoveryAuthKey: 'M'.repeat(43) } })).status).toBe(400);
    expect((await api('/auth/recovery/finish', { body: good })).status).toBe(200);
    // The challenge is single use.
    const replay = { ...good, recoveryAuthKey: 'N'.repeat(43) };
    expect((await api('/auth/recovery/finish', { body: replay })).status).toBe(400);
  });
});
