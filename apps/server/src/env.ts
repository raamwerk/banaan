export interface Env {
  DB: D1Database;
  ASSETS?: Fetcher;
  /** Worker secret: OPAQUE server setup (SECURITY.md §3). */
  OPAQUE_SERVER_SETUP: string;
  /** Worker secret: token required to create the first (admin) account (SECURITY.md §6). */
  BOOTSTRAP_TOKEN: string;
  /** Comma-separated extra CORS origins (native app origins). */
  ALLOWED_ORIGINS?: string;
}

export interface AuthContext {
  userId: string;
  sessionId: string;
  isAdmin: boolean;
}

export interface AppEnv {
  Bindings: Env;
  Variables: { auth: AuthContext };
}
