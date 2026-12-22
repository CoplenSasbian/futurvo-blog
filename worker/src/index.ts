import linksRaw from './links.json';
import {
  escapeHtml,
  isPlainObject,
  isValidSlug,
  normalizeExternalUrl,
  parseStoredSiteInfo,
  parseAllowedOrigins,
  parseHotParam,
  parseAdminLogPageParams,
  parseLoginInput,
  parseSlugsParam,
  parseTagLimitParam,
  parseTagsParam,
  parseTagsInput,
  parseVisitorsPageParams,
  validateVisitInput,
  validateLinkConfig,
  validateAdminStatsInput,
  validateSiteInfoInput,
} from './validation';

interface Env {
  DB: D1Database;
  ALLOWED_ORIGINS?: string;
  SITE_KV?: KVNamespace;
  ADMIN_TOKEN?: string;
}

const SERVICE_NAME = 'futurvo-blog-views';
const SERVICE_VERSION = '1';
const SITE_CONFIG_KEY = 'site:config';
const ADMIN_SESSION_PREFIX = 'admin:session:';
const ADMIN_SESSION_TTL_SECONDS = 8 * 60 * 60;
const DEFAULT_ALLOWED_ORIGINS = [
  'http://localhost:4321',
  'http://127.0.0.1:4321',
];
const HOME_URL = '/';
const MAX_BODY_BYTES = 2048;
const HTML_SECURITY_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy':
    "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
};

const linksValidation = validateLinkConfig(linksRaw);
const linksConfig = linksValidation.ok ? linksValidation.config : null;

type ApiErrorCode =
  | 'INVALID_SLUG'
  | 'INVALID_URL'
  | 'INVALID_TAGS'
  | 'INVALID_QUERY'
  | 'UNAUTHORIZED'
  | 'INVALID_SITE_CONFIG'
  | 'INVALID_STATS'
  | 'INVALID_VISIT'
  | 'INVALID_JSON'
  | 'PAYLOAD_TOO_LARGE'
  | 'ORIGIN_NOT_ALLOWED'
  | 'METHOD_NOT_ALLOWED'
  | 'NOT_FOUND'
  | 'INTERNAL_ERROR'
  | 'SERVICE_UNAVAILABLE';

const ERROR_MESSAGES: Record<ApiErrorCode, string> = {
  INVALID_SLUG: 'slug 格式不合法',
  INVALID_URL: 'url 格式不合法',
  INVALID_TAGS: 'tags 格式不合法',
  INVALID_QUERY: '查询参数不合法',
  UNAUTHORIZED: '未授权：请检查管理令牌',
  INVALID_SITE_CONFIG: '站点配置格式不合法',
  INVALID_STATS: '热度数据格式不合法',
  INVALID_VISIT: '访客信息格式不合法',
  INVALID_JSON: '请求体不是合法 JSON',
  PAYLOAD_TOO_LARGE: '请求体过大',
  ORIGIN_NOT_ALLOWED: '来源不被允许',
  METHOD_NOT_ALLOWED: '请求方法不被允许',
  NOT_FOUND: '接口不存在',
  INTERNAL_ERROR: '服务暂时不可用',
  SERVICE_UNAVAILABLE: '服务暂时不可用',
};

function apiHeaders(
  origin: string | null,
  originAllowed: boolean,
  extra?: Record<string, string>,
): Headers {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    Vary: 'Origin',
  });
  if (origin && originAllowed) {
    headers.set('Access-Control-Allow-Origin', origin);
  }
  if (extra) {
    for (const [name, value] of Object.entries(extra)) headers.set(name, value);
  }
  return headers;
}

function apiJson(
  body: unknown,
  status: number,
  origin: string | null,
  originAllowed: boolean,
  extra?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: apiHeaders(origin, originAllowed, extra),
  });
}

function apiError(
  code: ApiErrorCode,
  status: number,
  origin: string | null,
  originAllowed: boolean,
  extra?: Record<string, string>,
): Response {
  return apiJson(
    { error: { code, message: ERROR_MESSAGES[code] } },
    status,
    origin,
    originAllowed,
    extra,
  );
}

function preflightResponse(origin: string | null): Response {
  const headers = new Headers({
    'Access-Control-Allow-Methods': 'GET, PUT, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    Vary: 'Origin',
  });
  if (origin) headers.set('Access-Control-Allow-Origin', origin);
  return new Response(null, { status: 204, headers });
}

function methodNotAllowed(
  allow: string,
  origin: string | null,
  originAllowed: boolean,
): Response {
  return apiError('METHOD_NOT_ALLOWED', 405, origin, originAllowed, { Allow: allow });
}

interface JsonBodyResult {
  ok: boolean;
  value?: Record<string, unknown>;
  code?: 'INVALID_JSON' | 'PAYLOAD_TOO_LARGE';
}

