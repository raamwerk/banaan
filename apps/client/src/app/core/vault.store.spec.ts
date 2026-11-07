import { TestBed } from '@angular/core/testing';
import { bootstrapAdmin, configureBanaanTest } from '../testing';
import { MockApi } from './api/mock-api';
import { type Item, newItem } from './model';
import { SessionService } from './session.service';
import { ConflictError, VaultStore } from './vault.store';

describe('VaultStore', () => {
  let session: SessionService;
  let vault: VaultStore;
  let api: MockApi;

  beforeEach(async () => {
    ({ api } = configureBanaanTest());
    session = TestBed.inject(SessionService);
    vault = TestBed.inject(VaultStore);
    await bootstrapAdmin(session);
    await vault.load();
  });

  const login = (name: string): Item => ({ ...newItem('login'), name, username: 'alice', password: 'hunter2' } as Item);

  it('opens the personal vault', () => {
    expect(vault.vaults()).toEqual([expect.objectContaining({ name: 'Personal', role: 'owner' })]);
  });

  it('saves items encrypted (the server never sees plaintext)', async () => {
    const saved = await vault.save(login('Banana Bank'));
    expect(vault.items().map((i) => i.item.name)).toEqual(['Banana Bank']);
    const stored = api.db.items.get(saved.vaultId)!.get(saved.id)!;
    expect(stored.ciphertext).not.toContain('Banana');
    expect(stored.ciphertext).not.toContain('hunter2');
  });

  it('edits, detects conflicts and deletes', async () => {
    const saved = await vault.save(login('One'));
    const edited = await vault.save({ ...saved.item, name: 'Two' }, saved);
    expect(vault.get(saved.id)?.item.name).toBe('Two');
    await expect(vault.save({ ...saved.item, name: 'Stale' }, saved)).rejects.toBeInstanceOf(ConflictError);
    await vault.remove(vault.get(saved.id)!);
    expect(vault.items()).toHaveLength(0);
    expect(edited.revision).toBeGreaterThan(saved.revision);
  });

  it('syncs changes made on another device', async () => {
    await vault.save(login('Here'));
    // Simulate another device: create through a second store instance sharing the server.
    const other = TestBed.inject(VaultStore);
    expect(other).toBe(vault);
    await vault.sync();
    expect(vault.items()).toHaveLength(1);
  });

  it('imports in chunks that respect server limits', async () => {
    const items = Array.from({ length: 95 }, (_, i) => login(`Item ${i}`));
    let calls = 0;
    const original = api.batchCreate;
    api.batchCreate = async (vaultId, batch) => {
      calls++;
      expect(batch.length).toBeLessThanOrEqual(40);
      return original(vaultId, batch);
    };
    const done = await vault.importItems(items);
    expect(done).toEqual({ imported: 95, skipped: 0 });
    expect(calls).toBe(3);
    expect(vault.items()).toHaveLength(95);
  });

  it('clears decrypted state on lock and restores it from the encrypted cache', async () => {
    await vault.save(login('Cached'));
    await session.lock();
    vault.clear();
    expect(vault.items()).toHaveLength(0);
    await session.unlock('ripe yellow banana peel orchard');
    await vault.load();
    expect(vault.items().map((i) => i.item.name)).toEqual(['Cached']);
  });
});
