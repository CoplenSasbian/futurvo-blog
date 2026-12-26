import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { articleHash, articleUrl } from '../src/lib/core';

const siteDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const astroBin = path.resolve(siteDir, '../node_modules/astro/bin/astro.mjs');

const siteHost = fs.readFileSync(path.join(siteDir, 'public', 'CNAME'), 'utf8').trim().split(/\s+/)[0].toLowerCase();
const siteUrl = `https://${siteHost}`;
const escapedSiteUrl = siteUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const testSiteInfo = {
  title: 'Test Title',
  description: 'Test site description',
  author: 'Test Author',
  url: siteUrl,
};

interface FixturePaths {
  root: string;
  postsDir: string;
  draftsDir: string;
  imagesDir: string;
  outDir: string;
}

function writeFixtureFile(root: string, relativePath: string, content: string): void {
  const target = path.join(root, relativePath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content, 'utf8');
}

function createFixture(options: { invalidSlug?: boolean; missingImage?: boolean } = {}): FixturePaths {
  const root = fs.mkdtempSync(path.join(siteDir, '.test-tmp-'));
  const postsDir = path.join(root, 'posts');
  const draftsDir = path.join(root, 'drafts');
  const imagesDir = path.join(root, 'images');
  const outDir = path.join(root, 'dist');
  fs.mkdirSync(postsDir, { recursive: true });
  fs.mkdirSync(draftsDir, { recursive: true });
  fs.mkdirSync(imagesDir, { recursive: true });

  writeFixtureFile(root, 'images/cover.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>');
  writeFixtureFile(root, 'images/inline.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>');

  if (options.invalidSlug) {
    writeFixtureFile(
      postsDir,
      'Bad_Name.md',
      `---\ntitle: "Bad"\ndate: 2026-12-22T19:30:00+08:00\nsummary: "Bad slug"\n---\n\nBody\n`,
    );
    return { root, postsDir, draftsDir, imagesDir, outDir };
  }

  writeFixtureFile(
    postsDir,
    'hello-world.md',
    `---
title: "Hello World"
date: 2026-12-22T19:30:00+08:00
summary: "示例摘要"
tags: ["工具", "工具", "公告"]
---

# 正文标题

正文段落。

- [外部链接](https://example.com/out)
- [站内绝对链接](${siteUrl}/archive.html)
- [映射链接](/go/example-link)
- [邮件](mailto:hello@example.com)

![正文图片](/images/inline.svg)

<script>window.__xss = 1</script>
<img src="/bad.png" onerror="window.__xss = 2">

\`\`\`ts
const answer: number = 42;
\`\`\`
`,
  );

  writeFixtureFile(
    postsDir,
    'pinned-old.md',
    `---
title: "Pinned Old"
date: 2025-06-01T08:00:00+08:00
summary: "置顶文章"
tags: ["工具"]
cover: "/images/cover.svg"
pinned: true
---

置顶正文。
`,
  );

  writeFixtureFile(
    postsDir,
    'older-z.md',
    `---
title: "Older Z"
date: 2026-12-22T10:00:00Z
summary: "较早文章"
tags: ["公告"]
---

较早正文。
`,
  );

  writeFixtureFile(
    postsDir,
    'tie-b.md',
    `---
title: "Tie B"
date: 2026-02-01T00:00:00Z
summary: "同时间 B"
---

同时间 B。
`,
  );

  writeFixtureFile(
    postsDir,
    'tie-a.md',
    `---
title: "Tie A"
date: 2026-02-01T00:00:00Z
summary: "同时间 A"
---

同时间 A。
`,
  );

  writeFixtureFile(
    draftsDir,
    'draft-secret.md',
    `---
title: "Draft Secret"
date: 2026-12-22T20:00:00+08:00
summary: "草稿摘要"
tags: ["草稿标签"]
---

草稿正文。
`,
  );

  writeFixtureFile(
    postsDir,
    'missing-image.md',
    `---
title: "Missing Image"
date: 2026-03-01T00:00:00Z
summary: "图片缺失"
---

![缺失](/images/not-found.svg)
`,
  );

  if (options.missingImage) {
    fs.rmSync(path.join(postsDir, 'hello-world.md'));
    fs.rmSync(path.join(postsDir, 'pinned-old.md'));
    fs.rmSync(path.join(postsDir, 'older-z.md'));
    fs.rmSync(path.join(postsDir, 'tie-a.md'));
    fs.rmSync(path.join(postsDir, 'tie-b.md'));
    fs.rmSync(path.join(draftsDir, 'draft-secret.md'));
  } else {
    fs.rmSync(path.join(postsDir, 'missing-image.md'));
  }

  return { root, postsDir, draftsDir, imagesDir, outDir };
}