async function readJsonObjectBody(request: Request): Promise<JsonBodyResult> {
  const contentLength = request.headers.get('Content-Length');
  if (contentLength !== null) {
    const declared = Number(contentLength);
    if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
      return { ok: false, code: 'PAYLOAD_TOO_LARGE' };
    }
  }

  let buffer: ArrayBuffer;
  try {
    buffer = await request.arrayBuffer();
  } catch {
    return { ok: false, code: 'INVALID_JSON' };
  }
  if (buffer.byteLength > MAX_BODY_BYTES) {
    return { ok: false, code: 'PAYLOAD_TOO_LARGE' };
  }

  const contentType = request.headers.get('Content-Type');
  if (!contentType) return { ok: false, code: 'INVALID_JSON' };
  const mediaType = contentType.split(';')[0]?.trim().toLowerCase();
  if (mediaType !== 'application/json') return { ok: false, code: 'INVALID_JSON' };
  if (buffer.byteLength === 0) return { ok: false, code: 'INVALID_JSON' };

  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    return { ok: false, code: 'INVALID_JSON' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, code: 'INVALID_JSON' };
  }
  if (!isPlainObject(parsed)) return { ok: false, code: 'INVALID_JSON' };
  return { ok: true, value: parsed };
}

async function readViewsForSlugs(
  db: D1Database,
  slugs: string[],
): Promise<Record<string, number>> {
  const views: Record<string, number> = {};
  for (const slug of slugs) views[slug] = 0;
  if (slugs.length === 0) return views;

  const placeholders = slugs.map(() => '?').join(',');
  const result = await db
    .prepare(`SELECT slug, views FROM views WHERE slug IN (${placeholders})`)
    .bind(...slugs)
    .all<{ slug: string; views: number }>();
  for (const row of result.results ?? []) {
    const value = Number(row.views);
    if (row.slug in views && Number.isInteger(value) && value >= 0) {
      views[row.slug] = value;
    }
  }
  return views;
}

async function readHotViews(
  db: D1Database,
  limit: number,
): Promise<Array<{ slug: string; views: number }>> {
  const result = await db
    .prepare(
      'SELECT slug, views FROM views WHERE views > 0 ORDER BY views DESC, slug ASC LIMIT ?',
    )
    .bind(limit)
    .all<{ slug: string; views: number }>();
  return (result.results ?? [])
    .map((row) => ({ slug: row.slug, views: Number(row.views) }))
    .filter((row) => Number.isInteger(row.views) && row.views > 0);
}

async function readHotTags(
  db: D1Database,
  limit: number,
): Promise<Array<{ name: string; views: number }>> {
  const result = await db
    .prepare(
      'SELECT tag, views FROM tag_views WHERE views > 0 ORDER BY views DESC, tag ASC LIMIT ?',
    )
    .bind(limit)
    .all<{ tag: string; views: number }>();
  return (result.results ?? [])
    .map((row) => ({ name: row.tag, views: Number(row.views) }))
    .filter((row) => Number.isInteger(row.views) && row.views > 0);
}

interface HeatColumns {
  views: Record<string, number>;
  realViews: Record<string, number>;
}

async function readAllViews(db: D1Database): Promise<HeatColumns> {
  const result = await db
    .prepare('SELECT slug, views, real_views FROM views ORDER BY slug ASC')
    .all<{ slug: string; views: number; real_views: number }>();
  const views: Record<string, number> = {};
  const realViews: Record<string, number> = {};
  for (const row of result.results ?? []) {
    const displayed = Number(row.views);
    const real = Number(row.real_views);
    if (Number.isInteger(displayed) && displayed > 0) views[row.slug] = displayed;
    if (Number.isInteger(real) && real > 0) realViews[row.slug] = real;
  }
  return { views, realViews };
}

async function readAllTagViews(db: D1Database): Promise<HeatColumns> {
  const result = await db
    .prepare('SELECT tag, views, real_views FROM tag_views ORDER BY tag ASC')
    .all<{ tag: string; views: number; real_views: number }>();
  const views: Record<string, number> = {};
  const realViews: Record<string, number> = {};
  for (const row of result.results ?? []) {
    const displayed = Number(row.views);
    const real = Number(row.real_views);
    if (Number.isInteger(displayed) && displayed > 0) views[row.tag] = displayed;
    if (Number.isInteger(real) && real > 0) realViews[row.tag] = real;
  }
  return { views, realViews };
}

