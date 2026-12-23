export async function readViewsForSlugs(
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

export async function readHotViews(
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

export async function readHotTags(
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

export interface HeatColumns {
  views: Record<string, number>;
  realViews: Record<string, number>;
}

export async function readAllViews(db: D1Database): Promise<HeatColumns> {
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

export async function readAllTagViews(db: D1Database): Promise<HeatColumns> {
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

export async function incrementView(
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

export async function incrementLinkClick(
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

export async function readLinkClicks(db: D1Database): Promise<{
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