function clearAstroCaches(): void {
  // 测试构建使用各自 fixture 内的独立缓存目录（BLOG_CACHE_DIR），
  // 不再清理共享的 site/.astro，避免影响同时运行中的 Astro dev 服务器。
}

function runAstroBuild(
  fixture: FixturePaths,
  extraEnv: Record<string, string> = {},
): { status: number | null; output: string } {
  clearAstroCaches();
  const result = spawnSync(process.execPath, [astroBin, 'build'], {
    cwd: siteDir,
    encoding: 'utf8',
    timeout: 120000,
    env: {
      ...process.env,
      ASTRO_TELEMETRY_DISABLED: '1',
      BLOG_CONTENT_DIR: fixture.postsDir,
      BLOG_DRAFTS_DIR: fixture.draftsDir,
      BLOG_CONTENT_IMAGES_DIR: fixture.imagesDir,
      BLOG_OUT_DIR: fixture.outDir,
      BLOG_CACHE_DIR: path.join(fixture.root, '.astro-cache'),
      SITE_INFO_JSON: JSON.stringify(testSiteInfo),
      ...extraEnv,
    },
  });
  return {
    status: result.status,
    output: `${result.stdout ?? ''}\n${result.stderr ?? ''}`,
  };
}

function readOutput(fixture: FixturePaths, relativePath: string): string {
  return fs.readFileSync(path.join(fixture.outDir, relativePath), 'utf8');
}

function outputExists(fixture: FixturePaths, relativePath: string): boolean {
  return fs.existsSync(path.join(fixture.outDir, relativePath));
}

let fixture: FixturePaths;
let buildResult: { status: number | null; output: string };

beforeAll(() => {
  fixture = createFixture();
  buildResult = runAstroBuild(fixture);
}, 30000);

afterAll(() => {
  clearAstroCaches();
  fs.rmSync(fixture.root, { recursive: true, force: true });
});

