import { Injectable, computed, inject, signal } from '@angular/core';
import type { ItemRecord, Vault } from '@banaan/protocol';
import { MAX_BATCH, MAX_BATCH_BYTES } from '@banaan/protocol/constants';
import { API, ApiError } from './api/api';
import { CRYPTO_ENGINE } from './crypto/crypto-engine';
import { KDBX_PARSER } from './import/kdbx-import';
import type { DecryptedItem, Item, OpenVault } from './model';
import { SessionService } from './session.service';
import { type CachedVault, LOCAL_STORE } from './storage/local-store';

export class ConflictError extends Error {
  constructor() {
    super('conflict');
    this.name = 'ConflictError';
  }
}

/**
 * Decrypted vault state (signals) + encrypted local cache + revision-based sync
 * (docs/architecture/sync-protocol.md). Everything decrypted lives here and is dropped on lock.
 */
@Injectable({ providedIn: 'root' })
export class VaultStore {
  private readonly api = inject(API);
  private readonly engine = inject(CRYPTO_ENGINE);
  private readonly store = inject(LOCAL_STORE);
  private readonly session = inject(SessionService);
  private readonly kdbx = inject(KDBX_PARSER);

  readonly vaults = signal<OpenVault[]>([]);
  readonly items = signal<DecryptedItem[]>([]);
  readonly loading = signal(false);
  readonly syncing = signal(false);
  /** Records that failed to decrypt or validate (never silently dropped). */
  readonly corrupt = signal(0);
  readonly lastError = signal<string | undefined>(undefined);

  readonly defaultVault = computed(() => this.vaults().find((v) => v.role === 'owner') ?? this.vaults()[0]);
  readonly writable = computed(() => this.session.online() && !!this.defaultVault() && this.defaultVault()!.role !== 'read');
  readonly sorted = computed(() =>
    [...this.items()].sort(
      (a, b) => Number(b.item.favorite) - Number(a.item.favorite) || a.item.name.localeCompare(b.item.name, undefined, { sensitivity: 'base' }),
    ),
  );

  private cache = new Map<string, CachedVault>();
  /** Bumped by clear() (lock); results of work started before a lock are discarded. */
  private epoch = 0;

  /** Loads from the encrypted cache first (instant, offline), then syncs with the server. */
  async load(): Promise<void> {
    this.loading.set(true);
    try {
      const acc = this.session.account();
      const ids = acc ? ((await this.store.get<string[]>(`vault:index`)) ?? []) : [];
      this.cache.clear();
      for (const id of ids) {
        const c = await this.store.get<CachedVault>(`vault:${id}`);
        if (c) this.cache.set(id, c);
      }
      await this.render();
    } finally {
      this.loading.set(false);
    }
    await this.sync();
  }

  async sync(): Promise<void> {
    if (this.syncing()) return;
    this.syncing.set(true);
    try {
      const remote = await this.api.vaults();
      const next = new Map<string, CachedVault>();
      for (const v of remote) {
        const cached = this.cache.get(v.id);
        const sameKey = cached && cached.vault.wrappedVaultKey === v.wrappedVaultKey;
        let revision = sameKey ? cached.revision : 0;
        const records = new Map((sameKey ? cached.items : []).map((r) => [r.id, r]));
        for (;;) {
          const page = await this.api.items(v.id, revision);
          for (const r of page.items) records.set(r.id, r);
          revision = page.revision;
          if (!page.hasMore) break;
        }
        const entry: CachedVault = { vault: v, revision, items: [...records.values()].filter((r) => r.ciphertext !== null) };
        next.set(v.id, entry);
        await this.store.set(`vault:${v.id}`, entry);
      }
      for (const id of this.cache.keys()) if (!next.has(id)) await this.store.delete(`vault:${id}`);
      await this.store.set('vault:index', [...next.keys()]);
      this.cache = next;
      this.session.online.set(true);
      this.lastError.set(undefined);
      await this.render();
    } catch (e) {
      if (e instanceof ApiError && e.code === 'network') this.session.online.set(false);
      else this.lastError.set('sync');
    } finally {
      this.syncing.set(false);
    }
  }

  private async render(): Promise<void> {
    const epoch = this.epoch;
    const vaults: Vault[] = [...this.cache.values()].map((c) => ({ ...c.vault, revision: c.revision }));
    const opened = await this.engine.openVaults(vaults);
    if (epoch !== this.epoch) return;
    const items: DecryptedItem[] = [];
    let corrupt = 0;
    for (const v of opened) {
      const records = this.cache.get(v.id)?.items ?? [];
      for (const d of await this.engine.decryptItems(v.id, records)) {
        if (d.corrupt) corrupt++;
        if (d.item) items.push({ id: d.id, vaultId: v.id, revision: d.revision, item: d.item });
      }
    }
    if (epoch !== this.epoch) return;
    this.vaults.set(opened);
    this.items.set(items);
    this.corrupt.set(corrupt);
  }