async function incrementView(
  db: D1Database,
  slug: string,
  tags: string[],
  updatedAt: string,
): Promise<number> {
  const statements: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO views (slug, views, real_views, updated_at)
         VALUES (?1, 1, 1, ?2)
         ON CONFLICT(slug) DO UPDATE SET
           views = views + 1,
           real_views = real_views + 1,
           updated_at = excluded.updated_at
         RETURNING views`,
      )
      .bind(slug, updatedAt),
    ...tags.map((tag) =>
      db
        .prepare(
          `INSERT INTO tag_views (tag, views, real_views, updated_at)
           VALUES (?1, 1, 1, ?2)
           ON CONFLICT(tag) DO UPDATE SET
             views = views + 1,
             real_views = real_views + 1,
             updated_at = excluded.updated_at`,
        )
        .bind(tag, updatedAt),
    ),
  ];
  const results = await db.batch(statements);
  const row = (results[0]?.results?.[0] ?? null) as { views: number } | null;
  if (!row) throw new Error('view increment returned no row');
  return Number(row.views);
}

async function incrementLinkClick(
  db: D1Database,
  type: 'external' | 'mapping',
  linkKey: string,
  updatedAt: string,
): Promise<number> {
  const row = await db
    .prepare(
      `INSERT INTO link_clicks (type, link_key, clicks, updated_at)
       VALUES (?1, ?2, 1, ?3)
       ON CONFLICT(type, link_key) DO UPDATE SET
         clicks = clicks + 1,
         updated_at = excluded.updated_at
       RETURNING clicks`,
    )
    .bind(type, linkKey, updatedAt)
    .first<{ clicks: number }>();
  if (!row) throw new Error('click increment returned no row');
  return Number(row.clicks);
}

async function readLinkClicks(db: D1Database): Promise<{
  external: Record<string, number>;
  mapping: Record<string, number>;
}> {
  const external: Record<string, number> = {};
  const mapping: Record<string, number> = {};
  const result = await db
    .prepare(
      'SELECT type, link_key, clicks FROM link_clicks WHERE clicks > 0 ORDER BY type ASC, link_key ASC',
    )
    .all<{ type: string; link_key: string; clicks: number }>();
  for (const row of result.results ?? []) {
    const clicks = Number(row.clicks);
    if (!Number.isInteger(clicks) || clicks <= 0) continue;
    if (row.type === 'external') external[row.link_key] = clicks;
    if (row.type === 'mapping') mapping[row.link_key] = clicks;
  }
  return { external, mapping };
}

async function handleHealth(
  request: Request,
  env: Env,
  origin: string | null,
  originAllowed: boolean,
): Promise<Response> {
  if (request.method !== 'GET') {
    return methodNotAllowed('GET, OPTIONS', origin, originAllowed);
  }
  try {
    await env.DB.prepare('SELECT 1').first();
  } catch {
    return apiError('SERVICE_UNAVAILABLE', 503, origin, originAllowed);
  }
  return apiJson(
    { ok: true, service: SERVICE_NAME, version: SERVICE_VERSION },
    200,
    origin,
    originAllowed,
  );
}

async function handleOverview(
  request: Request,
  url: URL,
  env: Env,
  origin: string | null,
  originAllowed: boolean,
): Promise<Response> {
  if (request.method !== 'GET') {
    return methodNotAllowed('GET, OPTIONS', origin, originAllowed);
  }
  const slugsResult = parseSlugsParam(url.searchParams);
  if (!slugsResult.ok) return apiError(slugsResult.code, 400, origin, originAllowed);
  const hotResult = parseHotParam(url.searchParams);
  if (!hotResult.ok) return apiError('INVALID_QUERY', 400, origin, originAllowed);
  const tagsResult = parseTagsParam(url.searchParams);
  if (!tagsResult.ok) return apiError('INVALID_QUERY', 400, origin, originAllowed);

  const views = await readViewsForSlugs(env.DB, slugsResult.slugs);
  const hot = await readHotViews(env.DB, hotResult.value);
  const tags = await readHotTags(env.DB, tagsResult.value);
  return apiJson(
    { views, hot, tags, generatedAt: new Date().toISOString() },
    200,
    origin,
    originAllowed,
  );
}

function timingSafeEqual(a: string, b: string): boolean {
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) diff |= left[i]! ^ right[i]!;
  return diff === 0;
}

function generateSessionToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

interface AdminSession {
  createdAt: string;
  expiresAt: string;
}

async function getAdminSession(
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

interface AdminLogContext {
  ip: string;
  country: string;
  region: string;
  city: string;
  colo: string;
  timezone: string;
  userAgent: string;
}

function readAdminLogContext(request: Request): AdminLogContext {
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

async function writeAdminLog(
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

interface AdminLogRow {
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

async function readAdminLogs(db: D1Database, limit: number, offset: number) {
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

async function handleSite(
  request: Request,
  env: Env,
  origin: string | null,
  originAllowed: boolean,
): Promise<Response> {
  if (request.method !== 'GET') {
    return methodNotAllowed('GET, OPTIONS', origin, originAllowed);
  }
  if (!env.SITE_KV) return apiError('SERVICE_UNAVAILABLE', 503, origin, originAllowed);
  const raw = await env.SITE_KV.get(SITE_CONFIG_KEY);
  return apiJson(
    { site: parseStoredSiteInfo(raw), generatedAt: new Date().toISOString() },
    200,
    origin,
    originAllowed,
  );
}

async function handleAdminLogin(
  request: Request,
  env: Env,
  origin: string | null,
  originAllowed: boolean,
): Promise<Response> {
  if (request.method !== 'POST') {
    return methodNotAllowed('POST, OPTIONS', origin, originAllowed);
  }
  const expected = env.ADMIN_TOKEN?.trim();
  if (!env.SITE_KV || !expected) {
    return apiError('SERVICE_UNAVAILABLE', 503, origin, originAllowed);
  }
  const body = await readJsonObjectBody(request);
  if (!body.ok) {
    if (body.code === 'PAYLOAD_TOO_LARGE') {
      return apiError('PAYLOAD_TOO_LARGE', 413, origin, originAllowed);
    }
    return apiError('INVALID_JSON', 400, origin, originAllowed);
  }
  const input = parseLoginInput(body.value);
  if (!input.ok) return apiError('INVALID_JSON', 400, origin, originAllowed);
  if (!timingSafeEqual(input.password, expected)) {
    await writeAdminLog(env, request, 'login_failed', '密码错误');
    return apiError('UNAUTHORIZED', 401, origin, originAllowed, { 'WWW-Authenticate': 'Bearer' });
  }
  const token = generateSessionToken();
  const createdAt = new Date().toISOString();
  const expiresAt = new Date(Date.now() + ADMIN_SESSION_TTL_SECONDS * 1000).toISOString();
  await env.SITE_KV.put(
    `${ADMIN_SESSION_PREFIX}${token}`,
    JSON.stringify({ createdAt, expiresAt }),
    { expirationTtl: ADMIN_SESSION_TTL_SECONDS },
  );
  await writeAdminLog(env, request, 'login', `登录成功，授权令牌有效期至 ${expiresAt}`);
  return apiJson({ token, expiresAt }, 200, origin, originAllowed);
}

async function handleAdminLogout(
  request: Request,
  env: Env,
  origin: string | null,
  originAllowed: boolean,
): Promise<Response> {
  if (request.method !== 'POST') {
    return methodNotAllowed('POST, OPTIONS', origin, originAllowed);
  }
  const session = await getAdminSession(request, env);
  if (!session) {
    return apiError('UNAUTHORIZED', 401, origin, originAllowed, { 'WWW-Authenticate': 'Bearer' });
  }
  if (env.SITE_KV) await env.SITE_KV.delete(`${ADMIN_SESSION_PREFIX}${session.token}`);
  await writeAdminLog(env, request, 'logout', '退出登录并注销授权令牌');
  return apiJson({ ok: true }, 200, origin, originAllowed);
}

async function handleAdminLogs(
  request: Request,
  url: URL,
  env: Env,
  origin: string | null,
  originAllowed: boolean,
): Promise<Response> {
  if (request.method !== 'GET') {
    return methodNotAllowed('GET, OPTIONS', origin, originAllowed);
  }
  const session = await getAdminSession(request, env);
  if (!session) {
    return apiError('UNAUTHORIZED', 401, origin, originAllowed, { 'WWW-Authenticate': 'Bearer' });
  }
  const pageResult = parseAdminLogPageParams(url.searchParams);
  if (!pageResult.ok) return apiError('INVALID_QUERY', 400, origin, originAllowed);
  const { page: requestedPage, pageSize } = pageResult.value;
  const totalRow = await env.DB.prepare('SELECT COUNT(*) AS total FROM admin_logs').first<{ total: number }>();
  const total = Number(totalRow?.total ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requestedPage, totalPages);
  const logs = await readAdminLogs(env.DB, pageSize, (page - 1) * pageSize);
  return apiJson(
    { logs, pagination: { page, pageSize, total, totalPages }, generatedAt: new Date().toISOString() },
    200,
    origin,
    originAllowed,
  );
}

async function handleAdminSite(
  request: Request,
  env: Env,
  origin: string | null,
  originAllowed: boolean,
): Promise<Response> {
  if (request.method !== 'PUT') {
    return methodNotAllowed('PUT, OPTIONS', origin, originAllowed);
  }
  const session = await getAdminSession(request, env);
  if (!session) {
    return apiError('UNAUTHORIZED', 401, origin, originAllowed, { 'WWW-Authenticate': 'Bearer' });
  }
  if (!env.SITE_KV) return apiError('SERVICE_UNAVAILABLE', 503, origin, originAllowed);
  const body = await readJsonObjectBody(request);
  if (!body.ok) {
    if (body.code === 'PAYLOAD_TOO_LARGE') {
      return apiError('PAYLOAD_TOO_LARGE', 413, origin, originAllowed);
    }
    return apiError('INVALID_JSON', 400, origin, originAllowed);
  }
  const result = validateSiteInfoInput(body.value);
  if (!result.ok) return apiError('INVALID_SITE_CONFIG', 400, origin, originAllowed);
  const previous = parseStoredSiteInfo(await env.SITE_KV.get(SITE_CONFIG_KEY));
  const changedFields = (['title', 'description', 'author', 'url'] as const).filter(
    (field) => previous[field] !== result.site[field],
  );
  const savedAt = new Date().toISOString();
  await env.SITE_KV.put(SITE_CONFIG_KEY, JSON.stringify(result.site));
  await writeAdminLog(
    env,
    request,
    'site_update',
    changedFields.length > 0 ? `修改字段：${changedFields.join('、')}` : '保存站点信息（内容无变化）',
  );
  return apiJson({ site: result.site, savedAt }, 200, origin, originAllowed);
}

async function handleAdminStats(
  request: Request,
  env: Env,
  origin: string | null,
  originAllowed: boolean,
): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'PUT') {
    return methodNotAllowed('GET, PUT, OPTIONS', origin, originAllowed);
  }
  const session = await getAdminSession(request, env);
  if (!session) {
    return apiError('UNAUTHORIZED', 401, origin, originAllowed, { 'WWW-Authenticate': 'Bearer' });
  }
  if (request.method === 'GET') {
    const [viewStats, tagStats] = await Promise.all([readAllViews(env.DB), readAllTagViews(env.DB)]);
    return apiJson(
      {
        views: viewStats.views,
        realViews: viewStats.realViews,
        tags: tagStats.views,
        realTags: tagStats.realViews,
        generatedAt: new Date().toISOString(),
      },
      200,
      origin,
      originAllowed,
    );
  }
  const body = await readJsonObjectBody(request);
  if (!body.ok) {
    if (body.code === 'PAYLOAD_TOO_LARGE') {
      return apiError('PAYLOAD_TOO_LARGE', 413, origin, originAllowed);
    }
    return apiError('INVALID_JSON', 400, origin, originAllowed);
  }
  const result = validateAdminStatsInput(body.value);
  if (!result.ok) return apiError('INVALID_STATS', 400, origin, originAllowed);
  const now = new Date().toISOString();
  const statements: D1PreparedStatement[] = [];
  for (const item of result.stats.views) {
    statements.push(
      env.DB.prepare(
        `INSERT INTO views (slug, views, real_views, updated_at) VALUES (?1, ?2, 0, ?3)
         ON CONFLICT(slug) DO UPDATE SET views = excluded.views, updated_at = excluded.updated_at`,
      ).bind(item.slug, item.views, now),
    );
  }
  for (const item of result.stats.tags) {
    statements.push(
      env.DB.prepare(
        `INSERT INTO tag_views (tag, views, real_views, updated_at) VALUES (?1, ?2, 0, ?3)
         ON CONFLICT(tag) DO UPDATE SET views = excluded.views, updated_at = excluded.updated_at`,
      ).bind(item.name, item.views, now),
    );
  }
  if (statements.length > 0) await env.DB.batch(statements);
  const detailParts: string[] = [];
  if (result.stats.views.length > 0) {
    detailParts.push(`文章热度：${result.stats.views.map((item) => `${item.slug}=${item.views}`).join('、')}`);
  }
  if (result.stats.tags.length > 0) {
    detailParts.push(`标签热度：${result.stats.tags.map((item) => `${item.name}=${item.views}`).join('、')}`);
  }
  await writeAdminLog(env, request, 'stats_update', detailParts.join('；') || '保存热度数据');
  const [viewStats, tagStats] = await Promise.all([readAllViews(env.DB), readAllTagViews(env.DB)]);
  return apiJson(
    {
      views: viewStats.views,
      realViews: viewStats.realViews,
      tags: tagStats.views,
      realTags: tagStats.realViews,
      savedAt: now,
    },
    200,
    origin,
    originAllowed,
  );
}

interface VisitorRow {
  fingerprint: string;
  visits: number;
  first_seen_at: string;
  last_seen_at: string;
  ip: string;
  country: string;
  region: string;
  city: string;
  colo: string;
  timezone: string;
  user_agent: string;
  last_path: string;
}

async function handleVisit(
  request: Request,
  env: Env,
  origin: string | null,
  originAllowed: boolean,
): Promise<Response> {
  if (request.method !== 'POST') {
    return methodNotAllowed('POST, OPTIONS', origin, originAllowed);
  }
  const body = await readJsonObjectBody(request);
  if (!body.ok) {
    if (body.code === 'PAYLOAD_TOO_LARGE') {
      return apiError('PAYLOAD_TOO_LARGE', 413, origin, originAllowed);
    }
    return apiError('INVALID_JSON', 400, origin, originAllowed);
  }
  const result = validateVisitInput(body.value);
  if (!result.ok) return apiError('INVALID_VISIT', 400, origin, originAllowed);
  const context = readAdminLogContext(request);
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO visitors
       (fingerprint, visits, first_seen_at, last_seen_at, ip, country, region, city, colo, timezone, user_agent, last_path)
     VALUES (?1, 1, ?2, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
     ON CONFLICT(fingerprint) DO UPDATE SET
       visits = visits + 1,
       last_seen_at = excluded.last_seen_at,
       ip = excluded.ip,
       country = excluded.country,
       region = excluded.region,
       city = excluded.city,
       colo = excluded.colo,
       timezone = excluded.timezone,
       user_agent = excluded.user_agent,
       last_path = excluded.last_path`,
  )
    .bind(
      result.value.fingerprint,
      now,
      context.ip,
      context.country,
      context.region,
      context.city,
      context.colo,
      context.timezone,
      context.userAgent,
      result.value.path,
    )
    .run();
  return apiJson({ ok: true }, 200, origin, originAllowed);
}

