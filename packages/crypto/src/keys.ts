import { open, randomKey, seal, wipe } from './aead';
import { associatedData, concat, fromB64, fromUtf8, toB64, utf8 } from './encoding';
import { deriveLocalWrapKey, deriveSubkey, KDF_LABEL, newLocalKdfParams, type LocalKdfParams } from './kdf';
import { sodium } from './sodium';

/**
 * Account key hierarchy (SECURITY.md §4, docs/architecture/crypto-key-hierarchy.md).
 * All functions are synchronous and expect `sodiumReady()` to have resolved.
 */

export interface KeyPair {
  publicKey: Uint8Array;
  privateKey: Uint8Array;
}

/** Decrypted account secrets. Held only in the crypto worker; wipe with `wipeAccountSecrets`. */
export interface AccountSecrets {
  userId: string;
  accountKey: Uint8Array;
  box: KeyPair;
  sign: KeyPair;
}

/** What the server stores for an account (all opaque to the server). */
export interface AccountKeyBundle {
  wrappedAccountKeyPassword: string;
  wrappedAccountKeyRecovery: string;
  boxPublicKey: string;
  signPublicKey: string;
  boxPublicKeySignature: string;
  wrappedBoxPrivateKey: string;
  wrappedSignPrivateKey: string;
}

const ctx = {
  akPassword: (userId: string) => ({ purpose: 'account-key/password', ids: [userId] }),
  akRecovery: (userId: string) => ({ purpose: 'account-key/recovery', ids: [userId] }),
  akLocal: (userId: string, deviceId: string) => ({ purpose: 'account-key/local', ids: [userId, deviceId] }),
  boxSk: (userId: string) => ({ purpose: 'private-key/x25519', ids: [userId] }),
  signSk: (userId: string) => ({ purpose: 'private-key/ed25519', ids: [userId] }),
  vaultKey: (vaultId: string, userId: string) => ({ purpose: 'vault-key', ids: [vaultId, userId] }),
  refreshToken: (userId: string, deviceId: string) => ({ purpose: 'refresh-token', ids: [userId, deviceId] }),
};

function passwordWrapKey(exportKeyB64: string): Uint8Array {
  const exportKey = fromB64(exportKeyB64);
  try {
    return deriveSubkey(exportKey, KDF_LABEL.passwordWrap);
  } finally {
    wipe(exportKey);
  }
}

function boxKeyMessage(userId: string, publicKey: Uint8Array): Uint8Array {
  return concat(associatedData('box-public-key', userId), publicKey);
}

/** Proof of possession of the recovery key; the server stores only SHA-256 of this. */
export function recoveryAuthKey(recoveryKey: Uint8Array): string {
  const k = deriveSubkey(recoveryKey, KDF_LABEL.recoveryAuth);
  try {
    return toB64(k);
  } finally {
    wipe(k);
  }
}

export function createAccount(
  userId: string,
  exportKeyB64: string,
  recoveryKey: Uint8Array,
): { secrets: AccountSecrets; bundle: AccountKeyBundle } {
  const s = sodium();
  const accountKey = randomKey();
  const box = s.crypto_box_keypair();
  const sign = s.crypto_sign_keypair();
  const pwk = passwordWrapKey(exportKeyB64);
  const rwk = deriveSubkey(recoveryKey, KDF_LABEL.recoveryWrap);
  let ok = false;
  try {
    const bundle: AccountKeyBundle = {
      wrappedAccountKeyPassword: toB64(seal(pwk, accountKey, ctx.akPassword(userId))),
      wrappedAccountKeyRecovery: toB64(seal(rwk, accountKey, ctx.akRecovery(userId))),
      boxPublicKey: toB64(box.publicKey),
      signPublicKey: toB64(sign.publicKey),
      boxPublicKeySignature: toB64(s.crypto_sign_detached(boxKeyMessage(userId, box.publicKey), sign.privateKey)),
      wrappedBoxPrivateKey: toB64(seal(accountKey, box.privateKey, ctx.boxSk(userId))),
      wrappedSignPrivateKey: toB64(seal(accountKey, sign.privateKey, ctx.signSk(userId))),
    };
    ok = true;
    return {
      secrets: {
        userId,
        accountKey,
        box: { publicKey: box.publicKey, privateKey: box.privateKey },
        sign: { publicKey: sign.publicKey, privateKey: sign.privateKey },
      },
      bundle,
    };
  } finally {
    wipe(pwk, rwk);
    if (!ok) wipe(accountKey, box.privateKey, sign.privateKey);
  }
}

export function unwrapAccountKeyWithPassword(userId: string, exportKeyB64: string, wrapped: string): Uint8Array {
  const pwk = passwordWrapKey(exportKeyB64);
  try {
    return open(pwk, fromB64(wrapped), ctx.akPassword(userId));
  } finally {
    wipe(pwk);
  }
}

export function unwrapAccountKeyWithRecovery(userId: string, recoveryKey: Uint8Array, wrapped: string): Uint8Array {
  const rwk = deriveSubkey(recoveryKey, KDF_LABEL.recoveryWrap);
  try {
    return open(rwk, fromB64(wrapped), ctx.akRecovery(userId));
  } finally {
    wipe(rwk);
  }
}

/** Re-wrap AK for a new password (password change / recovery). */
export function wrapAccountKeyForPassword(userId: string, accountKey: Uint8Array, exportKeyB64: string): string {
  const pwk = passwordWrapKey(exportKeyB64);
  try {
    return toB64(seal(pwk, accountKey, ctx.akPassword(userId)));
  } finally {
    wipe(pwk);
  }
}

