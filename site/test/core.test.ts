import { describe, expect, it } from 'vitest';
import {
  buildManifest,
  extractMarkdownImageUrls,
  formatDateLabel,
  getPageCount,
  getPageItems,
  getYearShanghai,
  groupArchive,
  groupByTag,
  isValidIsoDateTime,
  isValidSlug,
  postFrontmatterSchema,
  sortByDateDesc,
  sortLatest,
  type Post,
} from '../src/lib/core';

function makePost(overrides: Partial<Post>): Post {
  const date = overrides.date ?? '2026-12-22T12:00:00+08:00';
  const dateMs = overrides.dateMs ?? Date.parse(date);
  return {
    slug: 'post',
    title: '标题',
    date,
    dateMs,
    dateLabel: formatDateLabel(dateMs),
    summary: '摘要',
    tags: [],
    cover: null,
    pinned: false,
    draft: false,
    body: '',
    ...overrides,
  };
}

describe('slug validation', () => {
  it('accepts valid slugs and rejects invalid ones', () => {
    expect(isValidSlug('hello-world')).toBe(true);
    expect(isValidSlug('a')).toBe(true);
    expect(isValidSlug('a'.repeat(80))).toBe(true);
    for (const bad of ['', 'Hello', 'hello_world', 'hello world', '-hello', 'hello-', 'a--b', 'a/b', 'a.b', 'a'.repeat(81)]) {
      expect(isValidSlug(bad)).toBe(false);
    }
  });
});

describe('frontmatter schema', () => {
  const valid = {
    title: '  文章标题  ',
    date: '2026-12-22T19:30:00+08:00',
    summary: '  摘要内容  ',
    tags: [' 工具 ', '公告', '工具'],
    cover: '/images/cover.webp',
    draft: false,
    pinned: true,
    unknownField: 'ignored',
  };

  it('normalizes fields, dedupes tags, ignores unknown keys and applies defaults', () => {
    const parsed = postFrontmatterSchema.parse(valid);
    expect(parsed.title).toBe('文章标题');
    expect(parsed.summary).toBe('摘要内容');
    expect(parsed.tags).toEqual(['工具', '公告']);
    expect(parsed.draft).toBe(false);
    expect(parsed.pinned).toBe(true);
    expect((parsed as Record<string, unknown>).unknownField).toBeUndefined();

    const defaults = postFrontmatterSchema.parse({
      title: 'T',
      date: '2026-12-22T19:30:00Z',
      summary: 'S',
    });
    expect(defaults.tags).toEqual([]);
    expect(defaults.draft).toBe(false);
    expect(defaults.pinned).toBe(false);
    expect(defaults.cover).toBeUndefined();
  });

  it('rejects missing or invalid required fields', () => {
    expect(() => postFrontmatterSchema.parse({ ...valid, title: '   ' })).toThrow();
    expect(() => postFrontmatterSchema.parse({ ...valid, title: 'x'.repeat(121) })).toThrow();
    expect(() => postFrontmatterSchema.parse({ ...valid, summary: '' })).toThrow();
    expect(() => postFrontmatterSchema.parse({ ...valid, summary: 'x'.repeat(301) })).toThrow();
    expect(() => postFrontmatterSchema.parse({ ...valid, title: undefined })).toThrow();
    expect(() => postFrontmatterSchema.parse({ ...valid, date: undefined })).toThrow();
    expect(() => postFrontmatterSchema.parse({ ...valid, summary: undefined })).toThrow();
  });

  it('validates dates with timezone and real calendar values', () => {
    for (const good of [
      '2026-12-22T19:30:00+08:00',
      '2026-12-22T11:30:00Z',
      '2026-12-22T19:30:00.123+08:00',
      '2024-02-29T00:00:00+08:00',
    ]) {
      expect(isValidIsoDateTime(good)).toBe(true);
    }
    for (const bad of [
      '2026-12-22',
      '2026-12-22 19:30:00',
      '2026-12-22T19:30:00',
      '2026-13-22T19:30:00+08:00',
      '2026-02-30T19:30:00+08:00',
      '2025-02-29T19:30:00+08:00',
      '2026-12-22T24:00:00+08:00',
      '2026-12-22T19:60:00+08:00',
      'not-a-date',
      '',
    ]) {
      expect(isValidIsoDateTime(bad)).toBe(false);
      expect(() => postFrontmatterSchema.parse({ ...valid, date: bad })).toThrow();
    }
  });

  it('validates tags and cover constraints', () => {
    expect(() => postFrontmatterSchema.parse({ ...valid, tags: Array.from({ length: 9 }, (_, i) => `tag-${i}`) })).toThrow();
    expect(() => postFrontmatterSchema.parse({ ...valid, tags: [''] })).toThrow();
    expect(() => postFrontmatterSchema.parse({ ...valid, tags: ['x'.repeat(31)] })).toThrow();
    expect(() => postFrontmatterSchema.parse({ ...valid, tags: ['a'] })).not.toThrow();
    expect(() => postFrontmatterSchema.parse({ ...valid, cover: 'https://example.com/x.png' })).toThrow();
    expect(() => postFrontmatterSchema.parse({ ...valid, cover: '//example.com/x.png' })).toThrow();
    expect(() => postFrontmatterSchema.parse({ ...valid, draft: 'yes' })).toThrow();
    expect(() => postFrontmatterSchema.parse({ ...valid, pinned: 1 })).toThrow();
  });
});

describe('date helpers', () => {
  it('formats labels and years in Asia/Shanghai', () => {
    const ms = Date.parse('2025-12-31T16:30:00Z');
    expect(formatDateLabel(ms)).toBe('2026-01-01');
    expect(getYearShanghai(ms)).toBe(2026);
    expect(formatDateLabel(Date.parse('2026-12-22T19:30:00+08:00'))).toBe('2026-12-22');
  });
});