async function handleAdminVisitors(
  request: Request,
  url: URL,
  env: Env,
  origin: string | null,
  originAllowed: boolean,
): Promise<Response> {
  if (request.method !== 'GET') {
    return methodNotAllowed('GET, OPTIONS', origin, originAllowed);
  }
  const session = await getAdminSession(request, env);
  if (!session) {
    return apiError('UNAUTHORIZED', 401, origin, originAllowed, { 'WWW-Authenticate': 'Bearer' });
  }
  const pageResult = parseVisitorsPageParams(url.searchParams);
  if (!pageResult.ok) return apiError('INVALID_QUERY', 400, origin, originAllowed);
  const { page: requestedPage, pageSize } = pageResult.value;
  const totals = await env.DB.prepare(
    'SELECT COUNT(*) AS total, COALESCE(SUM(visits), 0) AS totalVisits FROM visitors',
  ).first<{ total: number; totalVisits: number }>();
  const total = Number(totals?.total ?? 0);
  const totalVisits = Number(totals?.totalVisits ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requestedPage, totalPages);
  const result = await env.DB.prepare(
    `SELECT fingerprint, visits, first_seen_at, last_seen_at, ip, country, region, city, colo, timezone, user_agent, last_path
     FROM visitors ORDER BY last_seen_at DESC, fingerprint ASC LIMIT ? OFFSET ?`,
  )
    .bind(pageSize, (page - 1) * pageSize)
    .all<VisitorRow>();
  const visitors = (result.results ?? []).map((row) => ({
    fingerprint: row.fingerprint,
    visits: Number(row.visits),
    firstSeenAt: row.first_seen_at,
    lastSeenAt: row.last_seen_at,
    ip: row.ip,
    country: row.country,
    region: row.region,
    city: row.city,
    colo: row.colo,
    timezone: row.timezone,
    userAgent: row.user_agent,
    lastPath: row.last_path,
  }));
  return apiJson(
    {
      visitors,
      pagination: { page, pageSize, total, totalPages },
      totalVisits,
      generatedAt: new Date().toISOString(),
    },
    200,
    origin,
    originAllowed,
  );
}

