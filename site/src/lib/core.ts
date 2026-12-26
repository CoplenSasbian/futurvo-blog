import { z } from 'zod';
import { createHash } from 'node:crypto';

export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function isValidSlug(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length >= 1 &&
    value.length <= 80 &&
    SLUG_PATTERN.test(value)
  );
}

export const ARTICLE_HASH_LENGTH = 12;

/** Stable public article id derived from the source filename (slug). */
export function articleHash(slug: string): string {
  return createHash('sha256').update(slug, 'utf8').digest('hex').slice(0, ARTICLE_HASH_LENGTH);
}

export function articleUrl(slug: string): string {
  return `/page/${articleHash(slug)}.html`;
}

const ISO_DATE_TIME_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})$/;

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function isValidIsoDateTime(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = ISO_DATE_TIME_PATTERN.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] === undefined ? 0 : Number(match[6]);
  const timezone = match[8];

  if (month < 1 || month > 12) return false;
  if (day < 1 || day > daysInMonth(year, month)) return false;
  if (hour > 23 || minute > 59 || second > 59) return false;
  if (timezone !== 'Z') {
    const sign = timezone[0];
    const offsetHour = Number(timezone.slice(1, 3));
    const offsetMinute = Number(timezone.slice(4, 6));
    if ((sign !== '+' && sign !== '-') || offsetHour > 23 || offsetMinute > 59) return false;
  }
  return Number.isFinite(Date.parse(value));
}

export function parseDateMs(value: string): number {
  return Date.parse(value);
}

export function formatDateLabel(dateMs: number): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(dateMs));
  const values: Record<string, string> = {};
  for (const part of parts) values[part.type] = part.value;
  return `${values.year}-${values.month}-${values.day}`;
}

export function getYearShanghai(dateMs: number): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
  }).formatToParts(new Date(dateMs));
  const yearPart = parts.find((part) => part.type === 'year');
  return Number(yearPart?.value);
}

const dateField = z.preprocess(
  (value) => (value instanceof Date ? value.toISOString() : value),
  z.string().refine(isValidIsoDateTime, {
    message: 'date 必须是带时区的 ISO 8601 日期时间',
  }),
);

const tagsField = z
  .array(z.string())
  .optional()
  .default([])
  .transform((tags) => tags.map((tag) => tag.trim()))
  .pipe(
    z
      .array(z.string().min(1, 'tag 长度需为 1–30').max(30, 'tag 长度需为 1–30'))
      .refine((tags) => new Set(tags).size <= 8, { message: 'tags 最多 8 个' })
      .transform((tags) => [...new Set(tags)]),
  );

export const postFrontmatterSchema = z.object({
  title: z
    .string()
    .transform((value) => value.trim())
    .pipe(z.string().min(1, 'title 不能为空').max(120, 'title 最长 120 字符')),
  date: dateField,
  summary: z
    .string()
    .transform((value) => value.trim())
    .pipe(z.string().min(1, 'summary 不能为空').max(300, 'summary 最长 300 字符')),
  tags: tagsField,
  cover: z
    .string()
    .transform((value) => value.trim())
    .pipe(
      z
        .string()
        .min(1, 'cover 不能为空')
        .refine((value) => value.startsWith('/') && !value.startsWith('//'), {
          message: 'cover 必须是站内根路径',
        }),
    )
    .optional(),
  pinned: z.boolean().optional().default(false),
  recommend: z.number().int().min(0).max(100).optional().default(0),
});

export type PostFrontmatter = z.infer<typeof postFrontmatterSchema>;

export interface Post {
  slug: string;
  title: string;
  date: string;
  dateMs: number;
  dateLabel: string;
  summary: string;
  tags: string[];
  cover: string | null;
  pinned: boolean;
  recommend: number;
  draft: boolean;
  body: string;
}

export interface ManifestPost {
  slug: string;
  title: string;
  url: string;
  date: string;
  dateLabel: string;
  summary: string;
  tags: string[];
  cover: string | null;
  pinned: boolean;
  recommend: number;
  draft: boolean;
}

