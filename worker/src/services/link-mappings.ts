export type LinkMappingStatusFilter = 'all' | 'enabled' | 'disabled';

export interface LinkMapping {
  key: string;
  url: string;
  enabled: boolean;
  clicks: number;
  createdAt: string;
  updatedAt: string;
}

export interface LinkMappingListOptions {
  search: string;
  status: LinkMappingStatusFilter;
  page: number;
  pageSize: number;
}

export interface LinkMappingListResult {
  links: LinkMapping[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface LinkMappingTarget {
  target: string;
  enabled: boolean;
}

interface LinkMappingRow {
  short_key: string;
  target_url: string;
  enabled: number;
  created_at: string;
  updated_at: string;
  clicks: number;
}

function toLinkMapping(row: LinkMappingRow): LinkMapping {
  return {
    key: row.short_key,
    url: row.target_url,
    enabled: Number(row.enabled) === 1,
    clicks: Number(row.clicks),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const SELECT_MAPPING = `
  SELECT m.short_key, m.target_url, m.enabled, m.created_at, m.updated_at, COALESCE(c.clicks, 0) AS clicks
  FROM link_mappings m
  LEFT JOIN link_clicks c ON c.type = 'mapping' AND c.link_key = m.short_key
`;

export async function readLinkMappings(
  db: D1Database,
  options: LinkMappingListOptions,
): Promise<LinkMappingListResult> {
  const where: string[] = [];
  const params: string[] = [];
  if (options.search) {
    where.push('(instr(lower(m.short_key), lower(?)) > 0 OR instr(lower(m.target_url), lower(?)) > 0)');
    params.push(options.search, options.search);
  }
  if (options.status === 'enabled') where.push('m.enabled = 1');
  if (options.status === 'disabled') where.push('m.enabled = 0');
  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const countRow = await db
    .prepare(`SELECT COUNT(*) AS total FROM link_mappings m ${whereSql}`)
    .bind(...params)
    .first<{ total: number }>();
  const total = Number(countRow?.total ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / options.pageSize));
  const page = Math.min(Math.max(1, options.page), totalPages);
  const result = await db
    .prepare(`${SELECT_MAPPING} ${whereSql} ORDER BY m.updated_at DESC, m.short_key ASC LIMIT ? OFFSET ?`)
    .bind(...params, options.pageSize, (page - 1) * options.pageSize)
    .all<LinkMappingRow>();
  return {
    links: (result.results ?? []).map(toLinkMapping),
    total,
    page,
    pageSize: options.pageSize,
    totalPages,
  };
}

export async function readLinkMapping(db: D1Database, key: string): Promise<LinkMapping | null> {
  const row = await db
    .prepare(`${SELECT_MAPPING} WHERE m.short_key = ?1`)
    .bind(key)
    .first<LinkMappingRow>();
  return row ? toLinkMapping(row) : null;
}

export async function findLinkMappingTarget(db: D1Database, key: string): Promise<LinkMappingTarget | null> {
  const row = await db
    .prepare('SELECT target_url, enabled FROM link_mappings WHERE short_key = ?1')
    .bind(key)
    .first<{ target_url: string; enabled: number }>();
  return row ? { target: row.target_url, enabled: Number(row.enabled) === 1 } : null;
}

export async function saveLinkMapping(
  db: D1Database,
  key: string,
  url: string,
  now: string,
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO link_mappings (short_key, target_url, created_at, updated_at)
       VALUES (?1, ?2, ?3, ?3)
       ON CONFLICT(short_key) DO UPDATE SET target_url = excluded.target_url, updated_at = excluded.updated_at`,
    )
    .bind(key, url, now)
    .run();
}

export async function setLinkMappingEnabled(
  db: D1Database,
  key: string,
  enabled: boolean,
  now: string,
): Promise<boolean> {
  const result = await db
    .prepare('UPDATE link_mappings SET enabled = ?1, updated_at = ?2 WHERE short_key = ?3')
    .bind(enabled ? 1 : 0, now, key)
    .run();
  return Number(result.meta?.changes ?? 0) > 0;
}

export async function deleteLinkMapping(db: D1Database, key: string): Promise<boolean> {
  const result = await db.prepare('DELETE FROM link_mappings WHERE short_key = ?1').bind(key).run();
  return Number(result.meta?.changes ?? 0) > 0;
}