async function handleTags(
  request: Request,
  url: URL,
  env: Env,
  origin: string | null,
  originAllowed: boolean,
): Promise<Response> {
  if (request.method !== 'GET') {
    return methodNotAllowed('GET, OPTIONS', origin, originAllowed);
  }
  const limitResult = parseTagLimitParam(url.searchParams);
  if (!limitResult.ok) return apiError('INVALID_QUERY', 400, origin, originAllowed);
  const tags = await readHotTags(env.DB, limitResult.value);
  return apiJson({ tags, generatedAt: new Date().toISOString() }, 200, origin, originAllowed);
}

async function handleViews(
  request: Request,
  url: URL,
  env: Env,
  origin: string | null,
  originAllowed: boolean,
): Promise<Response> {
  if (request.method !== 'POST') {
    return methodNotAllowed('POST, OPTIONS', origin, originAllowed);
  }
  const hotResult = parseHotParam(url.searchParams);
  if (!hotResult.ok) return apiError('INVALID_QUERY', 400, origin, originAllowed);
  const tagsResultLimit = parseTagsParam(url.searchParams);
  if (!tagsResultLimit.ok) return apiError('INVALID_QUERY', 400, origin, originAllowed);

  const body = await readJsonObjectBody(request);
  if (!body.ok) {
    if (body.code === 'PAYLOAD_TOO_LARGE') {
      return apiError('PAYLOAD_TOO_LARGE', 413, origin, originAllowed);
    }
    return apiError('INVALID_JSON', 400, origin, originAllowed);
  }
  const slug = body.value?.slug;
  if (!isValidSlug(slug)) {
    return apiError('INVALID_SLUG', 400, origin, originAllowed);
  }
  const tagsResult = parseTagsInput(body.value?.tags);
  if (!tagsResult.ok) return apiError('INVALID_TAGS', 400, origin, originAllowed);

  const now = new Date().toISOString();
  const views = await incrementView(env.DB, slug, tagsResult.tags, now);
  const hot = await readHotViews(env.DB, hotResult.value);
  const hotTags = await readHotTags(env.DB, tagsResultLimit.value);
  return apiJson(
    { slug, views, hot, tags: hotTags, generatedAt: now },
    200,
    origin,
    originAllowed,
  );
}