describe('static build output', () => {
  it('succeeds and generates required files', () => {
    expect(buildResult.status, buildResult.output).toBe(0);
    for (const file of [
      'index.html',
      `page/${articleHash('hello-world')}.html`,
      `page/${articleHash('pinned-old')}.html`,
      'archive.html',
      'tags.html',
      'data/posts.json',
      'rss.xml',
      'sitemap.xml',
      'robots.txt',
      '404.html',
      'leave.html',
      'CNAME',
      'images/cover.svg',
      'images/inline.svg',
    ]) {
      expect(outputExists(fixture, file), file).toBe(true);
    }
    expect(outputExists(fixture, 'page/draft-secret.html')).toBe(false);
    expect(readOutput(fixture, 'CNAME').trim()).toBe(siteHost);
    const robots = readOutput(fixture, 'robots.txt');
    expect(robots).toContain('User-agent: *');
    if (robots.includes('Sitemap:')) expect(robots).toContain(`Sitemap: ${siteUrl}/sitemap.xml`);
  });

  it('writes manifest with published posts sorted by latest rules', () => {
    const manifest = JSON.parse(readOutput(fixture, 'data/posts.json'));
    expect(manifest.site).toEqual({
      apiBase: '',
      hotLimit: 5,
    });
    expect(typeof manifest.generatedAt).toBe('string');
    expect(manifest.posts.map((post: { slug: string }) => post.slug)).toEqual([
      'pinned-old',
      'hello-world',
      'older-z',
      'tie-a',
      'tie-b',
    ]);
    const hello = manifest.posts.find((post: { slug: string }) => post.slug === 'hello-world');
    expect(hello).toEqual({
      slug: 'hello-world',
      title: 'Hello World',
      url: articleUrl('hello-world'),
      date: '2026-12-22T19:30:00+08:00',
      dateLabel: '2026-12-22',
      summary: '示例摘要',
      tags: ['工具', '公告'],
      cover: null,
      pinned: false,
      recommend: 0,
      draft: false,
    });
    const pinned = manifest.posts.find((post: { slug: string }) => post.slug === 'pinned-old');
    expect(pinned.cover).toBe('/images/cover.svg');
    expect(pinned.pinned).toBe(true);
    expect(JSON.stringify(manifest)).not.toContain('draft-secret');
    expect(JSON.stringify(manifest)).not.toContain('草稿标签');
  });

  it('renders homepage latest list with pinned first and placeholders', () => {
    const html = readOutput(fixture, 'index.html');
    expect(html).toContain('data-view-count="hello-world"');
    expect(html).toContain('data-view-count="pinned-old"');
    expect(html).toMatch(/<body[^>]*\bdata-api-base(?=[\s>])/);
    expect(html).toContain('正在加载热点');
    expect(html).toContain('置顶');
    expect(html).not.toContain('Draft Secret');
    expect(html).not.toContain('草稿标签');

    const order = ['pinned-old', 'hello-world', 'older-z', 'tie-a', 'tie-b'].map((slug) =>
      html.indexOf(`data-post-slug="${slug}"`),
    );
    expect(order.every((index) => index >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('renders article metadata, reading placeholder, and sanitized markdown', () => {
    const html = readOutput(fixture, `page/${articleHash('hello-world')}.html`);
    expect(outputExists(fixture, 'page/hello-world.html')).toBe(false);
    expect(outputExists(fixture, `page/${articleHash('hello-world')}.html`)).toBe(true);
    expect(html).toContain('<title>Hello World | Test Title</title>');
    expect(html).toContain('<meta name="description" content="示例摘要"');
    expect(html).toContain(`<link rel="canonical" href="${siteUrl}${articleUrl('hello-world')}"`);
    expect(html).toContain(`<meta property="og:url" content="${siteUrl}${articleUrl('hello-world')}"`);
    expect(html).toContain('data-view-count="hello-world">—</span>');
    expect(html).toContain('application/ld+json');

    const externalLink = [...html.matchAll(/<a\b[^>]*>/g)]
      .map((match) => match[0])
      .find((tag) => tag.includes('data-external-url="https://example.com/out"')) ?? '';
    expect(externalLink).not.toBe('');
    expect(externalLink).toContain('href="/leave.html?url=https%3A%2F%2Fexample.com%2Fout"');
    expect(externalLink).toContain('rel="noopener noreferrer"');
    expect(externalLink).toContain('target="_blank"');
    expect(externalLink).toContain('data-external-link="true"');
    const mappingLink = /<a[^>]*href="\/go\/example-link"[^>]*>/.exec(html)?.[0] ?? '';
    expect(mappingLink).not.toBe('');
    expect(mappingLink).toContain('rel="noopener noreferrer"');
    expect(mappingLink).toContain('target="_blank"');
    expect(mappingLink).toContain('data-mapping-link="true"');
    const internalLink = new RegExp(`<a[^>]*href="${escapedSiteUrl}/archive\\.html"[^>]*>`).exec(html)?.[0] ?? '';
    expect(internalLink).not.toBe('');
    expect(internalLink).not.toContain('data-external-link');
    expect(internalLink).not.toContain('target="_blank"');
    const mailLink = /<a[^>]*href="mailto:hello@example\.com"[^>]*>/.exec(html)?.[0] ?? '';
    expect(mailLink).not.toBe('');
    expect(mailLink).not.toContain('data-external-link');
    expect(mailLink).not.toContain('target="_blank"');

    const leavePage = readOutput(fixture, 'leave.html');
    expect(leavePage).toContain('即将离开蜉蝣');
    expect(leavePage).toContain('id="leave-message"');
    expect(leavePage).toContain('你即将前往以下外部链接：');
    expect(leavePage).toContain('<code class="target" id="leave-target" hidden>');
    expect(leavePage).toContain('id="leave-continue"');
    expect(leavePage).toContain('hidden');
    expect(leavePage).toContain('id="leave-close"');
    expect(leavePage).toContain('关闭此页');
    expect(leavePage).not.toContain('返回首页');
    expect(leavePage).toMatch(/\[hidden\][^}]*\{[^}]*display:\s*none\s*!important/);
    expect(leavePage).toContain('noindex');
    expect(leavePage).not.toContain('https://example.com/out');

    expect(html).not.toContain('<script>window.__xss');
    expect(html).not.toMatch(/<img[^>]*onerror/i);
    expect(html).toContain('&#x3C;script>window.__xss');
    expect(html).toContain('astro-code');
    expect(html).toContain('<span');
    expect(html).toContain('answer');
    expect(html).toContain('42');
    expect(html).not.toContain('cdn.jsdelivr.net');
    expect(html).toContain('src="/images/inline.svg"');

    const pinnedHtml = readOutput(fixture, `page/${articleHash('pinned-old')}.html`);
    expect(pinnedHtml).toContain('src="/images/cover.svg"');
  });

  it('renders archive, tags, rss, sitemap and 404 without drafts', () => {
    const archive = readOutput(fixture, 'archive.html');
    expect(archive).toContain('2026 年');
    expect(archive).toContain('2025 年');
    expect(archive).toContain(articleUrl('hello-world'));
    expect(archive).not.toContain('Draft Secret');

    const tags = readOutput(fixture, 'tags.html');
    expect(tags).toContain('工具');
    expect(tags).toContain('公告');
    expect(tags).not.toContain('草稿标签');

    const rss = readOutput(fixture, 'rss.xml');
    expect(rss).toContain('<language>zh-cn</language>');
    expect(rss).toContain(`${siteUrl}${articleUrl('hello-world')}`);
    expect(rss).not.toContain('draft-secret');

    const sitemap = readOutput(fixture, 'sitemap.xml');
    for (const pathname of ['/', '/archive.html', '/tags.html', articleUrl('hello-world')]) {
      expect(sitemap).toContain(`${siteUrl}${pathname === '/' ? '/' : pathname}`);
    }
    expect(sitemap).not.toContain('draft-secret');

    const notFound = readOutput(fixture, '404.html');
    expect(notFound).toContain('页面未找到');
    expect(notFound).toContain('name="robots" content="noindex"');
  });

  it('uses dynamic pagination over posts.json without generating static page files', () => {
    const pageFixture = createFixture();
    const pageResult = runAstroBuild(pageFixture, {
      PUBLIC_PAGE_SIZE: '2',
      PUBLIC_ARCHIVE_PAGE_SIZE: '2',
      PUBLIC_API_BASE: 'http://127.0.0.1:8787',
    });
    try {
      expect(pageResult.status, pageResult.output).toBe(0);
      expect(outputExists(pageFixture, 'posts/2.html')).toBe(false);
      expect(outputExists(pageFixture, 'archive/2.html')).toBe(false);

      const index = readOutput(pageFixture, 'index.html');
      expect(index).toContain('data-post-list');
      expect(index).toContain('data-pagination="home"');
      expect(index).toContain('data-latest-limit="2"');
      expect(index).toContain('data-archive-page-size="2"');
      expect(index).toContain('data-post-slug="pinned-old"');
      expect(index).toContain('data-post-slug="hello-world"');
      expect(index).not.toContain('data-post-slug="older-z"');

      const archive = readOutput(pageFixture, 'archive.html');
      expect(archive).toContain('data-archive-list');
      expect(archive).toContain('data-pagination="archive"');
      expect(archive).toContain(articleUrl('hello-world'));
      expect(archive).toContain(articleUrl('older-z'));
      expect(archive).not.toContain(articleUrl('tie-a'));

      const manifest = JSON.parse(readOutput(pageFixture, 'data/posts.json'));
      expect(manifest.posts).toHaveLength(5);
      expect(manifest.site.apiBase).toBe('http://127.0.0.1:8787');
      expect(index).toContain('data-api-base="http://127.0.0.1:8787"');

      const sitemap = readOutput(pageFixture, 'sitemap.xml');
      expect(sitemap).not.toContain('/posts/2.html');
      expect(sitemap).not.toContain('/archive/2.html');
    } finally {
      clearAstroCaches();
      fs.rmSync(pageFixture.root, { recursive: true, force: true });
    }
  }, 20000);

  it('fails the build for invalid filename slugs and missing local images', () => {
    const badSlugFixture = createFixture({ invalidSlug: true });
    const badSlugResult = runAstroBuild(badSlugFixture);
    fs.rmSync(badSlugFixture.root, { recursive: true, force: true });
    expect(badSlugResult.status).not.toBe(0);
    expect(badSlugResult.output).toContain('slug');

    const missingImageFixture = createFixture({ missingImage: true });
    const missingImageResult = runAstroBuild(missingImageFixture);
    fs.rmSync(missingImageFixture.root, { recursive: true, force: true });
    expect(missingImageResult.status).not.toBe(0);
    expect(missingImageResult.output).toContain('not-found.svg');
  }, 20000);
});
