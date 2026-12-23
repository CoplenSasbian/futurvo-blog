import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { escapeHtml, validateLinkConfig } from '../src/validation';

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const workerDir = path.resolve(rootDir, '..');
const allowedOrigin = 'https://blog.example.com';

let mf: Miniflare;
let db: D1Database;
let kv: KVNamespace;

async function applyMigrations(): Promise<void> {
  const migrationsDir = path.join(workerDir, 'migrations');
  const files = ['0001_views.sql', '0002_link_clicks.sql', '0003_tag_views.sql', '0004_admin_logs.sql', '0005_real_views.sql', '0006_visitors.sql', '0007_link_mappings.sql', '0008_link_mapping_status.sql'];
  for (const file of files) {
    const sql = await readFile(path.join(migrationsDir, file), 'utf8');
    await db.prepare(sql.trim()).run();
  }
}

async function createMiniflare(): Promise<{ mf: Miniflare; db: D1Database }> {
  const result = await build({
    entryPoints: [path.join(workerDir, 'src/index.ts')],
    bundle: true,
    format: 'esm',
    write: false,
    platform: 'neutral',
    target: 'es2022',
  });
  const script = result.outputFiles[0]!.text;
  const options = convertV4MiniflareOptions({
    modules: true,
    script,
    compatibilityDate: '2026-12-01',
    d1Databases: ['DB'],
    kvNamespaces: ['SITE_KV'],
    bindings: {
      ALLOWED_ORIGINS: `https://blog.example.com,http://localhost:4321,http://127.0.0.1:4321`,
      ADMIN_TOKEN: 'test-admin-token',
    },
  });
  const instance = new Miniflare(options);
  const database = await instance.getD1Database('DB');
  return { mf: instance, db: database };
}

async function request(
  pathname: string,
  init: RequestInit & { origin?: string } = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  if (init.origin) headers.set('Origin', init.origin);
  return mf.dispatchFetch(`http://localhost${pathname}`, {
    redirect: 'manual',
    ...init,
    headers,
  });
}

async function jsonBody(res: Response): Promise<Record<string, any>> {
  return (await res.json()) as Record<string, any>;
}

beforeAll(async () => {
  const created = await createMiniflare();
  mf = created.mf;
  db = created.db;
  kv = await mf.getKVNamespace('SITE_KV');
  await applyMigrations();
});

afterAll(async () => {
  await mf.dispose();
});

beforeEach(async () => {
  await db.prepare('DELETE FROM views').run();
  await db.prepare('DELETE FROM link_clicks').run();
  await db.prepare('DELETE FROM tag_views').run();
  await db.prepare('DELETE FROM admin_logs').run();
  await db.prepare('DELETE FROM visitors').run();
  await db.prepare('DELETE FROM link_mappings').run();
  await kv.delete('site:config');
  const sessions = await kv.list({ prefix: 'admin:session:' });
  for (const key of sessions.keys) await kv.delete(key.name);
});

describe('health', () => {
  it('returns fixed fields and headers', async () => {
    const res = await request('/api/v1/health');
    expect(res.status).toBe(200);
    expect(await jsonBody(res)).toEqual({
      ok: true,
      service: 'futurvo-blog-views',
      version: '1',
    });
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(res.headers.get('Vary')).toContain('Origin');
    expect(res.headers.get('Content-Type')).toBe('application/json; charset=utf-8');
  });

  it('rejects non-GET', async () => {
    const res = await request('/api/v1/health', { method: 'POST' });
    expect(res.status).toBe(405);
    expect(res.headers.get('Allow')).toContain('GET');
    expect((await jsonBody(res)).error.code).toBe('METHOD_NOT_ALLOWED');
  });
});

describe('GET /api/v1/overview', () => {
  it('returns 0 for unknown slugs and {} for empty slugs', async () => {
    const res = await request('/api/v1/overview?slugs=hello-world,missing-post');
    expect(res.status).toBe(200);
    const body = await jsonBody(res);
    expect(body.views).toEqual({ 'hello-world': 0, 'missing-post': 0 });
    expect(body.hot).toEqual([]);

    const empty = await request('/api/v1/overview');
    expect((await jsonBody(empty)).views).toEqual({});
    const emptyString = await request('/api/v1/overview?slugs=');
    expect((await jsonBody(emptyString)).views).toEqual({});
  });

  it('rejects invalid slugs, duplicate dedupe, and over 100 unique slugs', async () => {
    const invalid = await request('/api/v1/overview?slugs=hello_world');
    expect(invalid.status).toBe(400);
    expect((await jsonBody(invalid)).error.code).toBe('INVALID_SLUG');

    const many = Array.from({ length: 101 }, (_, i) => `post-${i}`).join(',');
    const tooMany = await request(`/api/v1/overview?slugs=${many}`);
    expect(tooMany.status).toBe(400);
    expect((await jsonBody(tooMany)).error.code).toBe('INVALID_QUERY');

    const duplicated = Array.from({ length: 101 }, (_, i) => `post-${i % 2}`).join(',');
    const deduped = await request(`/api/v1/overview?slugs=${duplicated}`);
    expect(deduped.status).toBe(200);
  });

  it('validates hot parameter', async () => {
    for (const hot of ['0', '21', 'abc', '', '1.5', '-1']) {
      const res = await request(`/api/v1/overview?hot=${encodeURIComponent(hot)}`);
      expect(res.status).toBe(400);
      expect((await jsonBody(res)).error.code).toBe('INVALID_QUERY');
    }
  });
});