async function handleLinkClicks(
  request: Request,
  env: Env,
  origin: string | null,
  originAllowed: boolean,
): Promise<Response> {
  if (request.method === 'GET') {
    const clicks = await readLinkClicks(env.DB);
    return apiJson({ ...clicks, generatedAt: new Date().toISOString() }, 200, origin, originAllowed);
  }
  if (request.method === 'POST') {
    const body = await readJsonObjectBody(request);
    if (!body.ok) {
      if (body.code === 'PAYLOAD_TOO_LARGE') {
        return apiError('PAYLOAD_TOO_LARGE', 413, origin, originAllowed);
      }
      return apiError('INVALID_JSON', 400, origin, originAllowed);
    }
    const normalized = normalizeExternalUrl(body.value?.url);
    if (!normalized.ok) {
      return apiError('INVALID_URL', 400, origin, originAllowed);
    }
    const now = new Date().toISOString();
    const clicks = await incrementLinkClick(env.DB, 'external', normalized.url, now);
    return apiJson(
      { url: normalized.url, clicks, generatedAt: now },
      200,
      origin,
      originAllowed,
    );
  }
  return methodNotAllowed('GET, POST, OPTIONS', origin, originAllowed);
}

async function handleApi(
  request: Request,
  url: URL,
  env: Env,
): Promise<Response> {
  const configuredOrigins = parseAllowedOrigins(env.ALLOWED_ORIGINS);
  const allowedOrigins =
    configuredOrigins.length > 0 ? configuredOrigins : DEFAULT_ALLOWED_ORIGINS;
  const origin = request.headers.get('Origin');
  const originAllowed = origin === null || allowedOrigins.includes(origin);

  if (!originAllowed) {
    return apiError('ORIGIN_NOT_ALLOWED', 403, null, false);
  }
  if (request.method === 'OPTIONS') {
    return preflightResponse(origin);
  }

  switch (url.pathname) {
    case '/api/v1/health':
      return handleHealth(request, env, origin, originAllowed);
    case '/api/v1/overview':
      return handleOverview(request, url, env, origin, originAllowed);
    case '/api/v1/visit':
      return handleVisit(request, env, origin, originAllowed);
    case '/api/v1/site':
      return handleSite(request, env, origin, originAllowed);
    case '/api/v1/admin/login':
      return handleAdminLogin(request, env, origin, originAllowed);
    case '/api/v1/admin/logout':
      return handleAdminLogout(request, env, origin, originAllowed);
    case '/api/v1/admin/logs':
      return handleAdminLogs(request, url, env, origin, originAllowed);
    case '/api/v1/admin/stats':
      return handleAdminStats(request, env, origin, originAllowed);
    case '/api/v1/admin/visitors':
      return handleAdminVisitors(request, url, env, origin, originAllowed);
    case '/api/v1/admin/site':
      return handleAdminSite(request, env, origin, originAllowed);
    case '/api/v1/tags':
      return handleTags(request, url, env, origin, originAllowed);
    case '/api/v1/views':
      return handleViews(request, url, env, origin, originAllowed);
    case '/api/v1/link-clicks':
      return handleLinkClicks(request, env, origin, originAllowed);
    default:
      return apiError('NOT_FOUND', 404, origin, originAllowed);
  }
}

