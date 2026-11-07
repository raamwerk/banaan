-- Banaan initial schema. See docs/architecture/data-model.md.
-- The server stores only ciphertext, OPAQUE records, public keys, hashes and metadata.

-- Assertion helper: INSERT INTO guard SELECT NULL WHERE NOT (<cond>) aborts the whole D1
-- batch (NOT NULL violation) when <cond> is false. Never holds rows.
CREATE TABLE guard (
  x INTEGER NOT NULL
) STRICT;

CREATE TABLE instance (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL
) STRICT;

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  is_admin INTEGER NOT NULL DEFAULT 0 CHECK (is_admin IN (0, 1)),
  opaque_record TEXT NOT NULL,
  ksf TEXT NOT NULL,
  password_epoch INTEGER NOT NULL DEFAULT 0,
  keys TEXT NOT NULL,                -- JSON AccountKeyBundle (wrapped keys + public keys)
  recovery_verifier TEXT NOT NULL,   -- hex SHA-256(RecoveryAuthKey)
  created_at INTEGER NOT NULL
) STRICT;

CREATE TABLE invites (
  id TEXT PRIMARY KEY,
  code_hash TEXT NOT NULL UNIQUE,    -- hex SHA-256(code)
  created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  used_at INTEGER                    -- NOT NULL once used; validity checks use this column
                                     -- (used_by may become NULL if the user is deleted)
) STRICT;

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_name TEXT NOT NULL,
  access_hash TEXT NOT NULL UNIQUE,
  access_expires_at INTEGER NOT NULL,
  refresh_hash TEXT NOT NULL UNIQUE,
  refresh_expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER NOT NULL
) STRICT;
CREATE INDEX sessions_user ON sessions(user_id);

-- Rotated refresh tokens, kept to detect reuse (which revokes the session).
CREATE TABLE retired_refresh_tokens (
  hash TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL
) STRICT;

-- OPAQUE server login state between login/start and login/finish (single use, 60 s).
CREATE TABLE pending_logins (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  user_id TEXT,                      -- NULL for unknown usernames (fake record)
  state TEXT NOT NULL,
  expires_at INTEGER NOT NULL
) STRICT;

-- Single-use challenges for recovery/finish (signed with the account signing key, 5 min).
CREATE TABLE recovery_challenges (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  challenge TEXT NOT NULL,
  expires_at INTEGER NOT NULL
) STRICT;

CREATE TABLE vaults (
  id TEXT PRIMARY KEY,
  revision INTEGER NOT NULL DEFAULT 0,
  encrypted_meta TEXT NOT NULL,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
) STRICT;

CREATE TABLE vault_members (
  vault_id TEXT NOT NULL REFERENCES vaults(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'write', 'read')),
  wrapped_vault_key TEXT NOT NULL,
  PRIMARY KEY (vault_id, user_id)
) STRICT;
CREATE INDEX vault_members_user ON vault_members(user_id);

CREATE TABLE items (
  vault_id TEXT NOT NULL REFERENCES vaults(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  ciphertext TEXT,                   -- NULL = tombstone
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (vault_id, id)
) STRICT;
CREATE INDEX items_sync ON items(vault_id, revision);

CREATE TABLE rate_limits (
  key TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL
) STRICT;