export interface ManifestSiteConfig {
  apiBase: string;
  hotLimit: number;
}

export interface Manifest {
  generatedAt: string;
  site: ManifestSiteConfig;
  posts: ManifestPost[];
}

function compareSlug(a: { slug: string }, b: { slug: string }): number {
  if (a.slug < b.slug) return -1;
  if (a.slug > b.slug) return 1;
  return 0;
}

type SortablePost = Pick<Post, 'slug' | 'dateMs' | 'pinned'>;

export function sortLatest<T extends SortablePost>(posts: readonly T[]): T[] {
  return [...posts].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    if (a.dateMs !== b.dateMs) return b.dateMs - a.dateMs;
    return compareSlug(a, b);
  });
}

export function sortByDateDesc<T extends { slug: string; dateMs: number }>(
  posts: readonly T[],
): T[] {
  return [...posts].sort((a, b) => {
    if (a.dateMs !== b.dateMs) return b.dateMs - a.dateMs;
    return compareSlug(a, b);
  });
}

export function groupArchive<T extends { slug: string; dateMs: number }>(
  posts: readonly T[],
): Array<{ year: number; posts: T[] }> {
  const sorted = sortByDateDesc(posts);
  const groups = new Map<number, T[]>();
  for (const post of sorted) {
    const year = getYearShanghai(post.dateMs);
    const group = groups.get(year);
    if (group) group.push(post);
    else groups.set(year, [post]);
  }
  return [...groups.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([year, groupPosts]) => ({ year, posts: groupPosts }));
}

export function groupByTag<T extends { slug: string; dateMs: number; tags: string[] }>(
  posts: readonly T[],
): Array<{ name: string; posts: T[] }> {
  const sorted = sortByDateDesc(posts);
  const map = new Map<string, T[]>();
  for (const post of sorted) {
    for (const tag of post.tags) {
      const group = map.get(tag);
      if (group) group.push(post);
      else map.set(tag, [post]);
    }
  }
  return [...map.entries()]
    .map(([name, tagPosts]) => ({ name, posts: tagPosts }))
    .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
}

export function getPageCount(totalItems: number, pageSize: number): number {
  const size = Math.max(1, Math.floor(pageSize));
  if (totalItems <= 0) return 1;
  return Math.max(1, Math.ceil(totalItems / size));
}

export function getPageItems<T>(items: readonly T[], page: number, pageSize: number): T[] {
  const size = Math.max(1, Math.floor(pageSize));
  const safePage = Math.max(1, Math.floor(page));
  const start = (safePage - 1) * size;
  return items.slice(start, start + size);
}

export function toManifestPost(post: Post): ManifestPost {
  return {
    slug: post.slug,
    title: post.title,
    url: articleUrl(post.slug),
    date: post.date,
    dateLabel: post.dateLabel,
    summary: post.summary,
    tags: [...post.tags],
    cover: post.cover,
    pinned: post.pinned,
    recommend: post.recommend,
    draft: post.draft,
  };
}

export function buildManifest(
  posts: readonly Post[],
  site: ManifestSiteConfig,
  generatedAt: string,
): Manifest {
  return {
    generatedAt,
    site: {
      apiBase: site.apiBase,
      hotLimit: site.hotLimit,
    },
    posts: sortLatest(posts).map(toManifestPost),
  };
}

export function extractMarkdownImageUrls(markdown: string): string[] {
  const withoutFences = markdown
    .replace(/```[\s\S]*?```/g, '')
    .replace(/`[^`]*`/g, '');
  const urls: string[] = [];
  const pattern = /!\[[^\]]*\]\(\s*([^\s)]+)(?:\s+["'][^"']*["'])?\s*\)/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(withoutFences)) !== null) {
    if (match[1]) urls.push(match[1]);
  }
  return urls;
}

export function isLocalSitePath(value: string): boolean {
  return value.startsWith('/') && !value.startsWith('//');
}

export function isExternalHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}
