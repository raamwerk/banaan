# Sync protocol

Each vault has a monotonically increasing `revision`. Every write (create, update, delete,
batch) increments it in the same D1 transaction and stamps the touched items with the new value.

- **Pull:** `GET /vaults/:id/items?since=<last seen revision>` returns every item with
  `revision > since` (tombstones have `ciphertext: null`) plus the vault's current revision.
  Revision numbers can have gaps (a rejected conflicting write still consumes one), which is
  harmless.
- **Push:** `PUT` with `baseRevision` = the item revision the edit started from (0 = new item).
  If the stored revision differs, the server answers `409 conflict` and changes nothing.
- **Delete:** `DELETE` with `baseRevision`; the item becomes a tombstone, so other devices learn about it.

## Client cache (phase 1)

The client keeps an encrypted mirror in IndexedDB: vault list, wrapped keys and item ciphertexts
plus the last revision per vault. Offline, the vault opens read-only from the cache. Edits need
the server.

## Planned (phase 2)

- Offline edits queued locally (encrypted) and replayed on reconnect.
- Conflict resolution on 409: fetch the newer version, keep both as a "conflicted copy" unless one
  side only changed fields the other did not touch.
- Signed per-vault manifests against rollback (SECURITY.md §9).
