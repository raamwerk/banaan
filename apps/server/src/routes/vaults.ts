import {
  BatchCreateRequest,
  DeleteItemRequest,
  Id,
  ITEMS_PAGE,
  MAX_BATCH_BYTES,
  NewVault,
  PutItemRequest,
  type Role,
} from '@banaan/protocol';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { assert } from '../lib/guard';
import { body, fail, now, param } from '../lib/http';
import { requireAuth } from '../lib/sessions';

/**
 * Vaults and items with revision-based delta sync (docs/architecture/sync-protocol.md).
 * Every route checks membership up front (for a precise 404/403) AND every write batch
 * re-asserts the caller's write membership inside the transaction (API review L6).
 */
export const vaults = new Hono<AppEnv>();
vaults.use('*', requireAuth);

const tooLarge = () => fail('payload_too_large');
const ITEM_BODY_LIMIT = 128 * 1024;

async function membership(db: D1Database, vaultId: string, userId: string): Promise<Role> {
  const row = await db
    .prepare('SELECT role FROM vault_members WHERE vault_id = ?1 AND user_id = ?2')
    .bind(vaultId, userId)
    .first<{ role: Role }>();
  // Not a member → 404, so vault ids of other users are not confirmed to exist.
  if (!row) fail('not_found');
  return row.role;
}

function requireWrite(role: Role): void {
  if (role === 'read') fail('forbidden');
}

const canWrite = (db: D1Database, vaultId: string, userId: string) =>
  assert(
    db,
    `EXISTS (SELECT 1 FROM vault_members WHERE vault_id = ?1 AND user_id = ?2 AND role IN ('owner', 'write'))`,
    vaultId,
    userId,
  );

/** Bumps the vault revision; returns the statement (RETURNING revision). */
function bump(db: D1Database, vaultId: string, t: number): D1PreparedStatement {
  return db
    .prepare('UPDATE vaults SET revision = revision + 1, updated_at = ?2 WHERE id = ?1 RETURNING revision')
    .bind(vaultId, t);
}

