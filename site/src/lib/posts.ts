import { getCollection } from 'astro:content';
import { isDevelopment } from './runtime';
import fs from 'node:fs';
import path from 'node:path';
import {
  extractMarkdownImageUrls,
  formatDateLabel,
  isValidIsoDateTime,
  isValidSlug,
  parseDateMs,
  type Post,
} from './core';

const siteRoot = process.cwd();
const contentImagesDir = process.env.BLOG_CONTENT_IMAGES_DIR
  ? path.resolve(process.env.BLOG_CONTENT_IMAGES_DIR)
  : path.resolve(siteRoot, '../content/images');
const publicDir = path.resolve(siteRoot, 'public');

function resolveWithin(baseDir: string, relativeUrlPath: string, slug: string): string {
  let decoded: string;
  try {
    decoded = decodeURIComponent(relativeUrlPath);
  } catch {
    throw new Error(`文章 ${slug} 的图片路径编码不合法: ${relativeUrlPath}`);
  }
  const candidate = path.resolve(baseDir, `.${path.sep}${decoded.replace(/^\/+/, '')}`);
  const baseWithSep = baseDir.endsWith(path.sep) ? baseDir : baseDir + path.sep;
  if (candidate !== baseDir && !candidate.startsWith(baseWithSep)) {
    throw new Error(`文章 ${slug} 的图片路径越界: ${relativeUrlPath}`);
  }
  return candidate;
}

function assertFileExists(filePath: string, displayName: string, slug: string, kind: string): void {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    throw new Error(`文章 ${slug} 的${kind}文件不存在: ${displayName}`);
  }
}

function validateCover(cover: string | undefined, slug: string): string | null {
  if (!cover) return null;
  if (cover.startsWith('/images/')) {
    const relative = cover.slice('/images/'.length);
    const filePath = resolveWithin(contentImagesDir, relative, slug);
    assertFileExists(filePath, cover, slug, ' cover ');
    return cover;
  }
  if (cover.startsWith('/')) {
    const relative = cover.slice(1);
    const filePath = resolveWithin(publicDir, relative, slug);
    assertFileExists(filePath, cover, slug, ' cover ');
    return cover;
  }
  throw new Error(`文章 ${slug} 的 cover 必须是站内根路径: ${cover}`);
}

function validateMarkdownImages(markdown: string, slug: string): void {
  for (const imageUrl of extractMarkdownImageUrls(markdown)) {
    const cleanUrl = imageUrl.split(/[?#]/)[0] ?? imageUrl;
    if (/^https?:\/\//i.test(cleanUrl)) continue;
    if (/^data:/i.test(cleanUrl)) {
      throw new Error(`文章 ${slug} 的图片不允许使用 data: 协议: ${imageUrl}`);
    }
    if (cleanUrl.startsWith('/images/')) {
      const relative = cleanUrl.slice('/images/'.length);
      const filePath = resolveWithin(contentImagesDir, relative, slug);
      assertFileExists(filePath, imageUrl, slug, '图片');
      continue;
    }
    if (cleanUrl.startsWith('/')) {
      const relative = cleanUrl.slice(1);
      const filePath = resolveWithin(publicDir, relative, slug);
      assertFileExists(filePath, imageUrl, slug, '图片');
      continue;
    }
    throw new Error(`文章 ${slug} 的图片必须使用根路径（/images/...）: ${imageUrl}`);
  }
}

function readRawFrontmatterDate(filePath: unknown, slug: string): string | null {
  if (typeof filePath !== 'string' || filePath.length === 0) return null;
  let source: string;
  try {
    source = fs.readFileSync(path.resolve(process.cwd(), filePath), 'utf8');
  } catch {
    return null;
  }
  const frontmatterMatch = /^(?:﻿)?---\s*\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(source);
  if (!frontmatterMatch) return null;
  const dateMatch = /^date:\s*(.+?)\s*$/m.exec(frontmatterMatch[1] ?? '');
  if (!dateMatch) return null;
  let raw = (dateMatch[1] ?? '').trim();
  if (
    raw.length >= 2 &&
    ((raw.startsWith('"') && raw.endsWith('"')) ||
      (raw.startsWith("'") && raw.endsWith("'")))
  ) {
    raw = raw.slice(1, -1);
  }
  if (!isValidIsoDateTime(raw)) {
    throw new Error(`文章 ${slug} 的 date 必须是带时区的 ISO 8601 日期时间: ${raw}`);
  }
  return raw;
}

export async function loadAllPosts(): Promise<Post[]> {
  const [publishedEntries, draftEntries] = await Promise.all([
    getCollection('posts'),
    getCollection('drafts'),
  ]);
  const sources = [
    ...publishedEntries.map((entry) => ({ entry, draft: false })),
    ...draftEntries.map((entry) => ({ entry, draft: true })),
  ];
  const posts: Post[] = [];
  for (const { entry, draft } of sources) {
    if (!isValidSlug(entry.id)) {
      throw new Error(
        `文章文件名 slug 不合法: ${entry.id}（必须匹配 ^[a-z0-9]+(?:-[a-z0-9]+)*$ 且长度 1–80）`,
      );
    }
    const data = entry.data as {
      title: string;
      date: string;
      summary: string;
      tags: string[];
      cover?: string;
      pinned: boolean;
      recommend: number;
    };
    const body = entry.body ?? '';
    const cover = validateCover(data.cover, entry.id);
    validateMarkdownImages(body, entry.id);
    const rawDate = readRawFrontmatterDate(
      (entry as { filePath?: string }).filePath,
      entry.id,
    );
    const date = rawDate ?? data.date;
    const dateMs = parseDateMs(date);
    posts.push({
      slug: entry.id,
      title: data.title,
      date,
      dateMs,
      dateLabel: formatDateLabel(dateMs),
      summary: data.summary,
      tags: data.tags,
      cover,
      pinned: data.pinned,
      recommend: data.recommend,
      draft,
      body,
    });
  }
  return posts;
}

export async function loadPublishedPosts(): Promise<Post[]> {
  const posts = await loadAllPosts();
  return posts.filter((post) => !post.draft);
}

export async function loadVisiblePosts(): Promise<Post[]> {
  const posts = await loadAllPosts();
  return isDevelopment ? posts : posts.filter((post) => !post.draft);
}