  get(id: string): DecryptedItem | undefined {
    return this.items().find((i) => i.id === id);
  }

  /** Creates or updates an item. Throws ConflictError if it changed elsewhere meanwhile. */
  async save(item: Item, existing?: DecryptedItem): Promise<DecryptedItem> {
    const epoch = this.epoch;
    const vaultId = existing?.vaultId ?? this.defaultVault()?.id;
    if (!vaultId) throw new Error('no vault');
    const id = existing?.id ?? crypto.randomUUID();
    const stamped: Item = { ...item, updatedAt: Date.now(), createdAt: existing?.item.createdAt ?? Date.now() };
    const ciphertext = await this.engine.encryptItem(vaultId, id, stamped);
    let revision: number;
    try {
      revision = await this.api.putItem(vaultId, id, ciphertext, existing?.revision ?? 0);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'conflict') {
        await this.sync();
        throw new ConflictError();
      }
      throw e;
    }
    const saved: DecryptedItem = { id, vaultId, revision, item: stamped };
    await this.applyLocal(vaultId, { id, revision, ciphertext, updatedAt: stamped.updatedAt }, revision);
    // Locked while saving: never put plaintext back into the (cleared) store.
    if (epoch === this.epoch) this.items.update((list) => [...list.filter((i) => i.id !== id), saved]);
    return saved;
  }

  async remove(existing: DecryptedItem): Promise<void> {
    try {
      const revision = await this.api.deleteItem(existing.vaultId, existing.id, existing.revision);
      await this.applyLocal(existing.vaultId, { id: existing.id, revision, ciphertext: null, updatedAt: Date.now() }, revision);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'conflict') {
        await this.sync();
        throw new ConflictError();
      }
      throw e;
    }
    this.items.update((list) => list.filter((i) => i.id !== existing.id));
  }

  /**
   * Imports a KeePass file into the default vault: parsed in an isolated, key-less worker, then
   * validated and encrypted in the crypto worker (SECURITY.md §7).
   */
  async importKdbx(file: File, password: string, keyFile?: File, onProgress?: (done: number, total: number) => void) {
    const parsed = await this.kdbx(file, password, keyFile);
    const result = await this.importItems(parsed.items, (d, t) => onProgress?.(d, t));
    return { imported: result.imported, skipped: parsed.skipped + result.skipped };
  }

  /** Imports many plaintext items (validated in the worker) into the default vault. */
  async importItems(items: unknown[], onProgress?: (done: number, total: number) => void): Promise<{ imported: number; skipped: number }> {
    const vaultId = this.defaultVault()?.id;
    if (!vaultId) throw new Error('no vault');
    const { records, skipped } = await this.engine.encryptItems(
      vaultId,
      items.map((item) => ({ id: crypto.randomUUID(), item })),
    );
    const imported = await this.upload(vaultId, records, (d) => onProgress?.(d, records.length));
    return { imported, skipped };
  }

  /** Uploads ciphertext records, chunked by count and size (server limits). */
  private async upload(vaultId: string, encrypted: { id: string; ciphertext: string }[], onProgress?: (done: number) => void): Promise<number> {
    let done = 0;
    let chunk: { id: string; ciphertext: string }[] = [];
    let bytes = 0;
    const flush = async () => {
      if (!chunk.length) return;
      await this.api.batchCreate(vaultId, chunk);
      done += chunk.length;
      onProgress?.(done);
      chunk = [];
      bytes = 0;
    };
    for (const e of encrypted) {
      const size = e.ciphertext.length + 64;
      if (chunk.length >= MAX_BATCH || bytes + size > MAX_BATCH_BYTES - 4096) await flush();
      chunk.push(e);
      bytes += size;
    }
    await flush();
    await this.sync();
    return done;
  }

  private async applyLocal(vaultId: string, record: ItemRecord, revision: number): Promise<void> {
    const c = this.cache.get(vaultId);
    if (!c) return;
    const items = c.items.filter((r) => r.id !== record.id);
    if (record.ciphertext !== null) items.push(record);
    // Only advance the cached revision if we were fully up to date (otherwise the next sync
    // must still fetch the writes we have not seen).
    const next: CachedVault = { ...c, items, revision: c.revision === revision - 1 ? revision : c.revision };
    this.cache.set(vaultId, next);
    await this.store.set(`vault:${vaultId}`, next);
  }

  /** Drops all decrypted state (on lock). The encrypted cache stays. */
  clear(): void {
    this.epoch++;
    this.items.set([]);
    this.vaults.set([]);
    this.corrupt.set(0);
  }
}