vaults.get('/', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT v.id, m.role, v.revision, m.wrapped_vault_key, v.encrypted_meta, v.updated_at
     FROM vault_members m JOIN vaults v ON v.id = m.vault_id WHERE m.user_id = ?1 ORDER BY v.created_at`,
  )
    .bind(c.var.auth.userId)
    .all<{ id: string; role: Role; revision: number; wrapped_vault_key: string; encrypted_meta: string; updated_at: number }>();
  return c.json({
    vaults: results.map((r) => ({
      id: r.id,
      role: r.role,
      revision: r.revision,
      wrappedVaultKey: r.wrapped_vault_key,
      encryptedMeta: r.encrypted_meta,
      updatedAt: r.updated_at,
    })),
  });
});

vaults.post('/', bodyLimit({ maxSize: ITEM_BODY_LIMIT, onError: tooLarge }), async (c) => {
  const req = await body(c, NewVault);
  const db = c.env.DB;
  const t = now();
  try {
    await db.batch([
      db
        .prepare(
          'INSERT INTO vaults (id, revision, encrypted_meta, created_by, created_at, updated_at) VALUES (?1, 0, ?2, ?3, ?4, ?4)',
        )
        .bind(req.id, req.encryptedMeta, c.var.auth.userId, t),
      db
        .prepare(`INSERT INTO vault_members (vault_id, user_id, role, wrapped_vault_key) VALUES (?1, ?2, 'owner', ?3)`)
        .bind(req.id, c.var.auth.userId, req.wrappedVaultKey),
    ]);
  } catch {
    fail('conflict');
  }
  return c.json({ id: req.id }, 201);
});

const Since = z.coerce.number().int().nonnegative().default(0);

vaults.get('/:vaultId/items', async (c) => {
  const vaultId = param(c.req.param('vaultId'), Id);
  const since = param(c.req.query('since'), Since);
  const db = c.env.DB;
  await membership(db, vaultId, c.var.auth.userId);
  const [vault, items] = await db.batch<Record<string, unknown>>([
    db.prepare('SELECT revision FROM vaults WHERE id = ?1').bind(vaultId),
    db
      .prepare(
        'SELECT id, revision, ciphertext, updated_at FROM items WHERE vault_id = ?1 AND revision > ?2 ORDER BY revision, id LIMIT ?3',
      )
      .bind(vaultId, since, ITEMS_PAGE + 1),
  ]);
  let rows = items?.results ?? [];
  let revision = (vault?.results[0]?.['revision'] as number | undefined) ?? 0;
  let hasMore = false;
  if (rows.length > ITEMS_PAGE) {
    // Pages end on a revision boundary so `since` never skips items sharing a revision
    // (a batch writes ≤ 40 items with one revision, far below the page size).
    const cut = rows[ITEMS_PAGE]!['revision'] as number;
    rows = rows.filter((r) => (r['revision'] as number) < cut);
    revision = (rows.at(-1)?.['revision'] as number | undefined) ?? since;
    hasMore = true;
  }
  return c.json({
    revision,
    hasMore,
    items: rows.map((r) => ({
      id: r['id'] as string,
      revision: r['revision'] as number,
      ciphertext: (r['ciphertext'] as string | null) ?? null,
      updatedAt: r['updated_at'] as number,
    })),
  });
});

vaults.put('/:vaultId/items/:itemId', bodyLimit({ maxSize: ITEM_BODY_LIMIT, onError: tooLarge }), async (c) => {
  const vaultId = param(c.req.param('vaultId'), Id);
  const itemId = param(c.req.param('itemId'), Id);
  const req = await body(c, PutItemRequest);
  const db = c.env.DB;
  const userId = c.var.auth.userId;
  requireWrite(await membership(db, vaultId, userId));
  const t = now();
  const write =
    req.baseRevision === 0
      ? db
          .prepare(
            `INSERT INTO items (vault_id, id, revision, ciphertext, updated_at)
             SELECT ?1, ?2, (SELECT revision FROM vaults WHERE id = ?1), ?3, ?4
             WHERE NOT EXISTS (SELECT 1 FROM items WHERE vault_id = ?1 AND id = ?2)`,
          )
          .bind(vaultId, itemId, req.ciphertext, t)
      : db
          .prepare(
            `UPDATE items SET ciphertext = ?3, updated_at = ?4, revision = (SELECT revision FROM vaults WHERE id = ?1)
             WHERE vault_id = ?1 AND id = ?2 AND revision = ?5 AND ciphertext IS NOT NULL`,
          )
          .bind(vaultId, itemId, req.ciphertext, t, req.baseRevision);
  const [, bumped, written] = await db.batch<{ revision: number }>([canWrite(db, vaultId, userId), bump(db, vaultId, t), write]);
  // A conflict still consumed a revision number; gaps are harmless for delta sync.
  if (written?.meta.changes !== 1) fail('conflict');
  return c.json({ revision: bumped!.results[0]!.revision });
});

vaults.delete('/:vaultId/items/:itemId', async (c) => {
  const vaultId = param(c.req.param('vaultId'), Id);
  const itemId = param(c.req.param('itemId'), Id);
  const req = await body(c, DeleteItemRequest);
  const db = c.env.DB;
  const userId = c.var.auth.userId;
  requireWrite(await membership(db, vaultId, userId));
  const t = now();
  const [, bumped, written] = await db.batch<{ revision: number }>([
    canWrite(db, vaultId, userId),
    bump(db, vaultId, t),
    // Tombstone (ciphertext NULL) so other devices learn about the deletion.
    db
      .prepare(
        `UPDATE items SET ciphertext = NULL, updated_at = ?3, revision = (SELECT revision FROM vaults WHERE id = ?1)
         WHERE vault_id = ?1 AND id = ?2 AND revision = ?4 AND ciphertext IS NOT NULL`,
      )
      .bind(vaultId, itemId, t, req.baseRevision),
  ]);
  if (written?.meta.changes !== 1) fail('conflict');
  return c.json({ revision: bumped!.results[0]!.revision });
});

vaults.post('/:vaultId/items/batch', bodyLimit({ maxSize: MAX_BATCH_BYTES, onError: tooLarge }), async (c) => {
  const vaultId = param(c.req.param('vaultId'), Id);
  const req = await body(c, BatchCreateRequest);
  const ids = new Set(req.items.map((i) => i.id));
  if (ids.size !== req.items.length) fail('bad_request');
  const db = c.env.DB;
  const userId = c.var.auth.userId;
  requireWrite(await membership(db, vaultId, userId));
  const t = now();
  let results: D1Result<{ revision: number }>[];
  try {
    results = await db.batch<{ revision: number }>([
      canWrite(db, vaultId, userId),
      bump(db, vaultId, t),
      ...req.items.map((item) =>
        db
          .prepare(
            `INSERT INTO items (vault_id, id, revision, ciphertext, updated_at)
             VALUES (?1, ?2, (SELECT revision FROM vaults WHERE id = ?1), ?3, ?4)`,
          )
          .bind(vaultId, item.id, item.ciphertext, t),
      ),
    ]);
  } catch {
    // Any existing id (or lost write permission) aborts the whole batch.
    fail('conflict');
  }
  return c.json({ revision: results[1]!.results[0]!.revision });
});
