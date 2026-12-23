export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function isValidSlug(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length >= 1 &&
    value.length <= 80 &&
    SLUG_PATTERN.test(value)
  );
}

export function isValidKey(value: unknown): value is string {
  return isValidSlug(value);
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parseAllowedOrigins(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.filter((item): item is string => typeof item === 'string').map((item) => item.trim()).filter(Boolean);
  }
  if (typeof raw !== 'string') return [];
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

export type HotParamResult =
  | { ok: true; value: number }
  | { ok: false; code: 'INVALID_QUERY' };

export function parseHotParam(params: URLSearchParams): HotParamResult {
  const raw = params.get('hot');
  if (raw === null) return { ok: true, value: 10 };
  if (!/^\d+$/.test(raw)) return { ok: false, code: 'INVALID_QUERY' };
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > 20) {
    return { ok: false, code: 'INVALID_QUERY' };
  }
  return { ok: true, value };
}

export type SlugsParamResult =
  | { ok: true; slugs: string[] }
  | { ok: false; code: 'INVALID_SLUG' | 'INVALID_QUERY' };

export function parseSlugsParam(params: URLSearchParams): SlugsParamResult {
  const raw = params.get('slugs');
  if (raw === null || raw.trim() === '') return { ok: true, slugs: [] };
  const seen = new Set<string>();
  for (const part of raw.split(',')) {
    const item = part.trim();
    if (item === '') continue;
    if (!isValidSlug(item)) return { ok: false, code: 'INVALID_SLUG' };
    seen.add(item);
  }
  if (seen.size > 100) return { ok: false, code: 'INVALID_QUERY' };
  return { ok: true, slugs: [...seen] };
}

export type TagLimitResult =
  | { ok: true; value: number }
  | { ok: false; code: 'INVALID_QUERY' };

function parseLimitParam(params: URLSearchParams, name: string): TagLimitResult {
  const raw = params.get(name);
  if (raw === null) return { ok: true, value: 8 };
  if (!/^\d+$/.test(raw)) return { ok: false, code: 'INVALID_QUERY' };
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > 20) {
    return { ok: false, code: 'INVALID_QUERY' };
  }
  return { ok: true, value };
}

export function parseTagLimitParam(params: URLSearchParams): TagLimitResult {
  return parseLimitParam(params, 'limit');
}

export function parseTagsParam(params: URLSearchParams): TagLimitResult {
  return parseLimitParam(params, 'tags');
}

export type TagsInputResult =
  | { ok: true; tags: string[] }
  | { ok: false; code: 'INVALID_TAGS' };

export function parseTagsInput(value: unknown): TagsInputResult {
  if (value === undefined || value === null) return { ok: true, tags: [] };
  if (!Array.isArray(value) || value.length > 8) return { ok: false, code: 'INVALID_TAGS' };
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== 'string') return { ok: false, code: 'INVALID_TAGS' };
    const tag = item.trim();
    if (tag.length < 1 || tag.length > 30) return { ok: false, code: 'INVALID_TAGS' };
    seen.add(tag);
  }
  return { ok: true, tags: [...seen] };
}

export function parseLoginInput(value: unknown): { ok: true; password: string } | { ok: false } {
  if (!isPlainObject(value)) return { ok: false };
  if (typeof value.password !== 'string') return { ok: false };
  const password = value.password.trim();
  if (password.length < 1 || password.length > 512) return { ok: false };
  return { ok: true, password };
}

export interface AdminLogPageParams {
  page: number;
  pageSize: number;
}

export type AdminLogPageResult =
  | { ok: true; value: AdminLogPageParams }
  | { ok: false; code: 'INVALID_QUERY' };

export function parseAdminLogPageParams(params: URLSearchParams): AdminLogPageResult {
  const rawPage = params.get('page');
  const rawPageSize = params.get('pageSize');
  let page = 1;
  let pageSize = 20;
  if (rawPage !== null) {
    if (!/^\d+$/.test(rawPage)) return { ok: false, code: 'INVALID_QUERY' };
    page = Number(rawPage);
    if (!Number.isInteger(page) || page < 1 || page > 1_000_000) {
      return { ok: false, code: 'INVALID_QUERY' };
    }
  }
  if (rawPageSize !== null) {
    if (!/^\d+$/.test(rawPageSize)) return { ok: false, code: 'INVALID_QUERY' };
    pageSize = Number(rawPageSize);
    if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
      return { ok: false, code: 'INVALID_QUERY' };
    }
  }
  return { ok: true, value: { page, pageSize } };
}