describe('sorting and grouping', () => {
  const posts = [
    makePost({ slug: 'alpha', date: '2026-12-22T04:00:00Z', dateMs: Date.parse('2026-12-22T04:00:00Z') }),
    makePost({ slug: 'bravo', date: '2026-12-22T12:00:00+08:00', dateMs: Date.parse('2026-12-22T12:00:00+08:00') }),
    makePost({ slug: 'charlie', date: '2026-12-22T12:00:00+08:00', dateMs: Date.parse('2026-12-22T12:00:00+08:00') }),
    makePost({ slug: 'pinned-old', date: '2025-01-01T00:00:00Z', dateMs: Date.parse('2025-01-01T00:00:00Z'), pinned: true }),
    makePost({ slug: 'pinned-new', date: '2026-01-01T00:00:00Z', dateMs: Date.parse('2026-01-01T00:00:00Z'), pinned: true }),
  ];

  it('sorts latest with pinned first, date desc, slug asc', () => {
    expect(sortLatest(posts).map((post) => post.slug)).toEqual([
      'pinned-new',
      'pinned-old',
      'alpha',
      'bravo',
      'charlie',
    ]);
  });

  it('sorts by date desc ignoring pinned and ties by slug asc', () => {
    expect(sortByDateDesc(posts).map((post) => post.slug)).toEqual([
      'alpha',
      'bravo',
      'charlie',
      'pinned-new',
      'pinned-old',
    ]);
  });

  it('groups archive by year descending and posts date desc', () => {
    const groups = groupArchive([
      ...posts,
      makePost({ slug: 'old', date: '2024-06-01T00:00:00+08:00', dateMs: Date.parse('2024-06-01T00:00:00+08:00') }),
    ]);
    expect(groups.map((group) => group.year)).toEqual([2026, 2025, 2024]);
    expect(groups[0]?.posts.map((post) => post.slug)).toEqual([
      'alpha',
      'bravo',
      'charlie',
      'pinned-new',
    ]);
  });

  it('groups tags sorted by name with posts date desc', () => {
    const groups = groupByTag([
      makePost({ slug: 'a', date: '2026-01-01T00:00:00Z', dateMs: Date.parse('2026-01-01T00:00:00Z'), tags: ['Zeta', 'Alpha'] }),
      makePost({ slug: 'b', date: '2026-02-01T00:00:00Z', dateMs: Date.parse('2026-02-01T00:00:00Z'), tags: ['Alpha'] }),
    ]);
    expect(groups.map((group) => group.name)).toEqual(['Alpha', 'Zeta']);
    expect(groups[0]?.posts.map((post) => post.slug)).toEqual(['b', 'a']);
  });
});

describe('manifest', () => {
  it('builds the fixed manifest shape sorted by latest', () => {
    const posts = [
      makePost({
        slug: 'hello-world',
        title: '示例文章',
        date: '2026-12-22T19:30:00+08:00',
        dateMs: Date.parse('2026-12-22T19:30:00+08:00'),
        summary: '文章摘要',
        tags: ['公告'],
        cover: null,
        pinned: false,
      }),
      makePost({
        slug: 'older',
        date: '2026-01-01T00:00:00Z',
        dateMs: Date.parse('2026-01-01T00:00:00Z'),
        cover: '/images/cover.webp',
      }),
    ];
    const manifest = buildManifest(
      posts,
      {
        title: '蜉蝣',
        description: 'Futurvo 的技术与项目记录',
        url: 'https://blog.example.com',
        apiBase: '',
        hotLimit: 5,
      },
      '2026-12-22T12:00:00.000Z',
    );
    expect(manifest).toEqual({
      generatedAt: '2026-12-22T12:00:00.000Z',
      site: {
        title: '蜉蝣',
        description: 'Futurvo 的技术与项目记录',
        url: 'https://blog.example.com',
        apiBase: '',
        hotLimit: 5,
      },
      posts: [
        {
          slug: 'hello-world',
          title: '示例文章',
          url: '/page/hello-world.html',
          date: '2026-12-22T19:30:00+08:00',
          dateLabel: '2026-12-22',
          summary: '文章摘要',
          tags: ['公告'],
          cover: null,
          pinned: false,
        },
        {
          slug: 'older',
          title: '标题',
          url: '/page/older.html',
          date: '2026-01-01T00:00:00Z',
          dateLabel: '2026-01-01',
          summary: '摘要',
          tags: [],
          cover: '/images/cover.webp',
          pinned: false,
        },
      ],
    });
  });
});

describe('pagination', () => {
  it('slices items for each page', () => {
    expect(getPageCount(0, 10)).toBe(1);
    expect(getPageCount(10, 10)).toBe(1);
    expect(getPageCount(11, 10)).toBe(2);
    expect(getPageCount(21, 10)).toBe(3);
    expect(getPageItems([1, 2, 3, 4, 5], 2, 2)).toEqual([3, 4]);
    expect(getPageItems([1, 2, 3, 4, 5], 3, 2)).toEqual([5]);
    expect(getPageItems([1, 2, 3, 4, 5], 1, 2)).toEqual([1, 2]);
  });
});

describe('markdown image extraction', () => {
  it('extracts root and title image urls while ignoring code blocks', () => {
    const markdown = [
      '![a](/images/a.svg)',
      '![b](/images/b.svg "title")',
      '`![c](/images/code.svg)`',
      '```md',
      '![d](/images/fenced.svg)',
      '```',
      '![e](https://example.com/e.png)',
    ].join('\n');
    expect(extractMarkdownImageUrls(markdown)).toEqual([
      '/images/a.svg',
      '/images/b.svg',
      'https://example.com/e.png',
    ]);
  });
});
