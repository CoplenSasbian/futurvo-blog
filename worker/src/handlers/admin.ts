import type { Env } from '../env';
import { ADMIN_SESSION_PREFIX, ADMIN_SESSION_TTL_SECONDS, SITE_CONFIG_KEY } from '../constants';
import {
  parseAdminLogPageParams,
  parseLinkMappingInput,
  parseLinkMappingListParams,
  parseLoginInput,
  parseStoredSiteInfo,
  parseVisitorsPageParams,
  validateAdminStatsInput,
  validateSiteInfoInput,
} from '../validation';
import { apiError, apiJson, methodNotAllowed, readJsonObjectBody } from '../http';
import {
  generateSessionToken,
  getAdminSession,
  readAdminLogs,
  timingSafeEqual,
  writeAdminLog,
} from '../services/admin-auth';
import { readAllTagViews, readAllViews } from '../services/data';
import {
  deleteLinkMapping,
  readLinkMapping,
  readLinkMappings,
  saveLinkMapping,
  setLinkMappingEnabled,
} from '../services/link-mappings';

export async function handleAdminLogin(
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

export async function handleAdminLogout(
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

export async function handleAdminLogs(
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

export async function handleAdminSite(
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

export async function handleAdminStats(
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

export interface VisitorRow {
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

export async function handleAdminVisitors(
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

export async function handleAdminLinks(
  request: Request,
  url: URL,
  env: Env,
  origin: string | null,
  originAllowed: boolean,
): Promise<Response> {
  const session = await getAdminSession(request, env);
  if (!session) return apiError('UNAUTHORIZED', 401, origin, originAllowed, { 'WWW-Authenticate': 'Bearer' });
  if (request.method === 'GET') {
    const params = parseLinkMappingListParams(url.searchParams);
    if (!params.ok) return apiError('INVALID_QUERY', 400, origin, originAllowed);
    const result = await readLinkMappings(env.DB, params.value);
    return apiJson(
      {
        links: result.links,
        pagination: { page: result.page, pageSize: result.pageSize, total: result.total, totalPages: result.totalPages },
        generatedAt: new Date().toISOString(),
      },
      200,
      origin,
      originAllowed,
    );
  }
  if (request.method === 'POST') {
    const body = await readJsonObjectBody(request);
    if (!body.ok) {
      if (body.code === 'PAYLOAD_TOO_LARGE') {
        return apiError('PAYLOAD_TOO_LARGE', 413, origin, originAllowed);
      }
      return apiError('INVALID_JSON', 400, origin, originAllowed);
    }
    const input = parseLinkMappingInput(body.value);
    if (!input.ok) return apiError(input.code, 400, origin, originAllowed);
    const existing = await readLinkMapping(env.DB, input.key);
    const now = new Date().toISOString();
    await saveLinkMapping(env.DB, input.key, input.url, now);
    const link = await readLinkMapping(env.DB, input.key);
    await writeAdminLog(
      env,
      request,
      'link_save',
      `${existing ? '更新' : '新增'}短链 ${input.key} → ${input.url}`,
    );
    return apiJson({ link, created: !existing }, existing ? 200 : 201, origin, originAllowed);
  }
  return methodNotAllowed('GET, POST, OPTIONS', origin, originAllowed);
}

export async function handleAdminLinkDelete(
  request: Request,
  url: URL,
  env: Env,
  origin: string | null,
  originAllowed: boolean,
): Promise<Response> {
  const session = await getAdminSession(request, env);
  if (!session) return apiError('UNAUTHORIZED', 401, origin, originAllowed, { 'WWW-Authenticate': 'Bearer' });
  if (request.method !== 'DELETE') {
    return methodNotAllowed('DELETE, OPTIONS', origin, originAllowed);
  }
  const prefix = '/api/v1/admin/links/';
  let key: string;
  try {
    key = decodeURIComponent(url.pathname.startsWith(prefix) ? url.pathname.slice(prefix.length) : '');
  } catch {
    key = '';
  }
  if (!key || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(key) || key.length > 80) {
    return apiError('INVALID_SLUG', 400, origin, originAllowed);
  }
  const removed = await deleteLinkMapping(env.DB, key);
  if (!removed) return apiError('NOT_FOUND', 404, origin, originAllowed);
  await writeAdminLog(env, request, 'link_delete', `删除短链 ${key}`);
  return apiJson({ deleted: true, key }, 200, origin, originAllowed);
}


export async function handleAdminLinkStatus(
  request: Request,
  url: URL,
  env: Env,
  origin: string | null,
  originAllowed: boolean,
): Promise<Response> {
  const session = await getAdminSession(request, env);
  if (!session) return apiError('UNAUTHORIZED', 401, origin, originAllowed, { 'WWW-Authenticate': 'Bearer' });
  if (request.method !== 'POST') return methodNotAllowed('POST, OPTIONS', origin, originAllowed);
  const prefix = '/api/v1/admin/links/';
  const suffix = '/status';
  const path = url.pathname;
  let key = '';
  if (path.startsWith(prefix) && path.endsWith(suffix) && path.length > prefix.length + suffix.length) {
    try {
      key = decodeURIComponent(path.slice(prefix.length, -suffix.length));
    } catch {
      key = '';
    }
  }
  if (!key || key.length > 80 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(key)) {
    return apiError('INVALID_SLUG', 400, origin, originAllowed);
  }
  const body = await readJsonObjectBody(request);
  if (!body.ok) {
    if (body.code === 'PAYLOAD_TOO_LARGE') return apiError('PAYLOAD_TOO_LARGE', 413, origin, originAllowed);
    return apiError('INVALID_JSON', 400, origin, originAllowed);
  }
  const enabled = body.value?.enabled;
  if (typeof enabled !== 'boolean') return apiError('INVALID_STATUS', 400, origin, originAllowed);
  const now = new Date().toISOString();
  const updated = await setLinkMappingEnabled(env.DB, key, enabled, now);
  if (!updated) return apiError('NOT_FOUND', 404, origin, originAllowed);
  const link = await readLinkMapping(env.DB, key);
  await writeAdminLog(env, request, 'link_status', `${enabled ? '启用' : '停用'}短链 ${key}`);
  return apiJson({ link }, 200, origin, originAllowed);
}
