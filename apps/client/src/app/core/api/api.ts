import { InjectionToken } from '@angular/core';
import type { ErrorCode } from '@banaan/protocol/constants';
import type {
  Account,
  AccountKeyBundle,
  InstanceInfo,
  ItemsResponse,
  NewVault,
  RegistrationCredential,
  SessionResponse,
  Tokens,
  Vault,
} from '@banaan/protocol';

/** Thrown for any non-2xx response; carries only the generic protocol error code. */
export class ApiError extends Error {
  constructor(
    public readonly code: ErrorCode | 'network',
    public readonly status: number,
  ) {
    super(code);
    this.name = 'ApiError';
  }
}

export interface SessionInfo {
  id: string;
  deviceName: string;
  createdAt: number;
  lastUsedAt: number;
  current: boolean;
}

export interface InviteInfo {
  id: string;
  createdAt: number;
  expiresAt: number;
  used: boolean;
}

/**
 * Supplies the current access token and renews it. Implemented by SessionService, which keeps
 * the refresh token encrypted at rest.
 */
export interface TokenProvider {
  accessToken(): string | undefined;
  /**
   * Renews tokens after `rejected` was refused by the server (401); returns the new access token,
   * or undefined if the session is gone. Concurrent callers share one refresh.
   */
  renew(rejected?: string): Promise<string | undefined>;
}

/** Banaan HTTP API (docs/architecture/api.md). Implemented by HttpApi and MockApi. */
export interface Api {
  setTokenProvider(provider: TokenProvider): void;

  instance(): Promise<InstanceInfo>;
  registerStart(req: {
    username: string;
    credential: RegistrationCredential;
    registrationRequest: string;
  }): Promise<{ registrationResponse: string }>;
  registerFinish(req: {
    username: string;
    userId: string;
    credential: RegistrationCredential;
    registrationRecord: string;
    ksf: Account['ksf'];
    keys: AccountKeyBundle;
    recoveryAuthKey: string;
    personalVault: NewVault;
    deviceName: string;
  }): Promise<SessionResponse>;
  loginStart(req: { username: string; startLoginRequest: string }): Promise<{ loginId: string; loginResponse: string }>;
  loginFinish(req: { loginId: string; finishLoginRequest: string; deviceName: string }): Promise<SessionResponse>;
  refresh(refreshToken: string): Promise<Tokens>;
  logout(): Promise<void>;
  account(): Promise<Account>;
  recoveryStart(req: {
    username: string;
    recoveryAuthKey: string;
    registrationRequest: string;
  }): Promise<{
    userId: string;
    wrappedAccountKeyRecovery: string;
    keys: AccountKeyBundle;
    registrationResponse: string;
    challengeId: string;
    challenge: string;
  }>;
  recoveryFinish(req: {
    username: string;
    recoveryAuthKey: string;
    registrationRecord: string;
    ksf: Account['ksf'];
    wrappedAccountKeyPassword: string;
    newWrappedAccountKeyRecovery: string;
    newRecoveryAuthKey: string;
    deviceName: string;
    challengeId: string;
    signature: string;
  }): Promise<SessionResponse>;

  sessions(): Promise<SessionInfo[]>;
  revokeSession(id: string): Promise<void>;
  invites(): Promise<InviteInfo[]>;
  createInvite(expiresInDays: number): Promise<{ id: string; code: string; expiresAt: number }>;
  revokeInvite(id: string): Promise<void>;

  vaults(): Promise<Vault[]>;
  createVault(v: NewVault): Promise<void>;
  items(vaultId: string, since: number): Promise<ItemsResponse>;
  putItem(vaultId: string, itemId: string, ciphertext: string, baseRevision: number): Promise<number>;
  deleteItem(vaultId: string, itemId: string, baseRevision: number): Promise<number>;
  batchCreate(vaultId: string, items: { id: string; ciphertext: string }[]): Promise<number>;
}

export const API = new InjectionToken<Api>('API');
export const KSF = 'argon2id-m65536-t3-p4' as const;