function htmlPage(title: string, body: string): string {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)}</title>
<style>
:root { color-scheme: light dark; }
* { box-sizing: border-box; }
body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; line-height: 1.6; background: #f6f7f9; color: #1f2328; }
main { width: min(100%, 640px); padding: 28px; border-radius: 12px; background: #fff; border: 1px solid #d0d7de; box-shadow: 0 8px 24px rgb(0 0 0 / 6%); }
h1 { margin: 0 0 12px; font-size: 1.35rem; }
p { margin: 0 0 16px; }
.target { display: block; padding: 10px 12px; border-radius: 8px; background: #f0f2f5; word-break: break-all; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 0.92rem; }
.actions { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 20px; }
a { color: #0969da; }
.button { display: inline-block; padding: 8px 16px; border-radius: 8px; background: #0969da; color: #fff; text-decoration: none; }
@media (prefers-color-scheme: dark) { body { background: #0d1117; color: #e6edf3; } main { background: #161b22; border-color: #30363d; } .target { background: #21262d; } a { color: #58a6ff; } .button { background: #1f6feb; color: #fff; } }
</style>
</head>
<body>
<main>
${body}
</main>
</body>
</html>`;
}

function htmlResponse(
  html: string,
  status: number,
  extraHeaders?: Record<string, string>,
): Response {
  const headers = new Headers({
    'Content-Type': 'text/html; charset=utf-8',
    ...HTML_SECURITY_HEADERS,
  });
  if (extraHeaders) {
    for (const [name, value] of Object.entries(extraHeaders)) headers.set(name, value);
  }
  return new Response(html, { status, headers });
}

function goNotFoundResponse(): Response {
  return htmlResponse(
    htmlPage(
      '链接不存在',
      `<h1>链接不存在或已失效</h1>
<p>这个映射链接未配置或已被移除。</p>
<p><a href="${HOME_URL}">返回蜉蝣首页</a></p>`,
    ),
    404,
  );
}

function goPromptResponse(key: string, target: string): Response {
  const safeKey = encodeURIComponent(key);
  return htmlResponse(
    htmlPage(
      '即将离开本站',
      `<h1>即将离开蜉蝣</h1>
<p>你即将前往以下外部链接：</p>
<code class="target">${escapeHtml(target)}</code>
<div class="actions">
<a class="button" href="/go/${safeKey}/confirm" rel="noopener noreferrer">继续访问</a>
<a href="${HOME_URL}">返回首页</a>
</div>`,
    ),
    200,
  );
}

function goServerErrorResponse(): Response {
  return htmlResponse(
    htmlPage(
      '服务暂时不可用',
      `<h1>服务暂时不可用</h1>
<p>请稍后再试。</p>
<p><a href="${HOME_URL}">返回蜉蝣首页</a></p>`,
    ),
    500,
  );
}

async function handleGo(
  request: Request,
  url: URL,
  env: Env,
): Promise<Response> {
  if (request.method !== 'GET') {
    return new Response('Method Not Allowed', {
      status: 405,
      headers: {
        Allow: 'GET',
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  const promptMatch = /^\/go\/([^/]+)$/.exec(url.pathname);
  const confirmMatch = /^\/go\/([^/]+)\/confirm$/.exec(url.pathname);
  if (!promptMatch && !confirmMatch) return goNotFoundResponse();

  let key: string;
  try {
    key = decodeURIComponent(promptMatch?.[1] ?? confirmMatch?.[1] ?? '');
  } catch {
    return goNotFoundResponse();
  }
  if (!isValidSlug(key)) return goNotFoundResponse();
  if (!linksConfig) return goServerErrorResponse();
  const target = linksConfig[key];
  if (!target) return goNotFoundResponse();

  if (confirmMatch) {
    try {
      await incrementLinkClick(env.DB, 'mapping', key, new Date().toISOString());
    } catch {
      // 统计失败不应阻塞跳转
    }
    return new Response(null, {
      status: 302,
      headers: {
        Location: target,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
      },
    });
  }
  return goPromptResponse(key, target);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    try {
      if (url.pathname.startsWith('/api/')) {
        return await handleApi(request, url, env);
      }
      if (url.pathname.startsWith('/go/')) {
        return await handleGo(request, url, env);
      }

      const method = request.method.toUpperCase();
      if (!['GET', 'POST', 'OPTIONS'].includes(method)) {
        return new Response(
          JSON.stringify({ error: { code: 'METHOD_NOT_ALLOWED', message: ERROR_MESSAGES.METHOD_NOT_ALLOWED } }),
          {
            status: 405,
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              'Cache-Control': 'no-store',
              'X-Content-Type-Options': 'nosniff',
              Vary: 'Origin',
              Allow: 'GET, POST, OPTIONS',
            },
          },
        );
      }
      return new Response(
        JSON.stringify({ error: { code: 'NOT_FOUND', message: ERROR_MESSAGES.NOT_FOUND } }),
        {
          status: 404,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
            Vary: 'Origin',
          },
        },
      );
    } catch {
      if (url.pathname.startsWith('/go/')) return goServerErrorResponse();
      return new Response(
        JSON.stringify({ error: { code: 'INTERNAL_ERROR', message: ERROR_MESSAGES.INTERNAL_ERROR } }),
        {
          status: 500,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
            Vary: 'Origin',
          },
        },
      );
    }
  },
};