describe('POST /api/v1/views', () => {
  const postView = (slug: string, query = '') =>
    request(`/api/v1/views${query}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ slug, extra: true }),
    });

  it('increments atomically and returns matching overview data', async () => {
    const first = await postView('hello-world');
    expect(first.status).toBe(200);
    const firstBody = await jsonBody(first);
    expect(firstBody.slug).toBe('hello-world');
    expect(firstBody.views).toBe(1);
    expect(firstBody.hot).toEqual([{ slug: 'hello-world', views: 1 }]);

    const second = await jsonBody(await postView('hello-world'));
    expect(second.views).toBe(2);

    const overview = await jsonBody(
      await request('/api/v1/overview?slugs=hello-world&hot=10'),
    );
    expect(overview.views['hello-world']).toBe(2);
    expect(overview.hot).toEqual([{ slug: 'hello-world', views: 2 }]);
  });

  it('orders hot by views desc then slug asc and respects limit', async () => {
    for (const [slug, count] of [
      ['charlie', 2],
      ['alpha', 2],
      ['bravo', 3],
      ['delta', 1],
    ] as const) {
      for (let i = 0; i < count; i += 1) await postView(slug);
    }
    const res = await request('/api/v1/overview?hot=3');
    const body = await jsonBody(res);
    expect(body.hot).toEqual([
      { slug: 'bravo', views: 3 },
      { slug: 'alpha', views: 2 },
      { slug: 'charlie', views: 2 },
    ]);

    const post = await jsonBody(await postView('delta', '?hot=2'));
    expect(post.hot).toEqual([
      { slug: 'bravo', views: 3 },
      { slug: 'alpha', views: 2 },
    ]);
  });

  it('does not lose increments under concurrency', async () => {
    const results = await Promise.all(
      Array.from({ length: 12 }, () => postView('concurrent-post')),
    );
    expect(results.every((res) => res.status === 200)).toBe(true);
    const views = results.map((res) => res);
    const bodies = await Promise.all(views.map((res) => jsonBody(res)));
    const max = Math.max(...bodies.map((b) => b.views));
    const overview = await jsonBody(
      await request('/api/v1/overview?slugs=concurrent-post'),
    );
    expect(max).toBe(12);
    expect(overview.views['concurrent-post']).toBe(12);
  });

  it('validates content type, body shape, slug, and size', async () => {
    const wrongType = await request('/api/v1/views', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ slug: 'hello-world' }),
    });
    expect(wrongType.status).toBe(400);
    expect((await jsonBody(wrongType)).error.code).toBe('INVALID_JSON');

    for (const body of ['', '{bad', 'null', '[]', '"str"', '1']) {
      const res = await request('/api/v1/views', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
      });
      expect(res.status).toBe(400);
      expect((await jsonBody(res)).error.code).toBe('INVALID_JSON');
    }

    for (const payload of [{}, { slug: 1 }, { slug: 'Bad_Slug' }, { slug: 'a'.repeat(81) }]) {
      const res = await request('/api/v1/views', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      expect(res.status).toBe(400);
      expect((await jsonBody(res)).error.code).toBe('INVALID_SLUG');
    }

    const huge = await request('/api/v1/views', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slug: 'hello-world', padding: 'x'.repeat(2500) }),
    });
    expect(huge.status).toBe(413);
    expect((await jsonBody(huge)).error.code).toBe('PAYLOAD_TOO_LARGE');

    const badHot = await request('/api/v1/views?hot=99', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slug: 'hello-world' }),
    });
    expect(badHot.status).toBe(400);
    expect((await jsonBody(badHot)).error.code).toBe('INVALID_QUERY');
  });
});

describe('tag views /api/v1/tags', () => {
  const postWithTags = (slug: string, tags?: unknown) =>
    request('/api/v1/views', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(tags === undefined ? { slug } : { slug, tags }),
    });

  it('aggregates tag views from post views, sorts, and respects limit', async () => {
    await postWithTags('post-a', ['TypeScript', 'D1']);
    await postWithTags('post-a', ['TypeScript', 'D1']);
    await postWithTags('post-b', ['D1', 'Astro']);

    const res = await request('/api/v1/tags');
    expect(res.status).toBe(200);
    const body = await jsonBody(res);
    expect(body.tags).toEqual([
      { name: 'D1', views: 3 },
      { name: 'TypeScript', views: 2 },
      { name: 'Astro', views: 1 },
    ]);

    const limited = await jsonBody(await request('/api/v1/tags?limit=1'));
    expect(limited.tags).toEqual([{ name: 'D1', views: 3 }]);

    const empty = await jsonBody(await request('/api/v1/tags'));
    expect(Array.isArray(empty.tags)).toBe(true);
  });

  it('trims and dedupes tags per view; older clients without tags still work', async () => {
    const noTags = await postWithTags('legacy');
    expect(noTags.status).toBe(200);
    expect((await jsonBody(await request('/api/v1/tags'))).tags).toEqual([]);

    await postWithTags('post-a', [' TypeScript ', 'TypeScript', '  D1 ']);
    const body = await jsonBody(await request('/api/v1/tags'));
    expect(body.tags).toEqual([
      { name: 'D1', views: 1 },
      { name: 'TypeScript', views: 1 },
    ]);
  });

  it('rejects invalid tags payload and invalid limit', async () => {
    for (const bad of ['not-array', [1], [''], ['x'.repeat(31)], Array(9).fill('tag')]) {
      const res = await postWithTags('post-a', bad);
      expect(res.status).toBe(400);
      expect((await jsonBody(res)).error.code).toBe('INVALID_TAGS');
    }
    expect((await jsonBody(await request('/api/v1/tags'))).tags).toEqual([]);

    for (const limit of ['0', '21', 'abc', '', '1.5', '-1']) {
      const res = await request(`/api/v1/tags?limit=${encodeURIComponent(limit)}`);
      expect(res.status).toBe(400);
      expect((await jsonBody(res)).error.code).toBe('INVALID_QUERY');
    }

    const wrongMethod = await request('/api/v1/tags', { method: 'POST' });
    expect(wrongMethod.status).toBe(405);
    expect(wrongMethod.headers.get('Allow')).toBe('GET, OPTIONS');
  });

  it('keeps tag counts consistent under concurrency', async () => {
    const results = await Promise.all(
      Array.from({ length: 12 }, () => postWithTags('concurrent-tag', ['并发', 'D1'])),
    );
    expect(results.every((res) => res.status === 200)).toBe(true);
    const body = await jsonBody(await request('/api/v1/tags?limit=10'));
    expect(body.tags).toEqual([
      { name: 'D1', views: 12 },
      { name: '并发', views: 12 },
    ]);
  });

  it('returns tags in views and overview responses with the tags limit param', async () => {
    const posted = await jsonBody(await postWithTags('post-a', ['TypeScript', 'D1']));
    expect(posted.tags).toEqual([
      { name: 'D1', views: 1 },
      { name: 'TypeScript', views: 1 },
    ]);

    const overview = await jsonBody(await request('/api/v1/overview?slugs=post-a&hot=5&tags=1'));
    expect(overview.tags).toEqual([{ name: 'D1', views: 1 }]);

    const badOverview = await request('/api/v1/overview?tags=0');
    expect(badOverview.status).toBe(400);
    expect((await jsonBody(badOverview)).error.code).toBe('INVALID_QUERY');

    const badViews = await request('/api/v1/views?tags=21', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slug: 'post-a' }),
    });
    expect(badViews.status).toBe(400);
    expect((await jsonBody(badViews)).error.code).toBe('INVALID_QUERY');
  });
});

describe('site config (KV) and admin console APIs', () => {
  const validSite = {
    title: 'My Blog',
    description: 'A test blog',
    author: 'Author',
    url: 'https://blog.example.com/',
  };
  const login = (password = 'test-admin-token', headers: Record<string, string> = {}) =>
    request('/api/v1/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({ password }),
    });
  const putSite = (site: unknown, token: string) =>
    request('/api/v1/admin/site', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(site),
    });
  const getLogs = (token: string, query = '') =>
    request(`/api/v1/admin/logs${query}`, { headers: { Authorization: `Bearer ${token}` } });

  it('returns empty defaults before config is saved', async () => {
    const res = await request('/api/v1/site');
    expect(res.status).toBe(200);
    expect((await jsonBody(res)).site).toEqual({ title: '', description: '', author: '', url: '' });

    const wrongMethod = await request('/api/v1/site', { method: 'POST' });
    expect(wrongMethod.status).toBe(405);
    expect(wrongMethod.headers.get('Allow')).toBe('GET, OPTIONS');
  });

  it('logs in to obtain a session token and records login logs with IP and geo fields', async () => {
    const failed = await login('wrong-password');
    expect(failed.status).toBe(401);
    expect((await jsonBody(failed)).error.code).toBe('UNAUTHORIZED');

    const res = await login('test-admin-token', {
      'CF-Connecting-IP': '203.0.113.9',
      'User-Agent': 'TestAgent/1.0',
    });
    expect(res.status).toBe(200);
    const body = await jsonBody(res);
    expect(body.token).toMatch(/^[a-f0-9]{64}$/);
    expect(typeof body.expiresAt).toBe('string');
    expect(await kv.get(`admin:session:${body.token}`)).toContain(body.expiresAt);

    const logsRes = await getLogs(body.token);
    expect(logsRes.status).toBe(200);
    const logsBody = await jsonBody(logsRes);
    expect(logsBody.logs.length).toBeGreaterThanOrEqual(2);
    const latest = logsBody.logs[0];
    expect(latest.action).toBe('login');
    expect(latest.ip).toBe('203.0.113.9');
    expect(latest.userAgent).toBe('TestAgent/1.0');
    expect(typeof latest.country).toBe('string');
    expect(typeof latest.region).toBe('string');
    expect(typeof latest.city).toBe('string');
    expect(typeof latest.colo).toBe('string');
    expect(typeof latest.timezone).toBe('string');
    expect(latest.detail).toContain('授权令牌有效期至');
    expect(JSON.stringify(logsBody)).not.toContain(body.token);
    expect(logsBody.logs.some((entry: { action: string }) => entry.action === 'login_failed')).toBe(true);
  });

  it('protects admin operations with a valid session and rejects invalid payloads', async () => {
    const noAuth = await request('/api/v1/admin/site', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(validSite),
    });
    expect(noAuth.status).toBe(401);
    expect((await jsonBody(noAuth)).error.code).toBe('UNAUTHORIZED');

    const rawToken = await putSite(validSite, 'test-admin-token');
    expect(rawToken.status).toBe(401);
    expect((await request('/api/v1/admin/logs')).status).toBe(401);

    const token = (await jsonBody(await login())).token;
    for (const bad of [
      {},
      { title: '', description: '', author: '', url: 'https://blog.example.com' },
      { title: 'T', url: 'javascript:alert(1)' },
      { title: 'T', description: 'x'.repeat(301), url: 'https://blog.example.com' },
      { title: 'T', author: 'a'.repeat(61), url: 'https://blog.example.com' },
      { title: 'T', url: 'https://blog.example.com/path?x=1' },
    ]) {
      const res = await putSite(bad, token);
      expect(res.status).toBe(400);
      expect((await jsonBody(res)).error.code).toBe('INVALID_SITE_CONFIG');
    }

    const wrongMethod = await request('/api/v1/admin/site', {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(wrongMethod.status).toBe(405);
    expect(wrongMethod.headers.get('Allow')).toBe('PUT, OPTIONS');
    expect((await jsonBody(await request('/api/v1/site'))).site.title).toBe('');

    for (const query of ['?page=0', '?page=abc', '?pageSize=0', '?pageSize=101', '?pageSize=abc']) {
      const bad = await getLogs(token, query);
      expect(bad.status).toBe(400);
      expect((await jsonBody(bad)).error.code).toBe('INVALID_QUERY');
    }
  });

  it('saves normalized site info to KV and appends site_update audit logs', async () => {
    const token = (await jsonBody(await login())).token;
    const saved = await putSite(validSite, token);
    expect(saved.status).toBe(200);
    const savedBody = await jsonBody(saved);
    expect(savedBody.site).toEqual({
      title: 'My Blog',
      description: 'A test blog',
      author: 'Author',
      url: 'https://blog.example.com',
    });
    expect(typeof savedBody.savedAt).toBe('string');
    expect(JSON.parse((await kv.get('site:config')) ?? 'null')).toEqual(savedBody.site);
    expect((await jsonBody(await request('/api/v1/site'))).site).toEqual(savedBody.site);

    const updated = await jsonBody(
      await putSite({ title: '  New  ', description: ' ', author: '', url: 'https://example.org/sub/' }, token),
    );
    expect(updated.site).toEqual({
      title: 'New',
      description: '',
      author: '',
      url: 'https://example.org/sub',
    });
    expect((await jsonBody(await request('/api/v1/site'))).site.title).toBe('New');

    const logs = await jsonBody(await getLogs(token, '?limit=10'));
    const updates = logs.logs.filter((entry: { action: string }) => entry.action === 'site_update');
    expect(updates.length).toBe(2);
    expect(updates[0].detail).toBe('修改字段：title、description、author、url');
    expect(typeof updates[0].ip).toBe('string');
    expect(updates[0].action).toBe('site_update');
  });

  it('logs out, invalidates the session token and logs logout', async () => {
    const token = (await jsonBody(await login())).token;
    const logout = await request('/api/v1/admin/logout', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(logout.status).toBe(200);
    expect((await jsonBody(logout)).ok).toBe(true);
    expect(await kv.get(`admin:session:${token}`)).toBeNull();
    expect((await getLogs(token)).status).toBe(401);

    const again = await request('/api/v1/admin/logout', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(again.status).toBe(401);

    const token2 = (await jsonBody(await login())).token;
    const logs = await jsonBody(await getLogs(token2));
    expect(logs.logs.some((entry: { action: string }) => entry.action === 'logout')).toBe(true);
  });

  it('rejects and removes expired sessions', async () => {
    const fake = 'a'.repeat(64);
    await kv.put(
      `admin:session:${fake}`,
      JSON.stringify({
        createdAt: new Date(Date.now() - 2000).toISOString(),
        expiresAt: new Date(Date.now() - 1000).toISOString(),
      }),
    );
    const res = await putSite(validSite, fake);
    expect(res.status).toBe(401);
    expect((await jsonBody(res)).error.code).toBe('UNAUTHORIZED');
    expect(await kv.get(`admin:session:${fake}`)).toBeNull();
  });
  it('lets admin read and set article and tag heat for fake data and logs stats_update', async () => {
    const token = (await jsonBody(await login())).token;
    const authHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
    const getStats = () => request('/api/v1/admin/stats', { headers: { Authorization: `Bearer ${token}` } });
    const putStats = (body: unknown) =>
      request('/api/v1/admin/stats', { method: 'PUT', headers: authHeaders, body: JSON.stringify(body) });

    expect((await request('/api/v1/admin/stats')).status).toBe(401);
    const initial = await jsonBody(await getStats());
    expect(initial.views).toEqual({});
    expect(initial.tags).toEqual({});

    for (const nonObject of ['nope', []]) {
      const res = await putStats(nonObject);
      expect(res.status).toBe(400);
      expect((await jsonBody(res)).error.code).toBe('INVALID_JSON');
    }
    for (const bad of [
      { views: { Bad_Slug: 5 } },
      { views: { good: -1 } },
      { views: { good: 1.5 } },
      { views: { good: '5' } },
      { tags: { '': 1 } },
      { tags: { ['x'.repeat(31)]: 1 } },
      { tags: { ok: -2 } },
    ]) {
      const res = await putStats(bad);
      expect(res.status).toBe(400);
      expect((await jsonBody(res)).error.code).toBe('INVALID_STATS');
    }

    const saved = await jsonBody(
      await putStats({ views: { welcome: 1200, 'deploy-guide': 800 }, tags: { 公告: 300, 教程: 150 } }),
    );
    expect(saved.views).toEqual({ welcome: 1200, 'deploy-guide': 800 });
    expect(saved.tags).toEqual({ 公告: 300, 教程: 150 });
    expect((await jsonBody(await getStats())).views).toEqual(saved.views);

    const overview = await jsonBody(await request('/api/v1/overview?slugs=welcome,deploy-guide&hot=5&tags=5'));
    expect(overview.views).toEqual({ welcome: 1200, 'deploy-guide': 800 });
    expect(overview.hot).toEqual([
      { slug: 'welcome', views: 1200 },
      { slug: 'deploy-guide', views: 800 },
    ]);
    expect(overview.tags).toEqual([
      { name: '公告', views: 300 },
      { name: '教程', views: 150 },
    ]);

    const zeroed = await jsonBody(await putStats({ views: { welcome: 0 }, tags: { 教程: 0 } }));
    expect(zeroed.views).toEqual({ 'deploy-guide': 800 });
    expect(zeroed.tags).toEqual({ 公告: 300 });

    const logs = await jsonBody(await getLogs(token));
    const statLogs = logs.logs.filter((entry: { action: string }) => entry.action === 'stats_update');
    expect(statLogs.length).toBe(2);
    expect(statLogs[0].detail).toContain('文章热度：welcome=0');
    expect(statLogs[1].detail).toContain('文章热度：welcome=1200');
    expect(statLogs[1].detail).toContain('标签热度');
  });

  it('keeps real views separate from editable display views and increments both on each view', async () => {
    const token = (await jsonBody(await login())).token;
    const authHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
    const getStats = () => request('/api/v1/admin/stats', { headers: { Authorization: `Bearer ${token}` } });
    const putStats = (body: unknown) =>
      request('/api/v1/admin/stats', { method: 'PUT', headers: authHeaders, body: JSON.stringify(body) });
    const postView = (slug: string, tags?: string[]) =>
      request('/api/v1/views?hot=5&tags=5', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(tags ? { slug, tags } : { slug }),
      });

    for (let i = 0; i < 3; i += 1) await postView('welcome', ['公告']);
    let stats = await jsonBody(await getStats());
    expect(stats.views.welcome).toBe(3);
    expect(stats.realViews.welcome).toBe(3);
    expect(stats.tags['公告']).toBe(3);
    expect(stats.realTags['公告']).toBe(3);

    const saved = await jsonBody(await putStats({ views: { welcome: 1000 }, tags: { 公告: 500 } }));
    expect(saved.views.welcome).toBe(1000);
    expect(saved.realViews.welcome).toBe(3);
    expect(saved.tags['公告']).toBe(500);
    expect(saved.realTags['公告']).toBe(3);

    const overview = await jsonBody(await request('/api/v1/overview?slugs=welcome&hot=5&tags=5'));
    expect(overview.views.welcome).toBe(1000);
    expect(overview.hot).toEqual([{ slug: 'welcome', views: 1000 }]);
    expect(overview.tags).toEqual([{ name: '公告', views: 500 }]);

    await postView('welcome', ['公告']);
    stats = await jsonBody(await getStats());
    expect(stats.views.welcome).toBe(1001);
    expect(stats.realViews.welcome).toBe(4);
    expect(stats.tags['公告']).toBe(501);
    expect(stats.realTags['公告']).toBe(4);

    const fresh = await jsonBody(await putStats({ views: { 'fresh-post': 50 }, tags: {} }));
    expect(fresh.views['fresh-post']).toBe(50);
    expect(fresh.realViews['fresh-post']).toBeUndefined();
    await postView('fresh-post');
    stats = await jsonBody(await getStats());
    expect(stats.views['fresh-post']).toBe(51);
    expect(stats.realViews['fresh-post']).toBe(1);
  });

  it('paginates admin logs with page/pageSize, total and totalPages', async () => {
    const token = (await jsonBody(await login())).token; // login log
    for (let i = 0; i < 24; i += 1) await login('wrong-password'); // +24 login_failed logs

    const first = await jsonBody(await getLogs(token, '?page=1&pageSize=10'));
    expect(first.logs).toHaveLength(10);
    expect(first.pagination).toEqual({ page: 1, pageSize: 10, total: 25, totalPages: 3 });

    const second = await jsonBody(await getLogs(token, '?page=2&pageSize=10'));
    expect(second.logs).toHaveLength(10);
    expect(second.pagination).toEqual({ page: 2, pageSize: 10, total: 25, totalPages: 3 });
    const firstIds = new Set(first.logs.map((entry: { id: number }) => entry.id));
    expect(second.logs.every((entry: { id: number }) => !firstIds.has(entry.id))).toBe(true);

    const third = await jsonBody(await getLogs(token, '?page=3&pageSize=10'));
    expect(third.logs).toHaveLength(5);
    expect(third.pagination).toEqual({ page: 3, pageSize: 10, total: 25, totalPages: 3 });

    const clamped = await jsonBody(await getLogs(token, '?page=99&pageSize=10'));
    expect(clamped.pagination.page).toBe(3);
    expect(clamped.logs).toHaveLength(5);

    const defaultPage = await jsonBody(await getLogs(token));
    expect(defaultPage.pagination).toEqual({ page: 1, pageSize: 20, total: 25, totalPages: 2 });
    expect(defaultPage.logs).toHaveLength(20);
  });

  it('serves merged /api/v1/state with site + overview and includes site in views POST', async () => {
    const empty = await jsonBody(await request('/api/v1/state'));
    expect(empty.site).toEqual({ title: '', description: '', author: '', url: '' });
    expect(empty.views).toBeUndefined();

    const token = (await jsonBody(await login())).token;
    expect((await putSite(validSite, token)).status).toBe(200);

    const view = await request('/api/v1/views?hot=5&tags=5', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slug: 'welcome', tags: ['公告'] }),
    });
    expect(view.status).toBe(200);
    expect((await jsonBody(view)).site.title).toBe('My Blog');

    const state = await request('/api/v1/state?slugs=welcome,deploy-guide&hot=5&tags=5');
    expect(state.status).toBe(200);
    const body = await jsonBody(state);
    expect(body.site.title).toBe('My Blog');
    expect(body.views).toEqual({ welcome: 1, 'deploy-guide': 0 });
    expect(body.hot).toEqual([{ slug: 'welcome', views: 1 }]);
    expect(body.tags).toEqual([{ name: '公告', views: 1 }]);
    expect(typeof body.generatedAt).toBe('string');

    const siteOnly = await jsonBody(await request('/api/v1/state'));
    expect(siteOnly.site.title).toBe('My Blog');
    expect(siteOnly.views).toBeUndefined();

    const bad = await request('/api/v1/state?slugs=Bad_Slug');
    expect(bad.status).toBe(400);
    expect((await jsonBody(bad)).error.code).toBe('INVALID_SLUG');
    expect((await request('/api/v1/state', { method: 'POST' })).status).toBe(405);
  });
});

describe('CORS and routing', () => {
  it('handles allowed and disallowed origins and preflight', async () => {
    const preflight = await request('/api/v1/views', {
      method: 'OPTIONS',
      origin: allowedOrigin,
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('Access-Control-Allow-Origin')).toBe(allowedOrigin);
    expect(preflight.headers.get('Access-Control-Allow-Methods')).toBe('GET, PUT, POST, DELETE, OPTIONS');
    expect(preflight.headers.get('Access-Control-Allow-Headers')).toBe('Content-Type, Authorization');
    expect(preflight.headers.get('Access-Control-Max-Age')).toBe('86400');
    expect(preflight.headers.get('Vary')).toContain('Origin');

    for (const method of ['GET', 'POST', 'OPTIONS']) {
      const res = await request('/api/v1/overview', { method, origin: 'https://evil.example' });
      expect(res.status).toBe(403);
      expect((await jsonBody(res)).error.code).toBe('ORIGIN_NOT_ALLOWED');
      expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull();
    }

    const allowed = await request('/api/v1/overview?slugs=hello', { origin: allowedOrigin });
    expect(allowed.status).toBe(200);
    expect(allowed.headers.get('Access-Control-Allow-Origin')).toBe(allowedOrigin);
  });

  it('returns 404/405 JSON for unknown routes and methods', async () => {
    const unknown = await request('/api/v1/nope');
    expect(unknown.status).toBe(404);
    expect((await jsonBody(unknown)).error.code).toBe('NOT_FOUND');

    const wrongMethod = await request('/api/v1/overview', { method: 'POST' });
    expect(wrongMethod.status).toBe(405);
    expect(wrongMethod.headers.get('Allow')).toBe('GET, OPTIONS');

    const root = await request('/');
    expect(root.status).toBe(404);
    expect((await jsonBody(root)).error.code).toBe('NOT_FOUND');

    const weirdMethod = await request('/', { method: 'DELETE' });
    expect(weirdMethod.status).toBe(405);
    expect((await jsonBody(weirdMethod)).error.code).toBe('METHOD_NOT_ALLOWED');
  });
});

describe('mapping links /go/<key>', () => {
  it('renders a prompt page without incrementing clicks', async () => {
    const res = await request('/go/example-link');
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    const csp = res.headers.get('Content-Security-Policy') ?? '';
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("script-src 'sha256-SEs/8mrHIuB0XpLVXq0N7QwVk+3xVf4n6eUvS/CzfQc='");
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull();
    const html = await res.text();
    expect(html).toContain('href="/go/example-link/confirm"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('<code class="target">https://example.com/</code>');
    expect(html).toContain('id="close-page"');
    expect(html).toContain('关闭此页');
    expect(html).not.toContain('返回首页');
    expect(html).toContain('<script>document.getElementById("close-page").addEventListener("click",()=>window.close());</script>');
    expect(html).not.toContain('<iframe');

    const stats = await jsonBody(await request('/api/v1/link-clicks'));
    expect(stats.mapping).toEqual({});
  });

  it('increments mapping clicks on confirm and redirects to configured target', async () => {
    const first = await request('/go/example-link/confirm');
    expect(first.status).toBe(302);
    expect(first.headers.get('Location')).toBe('https://example.com/');
    expect(first.headers.get('Cache-Control')).toBe('no-store');
    expect(first.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(first.headers.get('Referrer-Policy')).toBe('no-referrer');
    expect(first.headers.get('Access-Control-Allow-Origin')).toBeNull();

    await request('/go/example-link/confirm?url=https://evil.example');
    const stats = await jsonBody(await request('/api/v1/link-clicks'));
    expect(stats.mapping).toEqual({ 'example-link': 2 });
  });

  it('returns 404 HTML for unknown or invalid keys and does not count', async () => {
    for (const path of ['/go/unknown-key', '/go/unknown-key/confirm', '/go/Bad_Key', '/go/Bad_Key/confirm']) {
      const res = await request(path);
      expect(res.status).toBe(404);
      expect(res.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
      const html = await res.text();
      expect(html).toContain('链接不存在或已失效');
      expect(html).not.toContain('<script');
    }
    const stats = await jsonBody(await request('/api/v1/link-clicks'));
    expect(stats.mapping).toEqual({});
  });

  it('rejects non-GET methods on /go routes', async () => {
    for (const path of ['/go/example-link', '/go/example-link/confirm']) {
      const res = await request(path, { method: 'POST' });
      expect(res.status).toBe(405);
      expect(res.headers.get('Allow')).toBe('GET');
    }
  });
});

describe('editable short links admin API', () => {
  async function adminHeaders(): Promise<Record<string, string>> {
    const login = await request('/api/v1/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'test-admin-token' }),
    });
    expect(login.status).toBe(200);
    return { Authorization: `Bearer ${(await jsonBody(login)).token}` };
  }

  it('requires an admin session for list, save, and delete', async () => {
    expect((await request('/api/v1/admin/links')).status).toBe(401);
    expect((await request('/api/v1/admin/links', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: 'download-latest', url: 'https://example.com/v1' }),
    })).status).toBe(401);
    expect((await request('/api/v1/admin/links/download-latest', { method: 'DELETE' })).status).toBe(401);
  });

  it('creates, lists, updates, redirects with click counts, and deletes D1-backed mappings', async () => {
    const auth = await adminHeaders();
    const jsonHeaders = { ...auth, 'Content-Type': 'application/json' };
    const create = await request('/api/v1/admin/links', {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ key: 'download-latest', url: 'https://example.com/downloads/v1' }),
    });
    expect(create.status).toBe(201);
    const created = await jsonBody(create);
    expect(created.created).toBe(true);
    expect(created.link).toMatchObject({
      key: 'download-latest',
      url: 'https://example.com/downloads/v1',
      enabled: true,
      clicks: 0,
    });
    expect(typeof created.link.createdAt).toBe('string');
    expect(typeof created.link.updatedAt).toBe('string');

    const prompt = await request('/go/download-latest');
    expect(prompt.status).toBe(200);
    const html = await prompt.text();
    expect(html).toContain('https://example.com/downloads/v1');
    expect(html).toContain('href="/go/download-latest/confirm"');

    const update = await request('/api/v1/admin/links', {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ key: 'download-latest', url: 'https://example.com/downloads/v2?channel=stable' }),
    });
    expect(update.status).toBe(200);
    const updated = await jsonBody(update);
    expect(updated.created).toBe(false);
    expect(updated.link).toMatchObject({
      key: 'download-latest',
      url: 'https://example.com/downloads/v2?channel=stable',
      clicks: 0,
      createdAt: created.link.createdAt,
    });

    const jump = await request('/go/download-latest/confirm?url=https://evil.example');
    expect(jump.status).toBe(302);
    expect(jump.headers.get('Location')).toBe('https://example.com/downloads/v2?channel=stable');
    expect((await request('/go/download-latest/confirm')).status).toBe(302);
    const clicks = await jsonBody(await request('/api/v1/link-clicks'));
    expect(clicks.mapping).toEqual({ 'download-latest': 2 });

    const list = await request('/api/v1/admin/links', { headers: auth });
    expect(list.status).toBe(200);
    const listed = await jsonBody(list);
    expect(listed.links).toHaveLength(1);
    expect(listed.links[0]).toMatchObject({
      key: 'download-latest',
      url: 'https://example.com/downloads/v2?channel=stable',
      clicks: 2,
    });

    const removed = await request('/api/v1/admin/links/download-latest', { method: 'DELETE', headers: auth });
    expect(removed.status).toBe(200);
    expect(await jsonBody(removed)).toEqual({ deleted: true, key: 'download-latest' });
    expect((await request('/go/download-latest')).status).toBe(404);
    expect((await jsonBody(await request('/api/v1/admin/links', { headers: auth }))).links).toEqual([]);
    expect((await request('/api/v1/admin/links/download-latest', { method: 'DELETE', headers: auth })).status).toBe(404);
  });

  it('toggles enabled status, preserves clicks, and blocks disabled redirects', async () => {
    const auth = await adminHeaders();
    const jsonHeaders = { ...auth, 'Content-Type': 'application/json' };
    const create = await request('/api/v1/admin/links', {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ key: 'status-test', url: 'https://example.com/status/v1' }),
    });
    expect(create.status).toBe(201);
    expect((await jsonBody(create)).link.enabled).toBe(true);
    expect((await request('/go/status-test/confirm')).status).toBe(302);

    const disabled = await request('/api/v1/admin/links/status-test/status', {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ enabled: false }),
    });
    expect(disabled.status).toBe(200);
    expect((await jsonBody(disabled)).link).toMatchObject({ enabled: false, clicks: 1 });
    expect((await request('/go/status-test')).status).toBe(404);
    expect((await request('/go/status-test/confirm')).status).toBe(404);
    expect((await jsonBody(await request('/api/v1/link-clicks'))).mapping).toEqual({ 'status-test': 1 });

    const updated = await request('/api/v1/admin/links', {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ key: 'status-test', url: 'https://example.com/status/v2' }),
    });
    expect(updated.status).toBe(200);
    expect((await jsonBody(updated)).link).toMatchObject({ enabled: false, url: 'https://example.com/status/v2', clicks: 1 });
    expect((await request('/go/status-test')).status).toBe(404);

    const enabled = await request('/api/v1/admin/links/status-test/status', {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ enabled: true }),
    });
    expect(enabled.status).toBe(200);
    expect((await jsonBody(enabled)).link).toMatchObject({ enabled: true, clicks: 1 });
    expect((await request('/go/status-test/confirm')).status).toBe(302);
    expect((await jsonBody(await request('/api/v1/link-clicks'))).mapping).toEqual({ 'status-test': 2 });

    for (const payload of [{}, { enabled: 'true' }, { enabled: 0 }]) {
      const bad = await request('/api/v1/admin/links/status-test/status', { method: 'POST', headers: jsonHeaders, body: JSON.stringify(payload) });
      expect(bad.status).toBe(400);
      expect((await jsonBody(bad)).error.code).toBe('INVALID_STATUS');
    }
    expect((await request('/api/v1/admin/links/missing-key/status', { method: 'POST', headers: jsonHeaders, body: JSON.stringify({ enabled: false }) })).status).toBe(404);
    expect((await request('/api/v1/admin/links/status-test/status', { headers: auth })).status).toBe(405);
  });

  it('filters and paginates D1 mappings by search and status', async () => {
    const auth = await adminHeaders();
    for (let i = 1; i <= 25; i += 1) {
      const key = `bulk-${String(i).padStart(2, '0')}`;
      const url = i % 5 === 0 ? `https://special.example/item/${i}` : `https://ordinary.example/item/${i}`;
      const enabled = i % 3 === 0 ? 0 : 1;
      await db.prepare(
        'INSERT INTO link_mappings (short_key, target_url, enabled, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5)',
      )
        .bind(key, url, enabled, '2026-01-01T00:00:00.000Z', `2026-01-01T00:00:${String(i).padStart(2, '0')}.000Z`)
        .run();
    }
    const get = async (query: string) => request(`/api/v1/admin/links${query}`, { headers: auth });

    const first = await jsonBody(await get('?page=1&pageSize=10'));
    expect(first.links).toHaveLength(10);
    expect(first.links[0].key).toBe('bulk-25');
    expect(first.pagination).toEqual({ page: 1, pageSize: 10, total: 25, totalPages: 3 });
    const defaults = await jsonBody(await get(''));
    expect(defaults.links).toHaveLength(20);
    expect(defaults.pagination).toEqual({ page: 1, pageSize: 20, total: 25, totalPages: 2 });
    const third = await jsonBody(await get('?page=3&pageSize=10'));
    expect(third.links).toHaveLength(5);
    expect(third.pagination.page).toBe(3);
    const clamped = await jsonBody(await get('?page=99&pageSize=10'));
    expect(clamped.pagination).toMatchObject({ page: 3, totalPages: 3 });
    expect(clamped.links).toHaveLength(5);

    const searched = await jsonBody(await get('?q=SPECIAL.example'));
    expect(searched.links).toHaveLength(5);
    expect(searched.links.every((item: any) => item.url.includes('special.example'))).toBe(true);
    expect(searched.pagination).toEqual({ page: 1, pageSize: 20, total: 5, totalPages: 1 });
    const byKey = await jsonBody(await get('?q=bulk-0'));
    expect(byKey.links).toHaveLength(9);

    const disabled = await jsonBody(await get('?status=disabled&pageSize=10'));
    expect(disabled.pagination).toMatchObject({ total: 8, totalPages: 1 });
    expect(disabled.links.every((item: any) => item.enabled === false)).toBe(true);
    const enabled = await jsonBody(await get('?status=enabled&pageSize=100'));
    expect(enabled.pagination).toMatchObject({ total: 17, totalPages: 1 });
    expect(enabled.links.every((item: any) => item.enabled === true)).toBe(true);
    const combined = await jsonBody(await get('?q=special&status=enabled'));
    expect(combined.links).toHaveLength(4);
    expect(combined.links.every((item: any) => item.enabled === true && item.url.includes('special.example'))).toBe(true);

    for (const query of ['?status=paused', '?page=0', '?page=x', '?pageSize=101', '?pageSize=0', `?q=${'a'.repeat(121)}`]) {
      const bad = await get(query);
      expect(bad.status).toBe(400);
      expect((await jsonBody(bad)).error.code).toBe('INVALID_QUERY');
    }
  });

  it('lets a D1 mapping override links.json and reveals the static fallback after deletion', async () => {
    const auth = await adminHeaders();
    const save = await request('/api/v1/admin/links', {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: 'example-link', url: 'https://override.example/download' }),
    });
    expect(save.status).toBe(201);
    const overridden = await (await request('/go/example-link')).text();
    expect(overridden).toContain('https://override.example/download');
    expect(overridden).not.toContain('https://example.com/');
    const disableOverride = await request('/api/v1/admin/links/example-link/status', {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: false }),
    });
    expect(disableOverride.status).toBe(200);
    expect((await request('/go/example-link')).status).toBe(404);
    expect((await request('/api/v1/admin/links/example-link/status', {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: true }),
    })).status).toBe(200);
    expect((await request('/api/v1/admin/links/example-link', { method: 'DELETE', headers: auth })).status).toBe(200);
    const fallback = await (await request('/go/example-link')).text();
    expect(fallback).toContain('https://example.com/');
  });

  it('rejects invalid keys, invalid targets, bad JSON, and unsupported methods', async () => {
    const auth = await adminHeaders();
    const headers = { ...auth, 'Content-Type': 'application/json' };
    for (const key of ['', 'Bad_Key', '-leading', 'trailing-', 'has space', 'a'.repeat(81)]) {
      const res = await request('/api/v1/admin/links', {
        method: 'POST',
        headers,
        body: JSON.stringify({ key, url: 'https://example.com/' }),
      });
      expect(res.status).toBe(400);
      expect((await jsonBody(res)).error.code).toBe('INVALID_SLUG');
    }
    for (const url of ['', '/relative', '//example.com/', 'javascript:alert(1)', 'data:text/html,x', 'ftp://example.com/']) {
      const res = await request('/api/v1/admin/links', {
        method: 'POST',
        headers,
        body: JSON.stringify({ key: 'valid-key', url }),
      });
      expect(res.status).toBe(400);
      expect((await jsonBody(res)).error.code).toBe('INVALID_URL');
    }
    const badJson = await request('/api/v1/admin/links', { method: 'POST', headers, body: '{' });
    expect(badJson.status).toBe(400);
    expect((await jsonBody(badJson)).error.code).toBe('INVALID_JSON');
    const wrongMethod = await request('/api/v1/admin/links', { method: 'PUT', headers: auth });
    expect(wrongMethod.status).toBe(405);
    expect(wrongMethod.headers.get('Allow')).toBe('GET, POST, OPTIONS');
    expect((await request('/api/v1/admin/links/Bad_Key', { method: 'DELETE', headers: auth })).status).toBe(400);
  });
});

