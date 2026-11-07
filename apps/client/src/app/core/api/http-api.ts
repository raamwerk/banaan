import type { Account, InstanceInfo, ItemsResponse, SessionResponse, Tokens, Vault } from '@banaan/protocol';
import { API_PREFIX, ERROR_CODES, type ErrorCode } from '@banaan/protocol/constants';
import { type Api, ApiError, type InviteInfo, type SessionInfo, type TokenProvider } from './api';

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';

/**
 * fetch-based client. Base URL is '' on the web (same origin) and the user-configured server URL
 * in the desktop/mobile shells. Never puts secrets in URLs (SECURITY.md §7).
 */
export class HttpApi implements Api {
  private tokens: TokenProvider | undefined;

  constructor(private readonly baseUrl: () => string) {}

  setTokenProvider(provider: TokenProvider): void {
    this.tokens = provider;
  }

  private async request<T>(method: Method, path: string, body?: unknown, auth = false, retried = false): Promise<T> {
    const headers: Record<string, string> = {};
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (auth) {
      // Expired locally (or not yet fetched after unlock): renew before sending.
      const token = this.tokens?.accessToken() ?? (await this.tokens?.renew());
      if (!token) throw new ApiError('unauthorized', 401);
      headers['authorization'] = `Bearer ${token}`;
    }
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl()}${API_PREFIX}${path}`, {
        method,
        headers,
        body: body === undefined ? null : JSON.stringify(body),
        credentials: 'omit',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        redirect: 'error',
      });
    } catch {
      throw new ApiError('network', 0);
    }
    if (res.status === 401 && auth && !retried && this.tokens) {
      const renewed = await this.tokens.renew(headers['authorization']?.slice('Bearer '.length));
      if (renewed) return this.request<T>(method, path, body, auth, true);
    }
    if (!res.ok) {
      let code: ErrorCode = 'server_error';
      try {
        const body: unknown = await res.json();
        const e = (body as { error?: unknown } | null)?.error;
        if (typeof e === 'string' && (ERROR_CODES as readonly string[]).includes(e)) code = e as ErrorCode;
      } catch {
        /* keep generic */
      }
      throw new ApiError(code, res.status);
    }
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }

  instance = () => this.request<InstanceInfo>('GET', '/instance');
  registerStart: Api['registerStart'] = (req) => this.request('POST', '/auth/register/start', req);
  registerFinish: Api['registerFinish'] = (req) => this.request<SessionResponse>('POST', '/auth/register/finish', req);
  loginStart: Api['loginStart'] = (req) => this.request('POST', '/auth/login/start', req);
  loginFinish: Api['loginFinish'] = (req) => this.request<SessionResponse>('POST', '/auth/login/finish', req);
  refresh = async (refreshToken: string) =>
    (await this.request<{ tokens: Tokens }>('POST', '/auth/refresh', { refreshToken })).tokens;
  logout = () => this.request<void>('POST', '/auth/logout', undefined, true);
  account = () => this.request<Account>('GET', '/auth/account', undefined, true);
  recoveryStart: Api['recoveryStart'] = (req) => this.request('POST', '/auth/recovery/start', req);
  recoveryFinish: Api['recoveryFinish'] = (req) => this.request<SessionResponse>('POST', '/auth/recovery/finish', req);

  sessions = async () => (await this.request<{ sessions: SessionInfo[] }>('GET', '/sessions', undefined, true)).sessions;
  revokeSession = (id: string) => this.request<void>('DELETE', `/sessions/${encodeURIComponent(id)}`, undefined, true);
  invites = async () => (await this.request<{ invites: InviteInfo[] }>('GET', '/invites', undefined, true)).invites;
  createInvite = (expiresInDays: number) =>
    this.request<{ id: string; code: string; expiresAt: number }>('POST', '/invites', { expiresInDays }, true);
  revokeInvite = (id: string) => this.request<void>('DELETE', `/invites/${encodeURIComponent(id)}`, undefined, true);

  vaults = async () => (await this.request<{ vaults: Vault[] }>('GET', '/vaults', undefined, true)).vaults;
  createVault: Api['createVault'] = async (v) => {
    await this.request('POST', '/vaults', v, true);
  };
  items = (vaultId: string, since: number) =>
    this.request<ItemsResponse>('GET', `/vaults/${encodeURIComponent(vaultId)}/items?since=${since}`, undefined, true);
  putItem = async (vaultId: string, itemId: string, ciphertext: string, baseRevision: number) =>
    (
      await this.request<{ revision: number }>(
        'PUT',
        `/vaults/${encodeURIComponent(vaultId)}/items/${encodeURIComponent(itemId)}`,
        { ciphertext, baseRevision },
        true,
      )
    ).revision;
  deleteItem = async (vaultId: string, itemId: string, baseRevision: number) =>
    (
      await this.request<{ revision: number }>(
        'DELETE',
        `/vaults/${encodeURIComponent(vaultId)}/items/${encodeURIComponent(itemId)}`,
        { baseRevision },
        true,
      )
    ).revision;
  batchCreate = async (vaultId: string, items: { id: string; ciphertext: string }[]) =>
    (await this.request<{ revision: number }>('POST', `/vaults/${encodeURIComponent(vaultId)}/items/batch`, { items }, true))
      .revision;
}
