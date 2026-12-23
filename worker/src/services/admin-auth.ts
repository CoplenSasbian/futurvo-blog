import type { Env } from '../env';
import { ADMIN_SESSION_PREFIX, ADMIN_SESSION_TTL_SECONDS } from '../constants';
import { isPlainObject } from '../validation';

export function timingSafeEqual(a: string, b: string): boolean {
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) diff |= left[i]! ^ right[i]!;
  return diff === 0;
}

export function generateSessionToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export interface AdminSession {
  createdAt: string;
  expiresAt: string;
}

export async function getAdminSession(
  request: Request,
  env: Env,
): Promise<{ token: string; session: AdminSession } | null> {
  if (!env.SITE_KV) return null;
  const header = request.headers.get('Authorization') ?? '';
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  const token = match?.[1]?.trim() ?? '';
  if (!/^[a-f0-9]{64}$/.test(token)) return null;
  const key = `${ADMIN_SESSION_PREFIX}${token}`;
  const raw = await env.SITE_KV.get(key);
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    await env.SITE_KV.delete(key);
    return null;
  }
  if (
    !isPlainObject(parsed) ||
    typeof parsed.createdAt !== 'string' ||
    typeof parsed.expiresAt !== 'string'
  ) {
    await env.SITE_KV.delete(key);
    return null;
  }
  const expiresMs = Date.parse(parsed.expiresAt);
  if (!Number.isFinite(expiresMs) || expiresMs <= Date.now()) {
    await env.SITE_KV.delete(key);
    return null;
  }
  return { token, session: { createdAt: parsed.createdAt, expiresAt: parsed.expiresAt } };
}

export interface AdminLogContext {
  ip: string;
  country: string;
  region: string;
  city: string;
  colo: string;
  timezone: string;
  userAgent: string;
}

export function readAdminLogContext(request: Request): AdminLogContext {
  const cf = (request as unknown as { cf?: Record<string, unknown> }).cf ?? {};
  const asText = (value: unknown) => (typeof value === 'string' ? value : '');
  const forwarded = (request.headers.get('X-Forwarded-For') ?? '').split(',')[0]?.trim() ?? '';
  const ip = (request.headers.get('CF-Connecting-IP') ?? '').trim() || forwarded;
  return {
    ip: ip.slice(0, 64),
    country: asText(cf.country).slice(0, 64),
    region: asText(cf.region).slice(0, 128),
    city: asText(cf.city).slice(0, 128),
    colo: asText(cf.colo).slice(0, 32),
    timezone: asText(cf.timezone).slice(0, 64),
    userAgent: (request.headers.get('User-Agent') ?? '').slice(0, 300),
  };
}

export async function writeAdminLog(
  env: Env,
  request: Request,
  action: string,
  detail = '',
): Promise<void> {
  try {
    const context = readAdminLogContext(request);
    await env.DB.prepare(
      `INSERT INTO admin_logs (action, ip, country, region, city, colo, timezone, user_agent, detail, created_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`,
    )
      .bind(
        action,
        context.ip,
        context.country,
        context.region,
        context.city,
        context.colo,
        context.timezone,
        context.userAgent,
        detail.slice(0, 500),
        new Date().toISOString(),
      )
      .run();
  } catch {
    // 审计日志写入失败不应影响主流程
  }
}

export interface AdminLogRow {
  id: number;
  action: string;
  ip: string;
  country: string;
  region: string;
  city: string;
  colo: string;
  timezone: string;
  user_agent: string;
  detail: string;
  created_at: string;
}

export async function readAdminLogs(db: D1Database, limit: number, offset: number) {
  const result = await db
    .prepare(
      `SELECT id, action, ip, country, region, city, colo, timezone, user_agent, detail, created_at
       FROM admin_logs ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
    )
    .bind(limit, offset)
    .all<AdminLogRow>();
  return (result.results ?? []).map((row) => ({
    id: Number(row.id),
    action: row.action,
    ip: row.ip,
    country: row.country,
    region: row.region,
    city: row.city,
    colo: row.colo,
    timezone: row.timezone,
    userAgent: row.user_agent,
    detail: row.detail,
    createdAt: row.created_at,
  }));
}