/** Wrap AK under a (new) recovery key — used when the recovery key is rotated on use. */
export function wrapAccountKeyForRecovery(userId: string, accountKey: Uint8Array, recoveryKey: Uint8Array): string {
  const rwk = deriveSubkey(recoveryKey, KDF_LABEL.recoveryWrap);
  try {
    return toB64(seal(rwk, accountKey, ctx.akRecovery(userId)));
  } finally {
    wipe(rwk);
  }
}

/**
 * Decrypts the private keys and checks that the server-supplied public keys belong to them:
 * the public keys are recomputed from the (authenticated) private keys and compared, so a
 * server cannot substitute its own keypair + signature (crypto audit M1). The self-signature
 * is verified as well, because other users will rely on it for sharing.
 */
export function openAccount(userId: string, accountKey: Uint8Array, bundle: AccountKeyBundle): AccountSecrets {
  const s = sodium();
  let boxPrivateKey: Uint8Array | undefined;
  let signPrivateKey: Uint8Array | undefined;
  let ok = false;
  try {
    boxPrivateKey = open(accountKey, fromB64(bundle.wrappedBoxPrivateKey), ctx.boxSk(userId));
    signPrivateKey = open(accountKey, fromB64(bundle.wrappedSignPrivateKey), ctx.signSk(userId));
    const boxPublicKey = s.crypto_scalarmult_base(boxPrivateKey);
    const signPublicKey = s.crypto_sign_ed25519_sk_to_pk(signPrivateKey);
    // Length checks first: libsodium throws (before we could wipe) on mismatched lengths.
    const claimedBox = fromB64(bundle.boxPublicKey);
    const claimedSign = fromB64(bundle.signPublicKey);
    const signature = fromB64(bundle.boxPublicKeySignature);
    const matches =
      claimedBox.length === boxPublicKey.length &&
      claimedSign.length === signPublicKey.length &&
      signature.length === s.crypto_sign_BYTES &&
      s.memcmp(boxPublicKey, claimedBox) &&
      s.memcmp(signPublicKey, claimedSign) &&
      s.crypto_sign_verify_detached(signature, boxKeyMessage(userId, boxPublicKey), signPublicKey);
    if (!matches) throw new Error('account public keys do not match private keys');
    ok = true;
    return {
      userId,
      accountKey,
      box: { publicKey: boxPublicKey, privateKey: boxPrivateKey },
      sign: { publicKey: signPublicKey, privateKey: signPrivateKey },
    };
  } finally {
    // Every failure path wipes the decrypted private keys (crypto audit #2, L1).
    if (!ok) wipe(boxPrivateKey, signPrivateKey);
  }
}

/** Ed25519 signature with the account signing key (used to authorise recovery/finish). */
export function signWithAccount(secrets: AccountSecrets, message: Uint8Array): string {
  return toB64(sodium().crypto_sign_detached(message, secrets.sign.privateKey));
}

export function wipeAccountSecrets(secrets: AccountSecrets | undefined | null): void {
  if (!secrets) return;
  wipe(secrets.accountKey, secrets.box.privateKey, secrets.sign.privateKey);
}

// --- Vault keys --------------------------------------------------------------------------

export function newVaultKey(): Uint8Array {
  return randomKey();
}

export function wrapVaultKey(accountKey: Uint8Array, vaultId: string, userId: string, vaultKey: Uint8Array): string {
  return toB64(seal(accountKey, vaultKey, ctx.vaultKey(vaultId, userId)));
}

export function unwrapVaultKey(accountKey: Uint8Array, vaultId: string, userId: string, wrapped: string): Uint8Array {
  return open(accountKey, fromB64(wrapped), ctx.vaultKey(vaultId, userId));
}

// --- Local (offline) unlock ----------------------------------------------------------------

export interface LocalUnlockRecord {
  alg: 'argon2id13';
  opslimit: number;
  memlimit: number;
  salt: string;
  wrappedAccountKey: string;
}

export function createLocalUnlock(userId: string, deviceId: string, password: string, accountKey: Uint8Array): LocalUnlockRecord {
  const params = newLocalKdfParams();
  const lwk = deriveLocalWrapKey(password, params);
  try {
    return {
      alg: params.alg,
      opslimit: params.opslimit,
      memlimit: params.memlimit,
      salt: toB64(params.salt),
      wrappedAccountKey: toB64(seal(lwk, accountKey, ctx.akLocal(userId, deviceId))),
    };
  } finally {
    wipe(lwk);
  }
}

export function openLocalUnlock(userId: string, deviceId: string, password: string, record: LocalUnlockRecord): Uint8Array {
  const params: LocalKdfParams = {
    alg: record.alg,
    opslimit: record.opslimit,
    memlimit: record.memlimit,
    salt: fromB64(record.salt),
  };
  const lwk = deriveLocalWrapKey(password, params);
  try {
    return open(lwk, fromB64(record.wrappedAccountKey), ctx.akLocal(userId, deviceId));
  } finally {
    wipe(lwk);
  }
}

// --- Refresh token at rest -------------------------------------------------------------------

export function sealRefreshToken(accountKey: Uint8Array, userId: string, deviceId: string, token: string): string {
  return toB64(seal(accountKey, utf8(token), ctx.refreshToken(userId, deviceId)));
}

export function openRefreshToken(accountKey: Uint8Array, userId: string, deviceId: string, sealed: string): string {
  return fromUtf8(open(accountKey, fromB64(sealed), ctx.refreshToken(userId, deviceId)));
}