describe('link clicks API', () => {
  const postClick = (url: unknown, init: RequestInit = {}) =>
    request('/api/v1/link-clicks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
      ...init,
    });

  it('increments external clicks atomically and normalizes URLs', async () => {
    const first = await postClick('HTTPS://Example.COM:443/docs/path?q=1#section');
    expect(first.status).toBe(200);
    const firstBody = await jsonBody(first);
    expect(firstBody.url).toBe('https://example.com/docs/path?q=1');
    expect(firstBody.clicks).toBe(1);

    const second = await jsonBody(await postClick('https://example.com/docs/path?q=1#other'));
    expect(second.clicks).toBe(2);

    const stats = await jsonBody(await request('/api/v1/link-clicks'));
    expect(stats.external).toEqual({ 'https://example.com/docs/path?q=1': 2 });
    expect(stats.mapping).toEqual({});
  });

  it('does not lose external click increments under concurrency', async () => {
    await Promise.all(Array.from({ length: 10 }, () => postClick('https://example.com/concurrent')));
    const stats = await jsonBody(await request('/api/v1/link-clicks'));
    expect(stats.external['https://example.com/concurrent']).toBe(10);
  });

  it('validates external URLs and JSON bodies', async () => {
    for (const bad of [undefined, 1, '', 'not-a-url', '/relative', '//example.com/path', 'javascript:alert(1)', 'data:text/html,hi', 'ftp://example.com/', 'https://', 'https://example.com/\u0000']) {
      const res = await postClick(bad);
      expect(res.status).toBe(400);
      expect((await jsonBody(res)).error.code).toBe('INVALID_URL');
    }

    for (const raw of ['', '{bad', 'null', '[]', '"str"']) {
      const res = await request('/api/v1/link-clicks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: raw,
      });
      expect(res.status).toBe(400);
      expect((await jsonBody(res)).error.code).toBe('INVALID_JSON');
    }
  });

  it('supports GET stats, methods, CORS, and unknown query params', async () => {
    const empty = await jsonBody(await request('/api/v1/link-clicks?ignored=1'));
    expect(empty.external).toEqual({});
    expect(empty.mapping).toEqual({});

    const wrongMethod = await request('/api/v1/link-clicks', { method: 'PUT' });
    expect(wrongMethod.status).toBe(405);
    expect(wrongMethod.headers.get('Allow')).toBe('GET, POST, OPTIONS');

    const preflight = await request('/api/v1/link-clicks', {
      method: 'OPTIONS',
      origin: allowedOrigin,
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('Access-Control-Allow-Origin')).toBe(allowedOrigin);

    const blocked = await request('/api/v1/link-clicks', {
      origin: 'https://evil.example',
    });
    expect(blocked.status).toBe(403);
    expect((await jsonBody(blocked)).error.code).toBe('ORIGIN_NOT_ALLOWED');
  });
});