export type NormalizedUrlResult =
  | { ok: true; url: string }
  | { ok: false };

function hasControlChars(value: string): boolean {
  return /[\u0000-\u001f\u007f]/.test(value);
}

export function normalizeExternalUrl(value: unknown): NormalizedUrlResult {
  if (typeof value !== 'string' || value.length === 0) return { ok: false };
  if (hasControlChars(value)) return { ok: false };
  let parsed: URL;
  try {
    parsed = new URL(value.trim());
  } catch {
    return { ok: false };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return { ok: false };
  if (!parsed.hostname) return { ok: false };
  parsed.hash = '';
  return { ok: true, url: parsed.href };
}

export type LinkConfigResult =
  | { ok: true; config: Record<string, string> }
  | { ok: false; error: string };

export function validateLinkConfig(input: unknown): LinkConfigResult {
  if (!isPlainObject(input)) {
    return { ok: false, error: 'link config must be an object' };
  }
  const config: Record<string, string> = {};
  for (const [key, target] of Object.entries(input)) {
    if (!isValidKey(key)) {
      return { ok: false, error: `invalid link key: ${key}` };
    }
    if (typeof target !== 'string' || target.length === 0 || hasControlChars(target)) {
      return { ok: false, error: `invalid target for key: ${key}` };
    }
    let parsed: URL;
    try {
      parsed = new URL(target);
    } catch {
      return { ok: false, error: `invalid target for key: ${key}` };
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { ok: false, error: `invalid target protocol for key: ${key}` };
    }
    if (!parsed.hostname) {
      return { ok: false, error: `invalid target host for key: ${key}` };
    }
    config[key] = parsed.href;
  }
  return { ok: true, config };
}

export type LinkMappingInputResult =
  | { ok: true; key: string; url: string }
  | { ok: false; code: 'INVALID_SLUG' | 'INVALID_URL' };

export function parseLinkMappingInput(value: unknown): LinkMappingInputResult {
  if (!isPlainObject(value)) return { ok: false, code: 'INVALID_SLUG' };
  const key = typeof value.key === 'string' ? value.key.trim() : '';
  if (!isValidSlug(key)) return { ok: false, code: 'INVALID_SLUG' };
  const checked = validateLinkConfig({ [key]: value.url });
  if (!checked.ok) return { ok: false, code: 'INVALID_URL' };
  return { ok: true, key, url: checked.config[key]! };
}

export interface LinkMappingListParams {
  search: string;
  status: 'all' | 'enabled' | 'disabled';
  page: number;
  pageSize: number;
}

export type LinkMappingListResult =
  | { ok: true; value: LinkMappingListParams }
  | { ok: false; code: 'INVALID_QUERY' };

export function parseLinkMappingListParams(params: URLSearchParams): LinkMappingListResult {
  const search = (params.get('q') ?? '').trim();
  if (search.length > 120) return { ok: false, code: 'INVALID_QUERY' };
  const rawStatus = params.get('status') ?? 'all';
  if (rawStatus !== 'all' && rawStatus !== 'enabled' && rawStatus !== 'disabled') {
    return { ok: false, code: 'INVALID_QUERY' };
  }
  let page = 1;
  const rawPage = params.get('page');
  if (rawPage !== null) {
    if (!/^\d+$/.test(rawPage)) return { ok: false, code: 'INVALID_QUERY' };
    page = Number(rawPage);
    if (!Number.isInteger(page) || page < 1 || page > 1_000_000) return { ok: false, code: 'INVALID_QUERY' };
  }
  let pageSize = 20;
  const rawPageSize = params.get('pageSize');
  if (rawPageSize !== null) {
    if (!/^\d+$/.test(rawPageSize)) return { ok: false, code: 'INVALID_QUERY' };
    pageSize = Number(rawPageSize);
    if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) return { ok: false, code: 'INVALID_QUERY' };
  }
  return { ok: true, value: { search, status: rawStatus, page, pageSize } };
}

export interface AdminStatsInput {
  views: Array<{ slug: string; views: number }>;
  tags: Array<{ name: string; views: number }>;
}

const ADMIN_STATS_MAX_ENTRIES = 500;
const ADMIN_STATS_MAX_VIEWS = 1_000_000_000;

