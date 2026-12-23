export interface LinkMapping {
  key: string;
  url: string;
  clicks: number;
  createdAt: string;
  updatedAt: string;
}

interface LinkMappingRow {
  short_key: string;
  target_url: string;
  created_at: string;
  updated_at: string;
  clicks: number;
}

function toLinkMapping(row: LinkMappingRow): LinkMapping {
  return {
    key: row.short_key,
    url: row.target_url,
    clicks: Number(row.clicks),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const SELECT_MAPPING = `
  SELECT m.short_key, m.target_url, m.created_at, m.updated_at, COALESCE(c.clicks, 0) AS clicks
  FROM link_mappings m
  LEFT JOIN link_clicks c ON c.type = 'mapping' AND c.link_key = m.short_key
`;

export async function readLinkMappings(db: D1Database): Promise<LinkMapping[]> {
  const result = await db
    .prepare(`${SELECT_MAPPING} ORDER BY m.updated_at DESC, m.short_key ASC`)
    .all<LinkMappingRow>();
  return (result.results ?? []).map(toLinkMapping);
}

export async function readLinkMapping(db: D1Database, key: string): Promise<LinkMapping | null> {
  const row = await db
    .prepare(`${SELECT_MAPPING} WHERE m.short_key = ?1`)
    .bind(key)
    .first<LinkMappingRow>();
  return row ? toLinkMapping(row) : null;
}

export async function findLinkMappingTarget(db: D1Database, key: string): Promise<string | null> {
  const row = await db
    .prepare('SELECT target_url FROM link_mappings WHERE short_key = ?1')
    .bind(key)
    .first<{ target_url: string }>();
  return row?.target_url ?? null;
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

export async function deleteLinkMapping(db: D1Database, key: string): Promise<boolean> {
  const result = await db.prepare('DELETE FROM link_mappings WHERE short_key = ?1').bind(key).run();
  return Number(result.meta?.changes ?? 0) > 0;
}