describe('visitors /api/v1/visit and /api/v1/admin/visitors', () => {
  const visit = (body: unknown, headers: Record<string, string> = {}) =>
    request('/api/v1/visit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });

  it('records unique visitors by fingerprint, visits, IP, geo fields and path', async () => {
    const fp = 'a'.repeat(16);
    const fp2 = 'b'.repeat(16);
    let res = await visit(
      { fingerprint: fp.toUpperCase(), path: '/page/welcome.html' },
      { 'CF-Connecting-IP': '198.51.100.10', 'User-Agent': 'VisitorAgent/1.0' },
    );
    expect(res.status).toBe(200);
    expect((await jsonBody(res)).ok).toBe(true);
    await visit({ fingerprint: fp, path: '/archive.html' }, { 'CF-Connecting-IP': '198.51.100.11' });
    await visit({ fingerprint: fp2, path: '/' });

    for (const bad of [{}, { fingerprint: 'xyz' }, { fingerprint: fp, path: 'x'.repeat(201) }]) {
      res = await visit(bad);
      expect(res.status).toBe(400);
      expect((await jsonBody(res)).error.code).toBe('INVALID_VISIT');
    }

    expect((await request('/api/v1/admin/visitors')).status).toBe(401);
    const token = (await jsonBody(
      await request('/api/v1/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: 'test-admin-token' }),
      }),
    )).token;
    const getVisitors = (query = '') =>
      request(`/api/v1/admin/visitors${query}`, { headers: { Authorization: `Bearer ${token}` } });

    const all = await jsonBody(await getVisitors());
    expect(all.pagination).toEqual({ page: 1, pageSize: 20, total: 2, totalPages: 1 });
    expect(all.totalVisits).toBe(3);
    expect(all.visitors).toHaveLength(2);
    expect(all.visitors[0].fingerprint).toBe(fp2);
    const tracked = all.visitors.find((entry: { fingerprint: string }) => entry.fingerprint === fp);
    expect(tracked.visits).toBe(2);
    expect(tracked.ip).toBe('198.51.100.11');
    expect(tracked.lastPath).toBe('/archive.html');
    expect(typeof tracked.country).toBe('string');
    expect(typeof tracked.region).toBe('string');
    expect(typeof tracked.city).toBe('string');
    expect(typeof tracked.timezone).toBe('string');

    const page1 = await jsonBody(await getVisitors('?page=1&pageSize=1'));
    expect(page1.pagination).toEqual({ page: 1, pageSize: 1, total: 2, totalPages: 2 });
    expect(page1.visitors).toHaveLength(1);
    const page2 = await jsonBody(await getVisitors('?page=2&pageSize=1'));
    expect(page2.visitors[0].fingerprint).not.toBe(page1.visitors[0].fingerprint);

    const badPage = await getVisitors('?page=0');
    expect(badPage.status).toBe(400);
    expect((await jsonBody(badPage)).error.code).toBe('INVALID_QUERY');
  });
});

describe('validation helpers and migrations', () => {
  it('validates links config targets and keys', () => {
    expect(validateLinkConfig({ 'valid-key': 'https://example.com/' }).ok).toBe(true);
    expect(validateLinkConfig({ 'Bad_Key': 'https://example.com/' }).ok).toBe(false);
    expect(validateLinkConfig({ 'valid-key': 'javascript:alert(1)' }).ok).toBe(false);
    expect(validateLinkConfig({ 'valid-key': '/relative' }).ok).toBe(false);
    expect(validateLinkConfig({ 'valid-key': '//example.com/' }).ok).toBe(false);
    expect(validateLinkConfig([]).ok).toBe(false);
  });

  it('escapes HTML', () => {
    expect(escapeHtml(`<a href="x">&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;');
  });

  it('applies all migrations to an empty database', async () => {
    const result = await db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('views', 'link_clicks', 'link_mappings') ORDER BY name")
      .all<{ name: string }>();
    expect((result.results ?? []).map((row) => row.name)).toEqual(['link_clicks', 'link_mappings', 'views']);
  });
});