export function validateAdminStatsInput(
  value: unknown,
): { ok: true; stats: AdminStatsInput } | { ok: false } {
  if (!isPlainObject(value)) return { ok: false };
  const viewsRaw = value.views === undefined ? {} : value.views;
  const tagsRaw = value.tags === undefined ? {} : value.tags;
  if (!isPlainObject(viewsRaw) || !isPlainObject(tagsRaw)) return { ok: false };
  const viewEntries = Object.entries(viewsRaw);
  const tagEntries = Object.entries(tagsRaw);
  if (viewEntries.length > ADMIN_STATS_MAX_ENTRIES || tagEntries.length > ADMIN_STATS_MAX_ENTRIES) {
    return { ok: false };
  }
  const views: Array<{ slug: string; views: number }> = [];
  for (const [slug, count] of viewEntries) {
    if (!isValidSlug(slug)) return { ok: false };
    if (
      typeof count !== 'number' ||
      !Number.isInteger(count) ||
      count < 0 ||
      count > ADMIN_STATS_MAX_VIEWS
    ) {
      return { ok: false };
    }
    views.push({ slug, views: count });
  }
  const tagMap = new Map<string, number>();
  for (const [rawName, count] of tagEntries) {
    const name = rawName.trim();
    if (name.length < 1 || name.length > 30 || hasControlChars(rawName)) return { ok: false };
    if (
      typeof count !== 'number' ||
      !Number.isInteger(count) ||
      count < 0 ||
      count > ADMIN_STATS_MAX_VIEWS
    ) {
      return { ok: false };
    }
    tagMap.set(name, count);
  }
  return {
    ok: true,
    stats: {
      views,
      tags: [...tagMap.entries()].map(([name, count]) => ({ name, views: count })),
    },
  };
}

export function parseVisitorsPageParams(params: URLSearchParams): AdminLogPageResult {
  return parseAdminLogPageParams(params);
}

export interface VisitInput {
  fingerprint: string;
  path: string;
}

export function validateVisitInput(value: unknown): { ok: true; value: VisitInput } | { ok: false } {
  if (!isPlainObject(value)) return { ok: false };
  const fingerprint = typeof value.fingerprint === 'string' ? value.fingerprint.trim().toLowerCase() : '';
  if (!/^[a-f0-9]{16,64}$/.test(fingerprint)) return { ok: false };
  const rawPath = value.path === undefined ? '' : value.path;
  if (typeof rawPath !== 'string' || rawPath.length > 200 || hasControlChars(rawPath)) return { ok: false };
  return { ok: true, value: { fingerprint, path: rawPath.trim() } };
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface SiteInfo {
  title: string;
  description: string;
  author: string;
  url: string;
}

export const EMPTY_SITE_INFO: SiteInfo = { title: '', description: '', author: '', url: '' };

export function normalizeSiteUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const raw = value.trim();
  if (raw.length === 0 || raw.length > 2048) return null;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password || parsed.search || parsed.hash) return null;
  let href = parsed.href;
  if (href.endsWith('/')) href = href.slice(0, -1);
  return href;
}

export function parseStoredSiteInfo(raw: string | null): SiteInfo {
  if (!raw) return { ...EMPTY_SITE_INFO };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ...EMPTY_SITE_INFO };
  }
  if (!isPlainObject(parsed)) return { ...EMPTY_SITE_INFO };
  return {
    title: typeof parsed.title === 'string' ? parsed.title : '',
    description: typeof parsed.description === 'string' ? parsed.description : '',
    author: typeof parsed.author === 'string' ? parsed.author : '',
    url: typeof parsed.url === 'string' ? parsed.url : '',
  };
}

export type SiteInfoInputResult =
  | { ok: true; site: SiteInfo }
  | { ok: false };

export function validateSiteInfoInput(value: unknown): SiteInfoInputResult {
  if (!isPlainObject(value)) return { ok: false };
  const title = typeof value.title === 'string' ? value.title.trim() : '';
  const description = typeof value.description === 'string' ? value.description.trim() : '';
  const author = typeof value.author === 'string' ? value.author.trim() : '';
  const url = normalizeSiteUrl(value.url);
  if (title.length < 1 || title.length > 120) return { ok: false };
  if (description.length > 300) return { ok: false };
  if (author.length > 60) return { ok: false };
  if (!url) return { ok: false };
  return { ok: true, site: { title, description, author, url } };
}
