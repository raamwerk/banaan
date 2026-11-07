import { TestBed } from '@angular/core/testing';
import { ADMIN, bootstrapAdmin, configureBanaanTest } from '../testing';
import { ApiError } from './api/api';
import { MockApi } from './api/mock-api';
import { type Item, newItem } from './model';
import { SessionError, SessionService } from './session.service';
import { VaultStore } from './vault.store';

/** Regression tests for crypto audit #2 and the client AppSec review (SECURITY.md §11). */
describe('client audit regressions', () => {
  let session: SessionService;
  let api: MockApi;

  beforeEach(() => {
    ({ api } = configureBanaanTest());
    session = TestBed.inject(SessionService);
  });

  it('rejects a login where the server substitutes the account key bundle', async () => {
    await bootstrapAdmin(session);
    await session.logout();
    const original = api.loginFinish;
    api.loginFinish = async (req) => {
      const res = await original(req);
      return { ...res, account: { ...res.account, keys: { ...res.account.keys, boxPublicKey: 'A'.repeat(43) } } };
    };
    await expect(session.login(ADMIN.username, ADMIN.password)).rejects.toBeInstanceOf(SessionError);
    expect(session.state()).toBe('signin');
  });

  it('rejects a login where the server returns a different identity', async () => {
    await bootstrapAdmin(session);
    await session.logout();
    const original = api.loginFinish;
    api.loginFinish = async (req) => {
      const res = await original(req);
      return { ...res, account: { ...res.account, username: 'mallory' } };
    };
    await expect(session.login(ADMIN.username, ADMIN.password)).rejects.toMatchObject({ kind: 'rejected' });
  });

  it('rejects malformed server values before they reach key operations', async () => {
    await bootstrapAdmin(session);
    await session.logout();
    const original = api.loginFinish;
    api.loginFinish = async (req) => {
      const res = await original(req);
      return { ...res, account: { ...res.account, keys: { ...res.account.keys, wrappedAccountKeyPassword: 42 as unknown as string } } };
    };
    await expect(session.login(ADMIN.username, ADMIN.password)).rejects.toBeTruthy();
  });

  it('keeps the new recovery key when the recovery response is lost (outcome unknown)', async () => {
    await bootstrapAdmin(session);
    const kit = session.pendingRecoveryKit()!;
    session.acknowledgeRecoveryKit();
    await session.logout();
    const original = api.recoveryFinish;
    api.recoveryFinish = async (req) => {
      await original(req); // the server commits…
      throw new ApiError('network', 0); // …but the response never arrives
    };
    await expect(session.recover('admin', kit, 'a brand new long password')).rejects.toMatchObject({ kind: 'uncertain' });
    const newKit = session.pendingRecoveryKit();
    expect(newKit).toBeTruthy();
    expect(newKit).not.toBe(kit);
    expect(session.recoveryKitUncertain()).toBe(true);
    // The kit shown is the one the server now accepts.
    session.acknowledgeRecoveryKit();
    api.recoveryFinish = original;
    await session.login('admin', 'a brand new long password');
    await session.logout();
    await session.recover('admin', newKit!, 'yet another long password');
    expect(session.state()).toBe('unlocked');
  });

  it('discards a definitive recovery rejection without keeping a kit', async () => {
    await bootstrapAdmin(session);
    const kit = session.pendingRecoveryKit()!;
    session.acknowledgeRecoveryKit();
    await session.logout();
    api.recoveryFinish = async () => {
      throw new ApiError('recovery_failed', 400);
    };
    await expect(session.recover('admin', kit, 'a brand new long password')).rejects.toBeInstanceOf(SessionError);
    expect(session.pendingRecoveryKit()).toBeUndefined();
  });

  it('locks synchronously and never resurrects plaintext from an in-flight save', async () => {
    await bootstrapAdmin(session);
    session.acknowledgeRecoveryKit();
    const vault = TestBed.inject(VaultStore);
    await vault.load();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const original = api.putItem;
    api.putItem = async (...args) => {
      await gate;
      return original(...args);
    };
    const item = { ...newItem('login'), name: 'Secret', password: 'hunter2' } as Item;
    const saving = vault.save(item);
    const locking = session.lock();
    expect(session.state()).toBe('locked'); // immediately, before the worker answers
    vault.clear();
    release();
    await saving.catch(() => undefined);
    await locking;
    expect(vault.items()).toHaveLength(0);
  });

  it('keeps the device signed in when refresh is rate limited, but forgets it when revoked', async () => {
    await bootstrapAdmin(session);
    session.acknowledgeRecoveryKit();
    for (const s of api.db.sessions.values()) s.accessExp = 0;
    const original = api.refresh;
    api.refresh = async () => {
      throw new ApiError('rate_limited', 429);
    };
    await expect(api.account()).rejects.toBeTruthy();
    expect(session.state()).toBe('unlocked');
    api.refresh = original;
    api.db.sessions.clear();
    await expect(api.account()).rejects.toBeTruthy();
    expect(session.state()).toBe('signin');
  });
});
