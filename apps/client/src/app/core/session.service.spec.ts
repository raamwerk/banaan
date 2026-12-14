import { TestBed } from '@angular/core/testing';
import { parseRecoveryKey } from '@banaan/crypto';
import { ADMIN, bootstrapAdmin, configureBanaanTest } from '../testing';
import { MockApi } from './api/mock-api';
import { PlatformService } from './platform.service';
import { SessionError, SessionService } from './session.service';
import { MemoryStore, type StoredAccount } from './storage/local-store';

describe('SessionService', () => {
  let session: SessionService;
  let api: MockApi;
  let store: MemoryStore;

  beforeEach(() => {
    ({ api, store } = configureBanaanTest());
    session = TestBed.inject(SessionService);
  });

  it('starts in setup mode on a fresh instance', async () => {
    await session.boot();
    expect(session.state()).toBe('setup');
  });

  it('registers the first admin and shows the recovery kit once', async () => {
    await bootstrapAdmin(session);
    expect(session.state()).toBe('unlocked');
    expect(session.isAdmin()).toBe(true);
    const kit = session.pendingRecoveryKit();
    expect(kit).toMatch(/^([0-9A-HJKMNP-TV-Z]{5}-){10}[0-9A-HJKMNP-TV-Z]{5}$/);
    expect(() => parseRecoveryKey(kit!)).not.toThrow();
    session.acknowledgeRecoveryKit();
    expect(session.pendingRecoveryKit()).toBeUndefined();
  });

  it('stores only ciphertext and wrapped keys locally', async () => {
    await bootstrapAdmin(session);
    const acc = (await store.get<StoredAccount>('account'))!;
    const json = JSON.stringify(acc);
    expect(json).not.toContain(ADMIN.password);
    expect(acc.sealedRefresh).toBeTruthy();
    expect(json).not.toMatch(/bnr_/); // refresh token is sealed, never stored in the clear
    expect(acc.localUnlock.memlimit).toBeGreaterThanOrEqual(64 * 1024 * 1024);
  });

  it('locks and unlocks offline with the master password', async () => {
    await bootstrapAdmin(session);
    await session.lock();
    expect(session.state()).toBe('locked');
    await expect(session.unlock('wrong password 123')).rejects.toMatchObject({ kind: 'wrong-credentials' });
    expect(session.state()).toBe('locked');
    await session.unlock(ADMIN.password);
    expect(session.state()).toBe('unlocked');
  });

  it('survives a restart (new service instance, same device storage)', async () => {
    await bootstrapAdmin(session);
    TestBed.resetTestingModule();
    configureBanaanTest({ api, store });
    const restarted = TestBed.inject(SessionService);
    await restarted.boot();
    expect(restarted.state()).toBe('locked');
    await restarted.unlock(ADMIN.password);
    expect(restarted.state()).toBe('unlocked');
  });

  it('signs out, then signs in again with OPAQUE', async () => {
    await bootstrapAdmin(session);
    await session.logout();
    expect(session.state()).toBe('signin');
    expect(await store.get('account')).toBeUndefined();
    await expect(session.login('admin', 'nope nope nope 1')).rejects.toBeInstanceOf(SessionError);
    await session.login('ADMIN ', ADMIN.password); // username is normalized
    expect(session.state()).toBe('unlocked');
  });

  it('rejects invalid usernames before contacting the server', async () => {
    await session.boot();
    await expect(session.login('no spaces allowed', 'x')).rejects.toMatchObject({ kind: 'invalid-username' });
  });

  it('registers an invited user who cannot see the admin vault', async () => {
    await bootstrapAdmin(session);
    const invite = await api.createInvite(7);
    await session.logout();
    await session.register('bob', 'bob has a long passphrase', { kind: 'invite', code: invite.code });
    expect(session.isAdmin()).toBe(false);
    const vaults = await api.vaults();
    expect(vaults).toHaveLength(1);
    await expect(session.register('carol', 'carol has a long passphrase', { kind: 'invite', code: invite.code })).rejects.toBeInstanceOf(SessionError);
  });

  it('recovers with the recovery key, rotating it', async () => {
    await bootstrapAdmin(session);
    const kit = session.pendingRecoveryKit()!;
    await session.logout();
    await expect(session.recover('admin', 'AAAAA-BBBBB', 'new password is long enough')).rejects.toMatchObject({ kind: 'recovery-key' });
    await session.recover('admin', kit.toLowerCase(), 'new password is long enough');
    expect(session.state()).toBe('unlocked');
    const newKit = session.pendingRecoveryKit();
    expect(newKit).toBeTruthy();
    expect(newKit).not.toBe(kit);
    await session.logout();
    await expect(session.login('admin', ADMIN.password)).rejects.toBeInstanceOf(SessionError);
    await session.login('admin', 'new password is long enough');
    // The old recovery key no longer works.
    await session.logout();
    await expect(session.recover('admin', kit, 'another long password 1')).rejects.toBeInstanceOf(SessionError);
  });

  it('renews the access token with the sealed refresh token', async () => {
    await bootstrapAdmin(session);
    const before = (await store.get<StoredAccount>('account'))!.sealedRefresh;
    // Expire the access token on the "server".
    for (const s of api.db.sessions.values()) s.accessExp = 0;
    const account = await api.account();
    expect(account.username).toBe('admin');
    const after = (await store.get<StoredAccount>('account'))!.sealedRefresh;
    expect(after).not.toBe(before);
  });

  it('forgets the device session when it was revoked elsewhere', async () => {
    await bootstrapAdmin(session);
    api.db.sessions.clear();
    await expect(api.account()).rejects.toBeTruthy();
    expect(session.state()).toBe('signin');
  });

  // UI review 2026-11-10 (H4): a mistyped server address must be correctable in the native shells.
  it('changeServer: back to the server step only on native shells and only without a stored account', async () => {
    const native = vi.spyOn(TestBed.inject(PlatformService), 'needsServerUrl', 'get');
    native.mockReturnValue(false);
    await session.boot();
    expect(session.state()).toBe('setup');
    session.changeServer();
    expect(session.state()).toBe('setup'); // web: the server is where the app came from

    native.mockReturnValue(true);
    session.changeServer();
    expect(session.state()).toBe('server');

    native.mockReturnValue(false);
    await bootstrapAdmin(session);
    session.acknowledgeRecoveryKit();
    await session.lock();
    native.mockReturnValue(true);
    expect(session.state()).toBe('locked');
    session.changeServer();
    expect(session.state()).toBe('locked'); // the stored account belongs to its server
  });

  it('changeServer: refused while a sign-in is in flight (AppSec 2026-11-10 L1)', async () => {
    vi.spyOn(TestBed.inject(PlatformService), 'needsServerUrl', 'get').mockReturnValue(false);
    await session.boot();
    vi.spyOn(TestBed.inject(PlatformService), 'needsServerUrl', 'get').mockReturnValue(true);
    const flow = session.login('nobody', 'not the password').catch(() => undefined);
    expect(session.authInFlight()).toBe(1);
    session.changeServer();
    expect(session.state()).not.toBe('server');
    await flow;
    expect(session.authInFlight()).toBe(0);
  });
});
