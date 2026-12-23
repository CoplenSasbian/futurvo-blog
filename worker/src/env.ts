export interface Env {
  DB: D1Database;
  ALLOWED_ORIGINS?: string;
  SITE_KV?: KVNamespace;
  ADMIN_TOKEN?: string;
}
