import type { Env } from '../env';
import { SERVICE_NAME, SERVICE_VERSION, SITE_CONFIG_KEY } from '../constants';
import {
  isPlainObject,
  isValidSlug,
  normalizeExternalUrl,
  parseHotParam,
  parseStoredSiteInfo,
  parseSlugsParam,
  parseTagLimitParam,
  parseTagsInput,
  parseTagsParam,
  validateVisitInput,
} from '../validation';
import { apiError, apiJson, methodNotAllowed, readJsonObjectBody } from '../http';
import {
  incrementLinkClick,
  incrementView,
  readHotTags,
  readHotViews,
  readLinkClicks,
  readViewsForSlugs,
} from '../services/data';
import { readAdminLogContext } from '../services/admin-auth';

export async function handleHealth(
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

export async function handleOverview(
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

export async function handleState(
  request: Request,
  url: URL,
  env: Env,
  origin: string | null,
  originAllowed: boolean,
): Promise<Response> {
  if (request.method !== 'GET') {
    return methodNotAllowed('GET, OPTIONS', origin, originAllowed);
  }
  if (!env.SITE_KV) return apiError('SERVICE_UNAVAILABLE', 503, origin, originAllowed);
  const hasOverview =
    url.searchParams.has('slugs') ||
    url.searchParams.has('hot') ||
    url.searchParams.has('tags');
  if (!hasOverview) {
    const raw = await env.SITE_KV.get(SITE_CONFIG_KEY);
    return apiJson(
      { site: parseStoredSiteInfo(raw), generatedAt: new Date().toISOString() },
      200,
      origin,
      originAllowed,
    );
  }
  const slugsResult = parseSlugsParam(url.searchParams);
  if (!slugsResult.ok) return apiError(slugsResult.code, 400, origin, originAllowed);
  const hotResult = parseHotParam(url.searchParams);
  if (!hotResult.ok) return apiError('INVALID_QUERY', 400, origin, originAllowed);
  const tagsResult = parseTagsParam(url.searchParams);
  if (!tagsResult.ok) return apiError('INVALID_QUERY', 400, origin, originAllowed);

  const [raw, views, hot, tags] = await Promise.all([
    env.SITE_KV.get(SITE_CONFIG_KEY),
    readViewsForSlugs(env.DB, slugsResult.slugs),
    readHotViews(env.DB, hotResult.value),
    readHotTags(env.DB, tagsResult.value),
  ]);
  return apiJson(
    { site: parseStoredSiteInfo(raw), views, hot, tags, generatedAt: new Date().toISOString() },
    200,
    origin,
    originAllowed,
  );
}

export async function handleSite(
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

export async function handleVisit(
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

export async function handleTags(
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

export async function handleViews(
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
  const [views, rawSite] = await Promise.all([
    incrementView(env.DB, slug, tagsResult.tags, now),
    env.SITE_KV ? env.SITE_KV.get(SITE_CONFIG_KEY) : Promise.resolve(null),
  ]);
  const hot = await readHotViews(env.DB, hotResult.value);
  const hotTags = await readHotTags(env.DB, tagsResultLimit.value);
  return apiJson(
    {
      slug,
      views,
      hot,
      tags: hotTags,
      ...(env.SITE_KV ? { site: parseStoredSiteInfo(rawSite) } : {}),
      generatedAt: now,
    },
    200,
    origin,
    originAllowed,
  );
}

export async function handleLinkClicks(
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
