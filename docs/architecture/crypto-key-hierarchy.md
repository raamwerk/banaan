# Crypto key hierarchy

Normative detail behind [SECURITY.md §4](../../SECURITY.md#4-key-hierarchy). The code lives in
`packages/crypto/src` (`keys.ts`, `aead.ts`, `kdf.ts`, `records.ts`, `recovery.ts`).

## Keys

| Key | Size | Origin | Stored as | Wrapped by |
|---|---|---|---|---|
| OPAQUE export key | 64 B | OPAQUE login/registration (client Argon2id) | never stored | — |
| Password Wrap Key (PWK) | 32 B | `BLAKE2b-256(key=export_key, "banaan/v1/kdf/password-wrap")` | never stored | — |
| Recovery Key (RK) | 32 B | CSPRNG at signup / on every recovery | user's emergency kit only | — |
| Recovery Wrap Key (RWK) | 32 B | `BLAKE2b-256(key=RK, "banaan/v1/kdf/recovery-wrap")` | never stored | — |
| Recovery Auth Key (RAK) | 32 B | `BLAKE2b-256(key=RK, "banaan/v1/kdf/recovery-auth")` | server stores `SHA-256(RAK)` | — |
| Local Wrap Key (LWK) | 32 B | `Argon2id13(NFKC(password), device salt 16 B, ops 3, mem 64 MiB, p 1)` | never stored | — |
| Account Key (AK) | 32 B | CSPRNG at signup, never changes | wrapped only | PWK, RWK, LWK (per device) |
| X25519 keypair | 32 B sk | `crypto_box_keypair` | sk wrapped, pk plain | AK |
| Ed25519 keypair | 64 B sk | `crypto_sign_keypair` | sk wrapped, pk plain | AK |
| Vault Key (VK) | 32 B | CSPRNG per vault | wrapped per member | AK (own) / sealed box (shared, planned) |

AK directly encrypts several kinds of data (private keys, vault keys, the refresh token). They
are kept apart only by their AEAD purpose labels and identifiers, which is sound for an AEAD
with unique random nonces.

## Envelope

```
envelope = 0x01 ‖ nonce[24] ‖ XChaCha20-Poly1305-IETF(key, plaintext, AD)
AD       = 0x01 ‖ u16be(len) ‖ "banaan/v1/<purpose>" ‖ ( u16be(len) ‖ utf8(id) )*
```

The first AD byte is the raw envelope version, outside the length-prefixed parts. `open()`
rejects any other version byte. A future v2 must build its AD from the parsed version.

## Contexts (purpose | identifiers)

| Purpose | Identifiers | Key | Plaintext |
|---|---|---|---|
| `account-key/password` | userId | PWK | AK |
| `account-key/recovery` | userId | RWK | AK |
| `account-key/local` | userId, deviceId | LWK | AK |
| `private-key/x25519` | userId | AK | X25519 sk |
| `private-key/ed25519` | userId | AK | Ed25519 sk |
| `vault-key` | vaultId, userId | AK | VK |
| `vault-meta` | vaultId | VK | padded JSON `{ name, … }` |
| `item` | vaultId, itemId | VK | padded JSON item |
| `refresh-token` | userId, deviceId | AK | refresh token (UTF-8) |

Signature: `Ed25519(sk, AD("box-public-key", userId) ‖ x25519_pk)` (the AD encoding here is
without the version prefix byte). Recovery-key checksum:
`BLAKE2b-16bit(message=RK, key="banaan/v1/recovery-checksum")`.

`openAccount` recomputes both public keys from the decrypted private keys and compares them with
the server-supplied bundle, so the server cannot substitute its own keypair (audit M1).

## Recovery key text

`base32-crockford(RK ‖ checksum)` = 55 characters in 11 groups of 5, e.g.
`000G4-0R40M-30E20-…`. Parsing is case-insensitive, ignores spaces and dashes, maps I/L→1 and
O→0, rejects non-zero padding bits and verifies the checksum.

## Flows

**Signup:** OPAQUE registration → export key → `createAccount` (AK, keypairs, RK) → personal
vault (VK, encrypted meta) → upload the bundle, `RAK`, OPAQUE record, vault. The client shows the
recovery kit once and creates the local unlock record.

**Login (new device):** OPAQUE login → export key → unwrap AK → `openAccount` → unwrap VKs →
create the local unlock record and seal the refresh token under AK.

**Unlock (known device, works offline):** Argon2id(password) → LWK → AK → keys. Refresh the
session in the background when online. If the server's `passwordEpoch` is higher than the local
one, force a full login.

**Recovery:** RK → RAK proves knowledge of the recovery key → the server returns AK wrapped by RWK,
the key bundle and a single-use challenge → the client unwraps AK, verifies the bundle, runs a new
OPAQUE registration for the new password, wraps AK for the new password and for a **new** recovery
key, and signs everything (plus the challenge) with the account's Ed25519 key. The server verifies
the signature against the stored public key and atomically replaces the record and wraps, consumes
the challenge, revokes all sessions and pending logins, and bumps `passwordEpoch`. AK itself is
unchanged: the old RK and password still open *older copies* of the wraps (SECURITY.md §4.4).
