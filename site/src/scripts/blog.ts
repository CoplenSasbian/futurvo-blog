import { initCodeCopyButtons } from './code-copy';
import { initBackToTop, initHeaderAutoHide, initHeadingAnchors, initThemeToggle, initUnderlineLayoutTracking } from './ui';

export {};

type HotItem = { slug: string; views: number };
type TagItem = { name: string; views: number };
type SiteInfo = { title: string; description: string; author: string; url: string };

interface OverviewData {
  views: Record<string, number>;
  hot: HotItem[];
  tags: TagItem[] | null;
}

interface ManifestPost {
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

type SortMode = 'latest' | 'hot' | 'recommend';

declare global {
  interface Window {
    __futurvoBlogScriptInitialized?: boolean;
  }
}

const REQUEST_TIMEOUT_MS = 6000;
const API_CACHE_TTL_MS = 60_000;
const API_CACHE_PREFIX = 'futurvo-blog:api-cache:v1:';
const STATE_CACHE_TTL_MS = 120_000;
const SITE_CACHE_TTL_MS = 5 * 60_000;
const SITE_CACHE_STORAGE_KEY = `${API_CACHE_PREFIX}site-info`;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value) && value >= 0;
}

function parseViewsObject(value: unknown): Record<string, number> | null {
  if (!isPlainObject(value)) return null;
  const result: Record<string, number> = {};
  for (const [key, raw] of Object.entries(value)) {
    if (!isNonNegativeInteger(raw)) return null;
    result[key] = raw;
  }
  return result;
}

function parseHotArray(value: unknown): HotItem[] | null {
  if (!Array.isArray(value)) return null;
  const result: HotItem[] = [];
  for (const item of value) {
    if (!isPlainObject(item)) return null;
    if (typeof item.slug !== 'string' || item.slug.length === 0) return null;
    if (!isNonNegativeInteger(item.views)) return null;
    result.push({ slug: item.slug, views: item.views });
  }
  return result;
}

function parseOverview(payload: unknown): OverviewData | null {
  if (!isPlainObject(payload)) return null;
  const views = parseViewsObject(payload.views);
  const hot = parseHotArray(payload.hot);
  if (!views || !hot) return null;
  const tags = payload.tags === undefined ? null : parseTagArray(payload.tags);
  if (payload.tags !== undefined && !tags) return null;
  return { views, hot, tags };
}

function parseTagArray(value: unknown): TagItem[] | null {
  if (!Array.isArray(value)) return null;
  const result: TagItem[] = [];
  for (const item of value) {
    if (!isPlainObject(item)) return null;
    if (typeof item.name !== 'string' || item.name.length === 0) return null;
    if (!isNonNegativeInteger(item.views)) return null;
    result.push({ name: item.name, views: item.views });
  }
  return result;
}

function parsePostedViews(
  payload: unknown,
): { views: number; hot: HotItem[]; tags: TagItem[] | null; site: SiteInfo | null } | null {
  if (!isPlainObject(payload)) return null;
  if (!isNonNegativeInteger(payload.views)) return null;
  const hot = parseHotArray(payload.hot);
  if (!hot) return null;
  const tags = payload.tags === undefined ? null : parseTagArray(payload.tags);
  if (payload.tags !== undefined && !tags) return null;
  const site = payload.site === undefined ? null : parseSiteValue(payload.site);
  if (payload.site !== undefined && !site) return null;
  return { views: payload.views, hot, tags, site };
}

function parseSiteValue(value: unknown): SiteInfo | null {
  if (!isPlainObject(value)) return null;
  if (
    typeof value.title !== 'string' ||
    typeof value.description !== 'string' ||
    typeof value.author !== 'string' ||
    typeof value.url !== 'string'
  ) {
    return null;
  }
  return { title: value.title, description: value.description, author: value.author, url: value.url };
}

function parseSitePayload(payload: unknown): SiteInfo | null {
  if (!isPlainObject(payload)) return null;
  return parseSiteValue(payload.site);
}

function parseStatePayload(
  payload: unknown,
): { site: SiteInfo; overview: OverviewData | null } | null {
  const site = parseSitePayload(payload);
  if (!site || !isPlainObject(payload)) return null;
  const hasOverview = 'views' in payload || 'hot' in payload || 'tags' in payload;
  if (!hasOverview) return { site, overview: null };
  const overview = parseOverview(payload);
  if (!overview) return null;
  return { site, overview };
}

const VISITOR_FP_KEY = 'futurvo-blog:visitor-fp:v1';

function hashFingerprint(value: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < value.length; i += 1) {
    const ch = value.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const hex = (value: number) => (value >>> 0).toString(16).padStart(8, '0');
  return hex(h1) + hex(h2);
}

function computeVisitorFingerprint(): string {
  try {
    const cached = window.localStorage.getItem(VISITOR_FP_KEY);
    if (cached && /^[a-f0-9]{16,64}$/.test(cached)) return cached;
  } catch {
    // localStorage 不可用时继续计算
  }
  const nav = navigator as Navigator & { deviceMemory?: number };
  let canvasSignature = '';
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 280;
    canvas.height = 60;
    const context = canvas.getContext('2d');
    if (context) {
      context.textBaseline = 'top';
      context.font = '16px Arial';
      context.fillStyle = '#f60';
      context.fillRect(0, 0, 280, 60);
      context.fillStyle = '#069';
      context.fillText('visitor-fingerprint', 8, 12);
      canvasSignature = canvas.toDataURL();
    }
  } catch {
    canvasSignature = '';
  }
  let timezone = '';
  try {
    timezone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';
  } catch {
    timezone = '';
  }
  const parts = [
    navigator.userAgent,
    navigator.language,
    (navigator.languages ?? []).join(','),
    nav.platform ?? '',
    String(nav.hardwareConcurrency ?? ''),
    String(nav.deviceMemory ?? ''),
    `${screen.width}x${screen.height}x${screen.colorDepth}`,
    String(window.devicePixelRatio ?? ''),
    timezone,
    String(new Date().getTimezoneOffset()),
    canvasSignature,
  ];
  const fingerprint = hashFingerprint(parts.join('|'));
  try {
    window.localStorage.setItem(VISITOR_FP_KEY, fingerprint);
  } catch {
    // 忽略存储异常
  }
  return fingerprint;
}

function parseManifest(payload: unknown): Map<string, ManifestPost> | null {
  if (!isPlainObject(payload) || !Array.isArray(payload.posts)) return null;
  const map = new Map<string, ManifestPost>();
  for (const item of payload.posts) {
    if (!isPlainObject(item)) continue;
    if (typeof item.slug !== 'string' || typeof item.title !== 'string') continue;
    if (typeof item.url !== 'string' || typeof item.dateLabel !== 'string') continue;
    if (!Array.isArray(item.tags) || typeof item.pinned !== 'boolean') continue;
    map.set(item.slug, {
      slug: item.slug,
      title: item.title,
      url: item.url,
      date: typeof item.date === 'string' ? item.date : '',
      dateLabel: item.dateLabel,
      summary: typeof item.summary === 'string' ? item.summary : '',
      tags: item.tags.filter((tag): tag is string => typeof tag === 'string'),
      cover: typeof item.cover === 'string' ? item.cover : null,
      pinned: item.pinned,
      recommend: typeof item.recommend === 'number' && Number.isInteger(item.recommend) ? item.recommend : 0,
      draft: item.draft === true,
    });
  }
  return map;
}

function parsePositiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) return fallback;
  return parsed;
}

function main(): void {
  if (window.__futurvoBlogScriptInitialized) return;
  window.__futurvoBlogScriptInitialized = true;
  initCodeCopyButtons();
  initThemeToggle();
  initBackToTop();
  initHeaderAutoHide();
  if (document.body.dataset.page === 'article' || document.body.dataset.page === 'about') {
    initHeadingAnchors();
  }
  initUnderlineLayoutTracking();

  const body = document.body;
  const apiBase = (body.dataset.apiBase ?? '').replace(/\/+$/, '');
  const hotLimit = parsePositiveInt(body.dataset.hotLimit, 5);
  const tagLimit = parsePositiveInt(body.dataset.tagLimit, 8);
  const latestLimit = parsePositiveInt(body.dataset.latestLimit, 10);
  const archivePageSize = parsePositiveInt(body.dataset.archivePageSize, 10);
  const page = body.dataset.page ?? '';
  const articleSlug = body.dataset.slug ?? '';
  let loadedSiteInfo: SiteInfo | null = null;

  async function fetchWithTimeout(input: string, init: RequestInit = {}): Promise<Response> {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      return await fetch(input, { ...init, signal: controller.signal });
    } finally {
      window.clearTimeout(timer);
    }
  }

  // 客户端本地缓存：GET 动态接口在 TTL 内复用，请求失败时回退到过期缓存。
  const memoryApiCache = new Map<string, { expiresAt: number; data: unknown }>();
  const inflightApiRequests = new Map<string, Promise<unknown>>();

  function readCachedApi(key: string): { data: unknown; fresh: boolean } | null {
    const memory = memoryApiCache.get(key);
    if (memory) return { data: memory.data, fresh: Date.now() < memory.expiresAt };
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) return null;
      const parsed: unknown = JSON.parse(raw);
      if (!isPlainObject(parsed) || !('data' in parsed) || typeof parsed.expiresAt !== 'number') {
        return null;
      }
      return { data: parsed.data, fresh: Date.now() < parsed.expiresAt };
    } catch {
      return null;
    }
  }

  function writeCachedApi(key: string, data: unknown, ttlMs = API_CACHE_TTL_MS): void {
    const entry = { expiresAt: Date.now() + ttlMs, data };
    memoryApiCache.set(key, entry);
    try {
      window.localStorage.setItem(key, JSON.stringify(entry));
    } catch {
      // localStorage 不可用时仅使用内存缓存
    }
  }

  function clearApiCache(): void {
    memoryApiCache.clear();
    try {
      const keys: string[] = [];
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const key = window.localStorage.key(i);
        if (key && key.startsWith(API_CACHE_PREFIX)) keys.push(key);
      }
      for (const key of keys) window.localStorage.removeItem(key);
    } catch {
      // ignore storage errors
    }
  }

  async function fetchApiJson(path: string, init: RequestInit = {}): Promise<unknown> {
    const url = `${apiBase}${path}`;
    const method = (init.method ?? 'GET').toUpperCase();
    if (method !== 'GET') {
      const response = await fetchWithTimeout(url, init);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data: unknown = await response.json();
      // 阅读量等写操作成功后清掉本地缓存，下一次读取拿到最新数据
      clearApiCache();
      return data;
    }
    const cacheKey = `${API_CACHE_PREFIX}${url}`;
    const cacheTtlMs = path.startsWith('/api/v1/state') ? STATE_CACHE_TTL_MS : API_CACHE_TTL_MS;
    const cached = readCachedApi(cacheKey);
    if (cached && cached.fresh) return cached.data;
    const pending = inflightApiRequests.get(cacheKey);
    if (pending) return pending;
    const request = (async () => {
      try {
        const response = await fetchWithTimeout(url, init);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data: unknown = await response.json();
        writeCachedApi(cacheKey, data, cacheTtlMs);
        return data;
      } catch (error) {
        if (cached) return cached.data;
        throw error;
      } finally {
        inflightApiRequests.delete(cacheKey);
      }
    })();
    inflightApiRequests.set(cacheKey, request);
    return request;
  }

  let visitTracked = false;
  function trackVisit(): void {
    if (visitTracked) return;
    visitTracked = true;
    try {
      const fingerprint = computeVisitorFingerprint();
      const path = window.location.pathname.slice(0, 200);
      void fetch(`${apiBase}/api/v1/visit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fingerprint, path }),
        keepalive: true,
      }).catch(() => undefined);
    } catch {
      // 统计失败不影响页面
    }
  }

  async function loadManifest(): Promise<Map<string, ManifestPost> | null> {
    try {
      const response = await fetchWithTimeout('/data/posts.json');
      if (!response.ok) return null;
      return parseManifest(await response.json());
    } catch {
      return null;
    }
  }

  function siteBaseUrl(): string {
    const url = loadedSiteInfo?.url?.trim();
    return (url || window.location.origin).replace(/\/+$/, '');
  }

  function desiredDocumentTitle(): string {
    const pageTitle = document.body.dataset.pageTitle ?? '';
    const siteTitle = loadedSiteInfo?.title ?? '';
    if (pageTitle && siteTitle) return `${pageTitle} | ${siteTitle}`;
    return pageTitle || siteTitle || 'Blog';
  }

  function applySiteInfo(): void {
    const info = loadedSiteInfo;
    if (!info) return;
    const title = desiredDocumentTitle();
    document.title = title;
    document.querySelectorAll<HTMLElement>('[data-site-title]').forEach((element) => {
      element.textContent = info.title;
    });
    document.querySelectorAll<HTMLElement>('[data-site-description]').forEach((element) => {
      element.textContent = info.description;
    });
    document.querySelectorAll<HTMLElement>('[data-site-author]').forEach((element) => {
      element.textContent = info.author;
    });
    document.querySelectorAll<HTMLMetaElement>('meta[data-default-description="true"]').forEach((element) => {
      element.content = info.description;
    });
    const siteName = document.querySelector<HTMLMetaElement>('meta[property="og:site_name"]');
    if (siteName) siteName.content = info.title;
    document
      .querySelectorAll<HTMLMetaElement>('meta[property="og:title"], meta[name="twitter:title"]')
      .forEach((element) => {
        element.content = title;
      });
    const rssLink = document.querySelector<HTMLLinkElement>('link[data-rss-link]');
    if (rssLink) rssLink.title = info.title;
    updatePageMeta();
  }

  function readCachedSite(): { info: SiteInfo; fresh: boolean } | null {
    const cached = readCachedApi(SITE_CACHE_STORAGE_KEY);
    if (!cached) return null;
    const info = parseSitePayload(cached.data);
    if (!info) return null;
    return { info, fresh: cached.fresh };
  }

  function rememberSiteInfo(info: SiteInfo): void {
    writeCachedApi(SITE_CACHE_STORAGE_KEY, { site: info }, SITE_CACHE_TTL_MS);
  }

  async function loadAppState(
    overviewQuery?: string,
  ): Promise<{ site: SiteInfo; overview: OverviewData | null } | null> {
    try {
      const path = overviewQuery ? `/api/v1/state?${overviewQuery}` : '/api/v1/state';
      const payload = await fetchApiJson(path);
      const state = parseStatePayload(payload);
      if (!state) return null;
      loadedSiteInfo = state.site;
      rememberSiteInfo(state.site);
      applySiteInfo();
      return state;
    } catch {
      return null;
    }
  }

  async function initSiteInfo(): Promise<void> {
    const cached = readCachedSite();
    if (cached) {
      loadedSiteInfo = cached.info;
      applySiteInfo();
      if (cached.fresh) return;
    }
    await loadAppState();
  }

  function updateViewElements(slug: string, value: number): void {
    document.querySelectorAll<HTMLElement>('[data-view-count]').forEach((element) => {
      if (element.dataset.viewCount === slug) element.textContent = String(value);
    });
  }

  function renderHot(
    hot: HotItem[] | null,
    manifest: Map<string, ManifestPost> | null,
    failed: boolean,
  ): void {
    const section = document.querySelector<HTMLElement>('[data-hot-section]');
    if (!section) return;
    const statusElement = section.querySelector<HTMLElement>('[data-hot-status]');
    const listElement = section.querySelector<HTMLElement>('[data-hot-list]');
    if (!statusElement || !listElement) return;

    listElement.replaceChildren();
    if (failed || !manifest || !hot) {
      statusElement.textContent = '热点文章暂时无法加载';
      statusElement.hidden = false;
      listElement.hidden = true;
      return;
    }

    const visibleItems = hot
      .filter((item) => manifest.has(item.slug))
      .slice(0, hotLimit);

    if (visibleItems.length === 0) {
      statusElement.textContent = '暂无阅读数据';
      statusElement.hidden = false;
      listElement.hidden = true;
      return;
    }

    statusElement.hidden = true;
    listElement.hidden = false;

    visibleItems.forEach((item, index) => {
      const metadata = manifest.get(item.slug);
      if (!metadata) return;
      const listItem = document.createElement('li');
      listItem.className = 'hot-item';

      const rank = document.createElement('span');
      rank.className = 'hot-rank';
      rank.textContent = String(index + 1);

      const link = document.createElement('a');
      link.className = 'hot-link';
      link.href = metadata.url || `/page/${metadata.slug}.html`;
      link.textContent = metadata.title;

      const meta = document.createElement('span');
      meta.className = 'hot-meta';
      meta.textContent = `${metadata.dateLabel} · ${item.views} 次阅读`;

      listItem.append(rank, link, meta);
      listElement.append(listItem);
    });
  }

  function recommendedTags(manifest: Map<string, ManifestPost>): TagItem[] {
    const counts = new Map<string, number>();
    for (const post of manifest.values()) {
      for (const tag of post.tags) {
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN'))
      .slice(0, tagLimit)
      .map(([name, views]) => ({ name, views }));
  }

  function renderTags(
    tags: TagItem[] | null,
    manifest: Map<string, ManifestPost> | null,
    failed: boolean,
  ): void {
    const section = document.querySelector<HTMLElement>('[data-tags-section]');
    if (!section) return;
    const headingElement = section.querySelector<HTMLElement>('[data-tags-heading]');
    const statusElement = section.querySelector<HTMLElement>('[data-tags-status]');
    const listElement = section.querySelector<HTMLElement>('[data-tags-list]');
    if (!statusElement || !listElement) return;

    listElement.replaceChildren();
    if (!manifest) {
      statusElement.textContent = '标签暂时无法加载';
      statusElement.hidden = false;
      listElement.hidden = true;
      return;
    }

    const knownTags = new Set<string>();
    for (const post of manifest.values()) {
      for (const tag of post.tags) knownTags.add(tag);
    }
    const hotTags = (tags ?? []).filter((item) => knownTags.has(item.name)).slice(0, tagLimit);
    const isFallback = failed || hotTags.length === 0;
    const visibleItems = isFallback ? recommendedTags(manifest) : hotTags;

    if (headingElement) headingElement.textContent = isFallback ? '推荐标签' : '热门标签';
    if (visibleItems.length === 0) {
      statusElement.textContent = '暂无标签';
      statusElement.hidden = false;
      listElement.hidden = true;
      return;
    }

    statusElement.hidden = true;
    listElement.hidden = false;
    for (const item of visibleItems) {
      const listItem = document.createElement('li');
      const link = document.createElement('a');
      link.className = 'hot-tag-link';
      link.href = '/tags.html';
      const name = document.createElement('span');
      name.textContent = item.name;
      const count = document.createElement('span');
      count.className = 'hot-tag-count';
      count.textContent = isFallback ? `${item.views} 篇` : String(item.views);
      link.append(name, count);
      listItem.append(link);
      listElement.append(listItem);
    }
  }

  function readRequestedPage(): number {
    const raw = new URLSearchParams(window.location.search).get('page');
    if (!raw || !/^\d+$/.test(raw)) return 1;
    const parsed = Number(raw);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : 1;
  }

  function paginationHref(pageNumber: number): string {
    const pathname = window.location.pathname;
    return pageNumber <= 1 ? pathname : `${pathname}?page=${pageNumber}`;
  }

  function updatePageMeta(): void {
    const canonicalPath = document.body.dataset.canonicalPath ?? '';
    if (!canonicalPath) return;
    const rawPage = new URLSearchParams(window.location.search).get('page');
    const pageNumber = rawPage && /^\d+$/.test(rawPage) ? Number(rawPage) : 1;
    const path = pageNumber > 1 ? `${canonicalPath}?page=${pageNumber}` : canonicalPath;
    let href: string;
    try {
      href = new URL(path, `${siteBaseUrl()}/`).href;
    } catch {
      return;
    }
    const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (canonical) canonical.href = href;
    const ogUrl = document.querySelector<HTMLMetaElement>('meta[property="og:url"]');
    if (ogUrl) ogUrl.content = href;
  }

  function renderPagination(
    variant: 'home' | 'archive',
    currentPage: number,
    totalPages: number,
  ): void {
    const nav = document.querySelector<HTMLElement>(`[data-pagination="${variant}"]`);
    if (!nav) return;
    nav.replaceChildren();
    if (totalPages <= 1) {
      nav.hidden = true;
      return;
    }
    nav.hidden = false;

    if (currentPage > 1) {
      const prev = document.createElement('a');
      prev.className = 'pagination-link';
      prev.href = paginationHref(currentPage - 1);
      prev.rel = 'prev';
      prev.textContent = '上一页';
      nav.append(prev);
    } else {
      const prev = document.createElement('span');
      prev.className = 'pagination-link is-disabled';
      prev.setAttribute('aria-disabled', 'true');
      prev.textContent = '上一页';
      nav.append(prev);
    }

    const status = document.createElement('span');
    status.className = 'pagination-status';
    status.textContent = `第 ${currentPage} / ${totalPages} 页`;
    nav.append(status);

    if (currentPage < totalPages) {
      const next = document.createElement('a');
      next.className = 'pagination-link';
      next.href = paginationHref(currentPage + 1);
      next.rel = 'next';
      next.textContent = '下一页';
      nav.append(next);
    } else {
      const next = document.createElement('span');
      next.className = 'pagination-link is-disabled';
      next.setAttribute('aria-disabled', 'true');
      next.textContent = '下一页';
      nav.append(next);
    }
  }

  function postHref(post: ManifestPost): string {
    return post.url.startsWith('/page/') ? post.url : `/page/${post.slug}.html`;
  }

  function createPostCard(post: ManifestPost): HTMLElement {
    const article = document.createElement('article');
    article.className = `post-card${post.cover ? ' has-cover' : ''}`;
    article.dataset.postSlug = post.slug;

    const cardBody = document.createElement('div');
    cardBody.className = 'post-card-body';

    const header = document.createElement('div');
    header.className = 'post-card-header';

    const title = document.createElement('h2');
    title.className = 'post-card-title';
    const link = document.createElement('a');
    link.href = postHref(post);
    link.textContent = post.title;
    title.append(link);
    header.append(title);

    if (post.pinned) {
      const badge = document.createElement('span');
      badge.className = 'badge';
      badge.textContent = '置顶';
      header.append(badge);
    }
    if (import.meta.env.DEV && post.draft) {
      const badge = document.createElement('span');
      badge.className = 'badge';
      badge.textContent = '草稿';
      header.append(badge);
    }

    const meta = document.createElement('p');
    meta.className = 'post-card-meta';
    const time = document.createElement('time');
    time.dateTime = post.date;
    time.textContent = post.dateLabel;
    const views = document.createElement('span');
    views.append(document.createTextNode('· 阅读量 '));
    const viewCount = document.createElement('span');
    viewCount.dataset.viewCount = post.slug;
    viewCount.textContent = '—';
    views.append(viewCount);
    meta.append(time, views);
    if (post.recommend > 0) {
      const recommend = document.createElement('span');
      recommend.textContent = `· 推荐 ${post.recommend}`;
      meta.append(recommend);
    }

    const summary = document.createElement('p');
    summary.className = 'post-card-summary';
    summary.textContent = post.summary;

    cardBody.append(header, meta, summary);

    if (post.tags.length > 0) {
      const tags = document.createElement('ul');
      tags.className = 'post-card-tags';
      tags.setAttribute('aria-label', '标签');
      for (const tag of post.tags) {
        const item = document.createElement('li');
        const tagLink = document.createElement('a');
        tagLink.className = 'tag';
        tagLink.href = '/tags.html';
        tagLink.textContent = tag;
        item.append(tagLink);
        tags.append(item);
      }
      cardBody.append(tags);
    }

    article.append(cardBody);

    if (post.cover) {
      const media = document.createElement('div');
      media.className = 'post-card-media';
      const image = document.createElement('img');
      image.className = 'post-card-cover';
      image.src = post.cover;
      image.alt = `${post.title} 封面`;
      image.loading = 'lazy';
      image.decoding = 'async';
      media.append(image);
      article.append(media);
    }

    return article;
  }

  function setUrlPage(pageNumber: number, sortMode: SortMode = 'latest'): void {
    const url = new URL(window.location.href);
    if (pageNumber > 1) url.searchParams.set('page', String(pageNumber));
    else url.searchParams.delete('page');
    if (sortMode === 'hot') url.searchParams.set('sort', 'hot');
    else if (sortMode === 'recommend') url.searchParams.set('sort', 'recommend');
    else url.searchParams.delete('sort');
    window.history.replaceState(null, '', url);
  }

  function applyViews(views: Record<string, number> | null): void {
    if (!views) return;
    for (const element of document.querySelectorAll<HTMLElement>('[data-view-count]')) {
      const slug = element.dataset.viewCount;
      if (!slug || !Object.prototype.hasOwnProperty.call(views, slug)) continue;
      const value = views[slug];
      if (typeof value === 'number' && Number.isInteger(value) && value >= 0) element.textContent = String(value);
    }
  }

  function renderHomeList(posts: ManifestPost[], currentPage: number, emptyMessage = '还没有文章。'): void {
    const list = document.querySelector<HTMLElement>('[data-post-list]');
    if (!list) return;
    const pagePosts = posts.slice(
      (currentPage - 1) * latestLimit,
      currentPage * latestLimit,
    );
    list.replaceChildren();
    if (pagePosts.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'empty-state';
      empty.textContent = emptyMessage;
      list.append(empty);
      return;
    }
    for (const post of pagePosts) list.append(createPostCard(post));
  }

  function archiveYear(post: ManifestPost): number {
    const year = Number(post.dateLabel.slice(0, 4));
    if (Number.isInteger(year) && year > 0) return year;
    const parsed = new Date(post.date);
    return Number.isNaN(parsed.getTime()) ? 0 : parsed.getFullYear();
  }

  function sortArchivePosts(posts: ManifestPost[]): ManifestPost[] {
    return [...posts].sort((a, b) => {
      const timeA = Date.parse(a.date);
      const timeB = Date.parse(b.date);
      const validA = Number.isFinite(timeA) ? timeA : 0;
      const validB = Number.isFinite(timeB) ? timeB : 0;
      if (validA !== validB) return validB - validA;
      if (a.slug < b.slug) return -1;
      if (a.slug > b.slug) return 1;
      return 0;
    });
  }

  function sortByRecommend(posts: ManifestPost[]): ManifestPost[] {
    return [...posts].sort((a, b) => {
      if (a.recommend !== b.recommend) return b.recommend - a.recommend;
      const timeA = Date.parse(a.date);
      const timeB = Date.parse(b.date);
      const validA = Number.isFinite(timeA) ? timeA : 0;
      const validB = Number.isFinite(timeB) ? timeB : 0;
      if (validA !== validB) return validB - validA;
      return a.slug.localeCompare(b.slug);
    });
  }

  function sortByViews(posts: ManifestPost[], views: Record<string, number> | null): ManifestPost[] {
    return [...posts].sort((a, b) => {
      const viewsA = views?.[a.slug] ?? 0;
      const viewsB = views?.[b.slug] ?? 0;
      if (viewsA !== viewsB) return viewsB - viewsA;
      const timeA = Date.parse(a.date);
      const timeB = Date.parse(b.date);
      const validA = Number.isFinite(timeA) ? timeA : 0;
      const validB = Number.isFinite(timeB) ? timeB : 0;
      if (validA !== validB) return validB - validA;
      return a.slug.localeCompare(b.slug);
    });
  }

  function renderArchiveList(posts: ManifestPost[], currentPage: number, emptyMessage = '还没有文章。'): void {
    const container = document.querySelector<HTMLElement>('[data-archive-list]');
    if (!container) return;
    const pagePosts = posts.slice(
      (currentPage - 1) * archivePageSize,
      currentPage * archivePageSize,
    );
    container.replaceChildren();
    if (pagePosts.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'empty-state';
      empty.textContent = emptyMessage;
      container.append(empty);
      return;
    }

    const groups = new Map<number, ManifestPost[]>();
    for (const post of pagePosts) {
      const year = archiveYear(post);
      const group = groups.get(year);
      if (group) group.push(post);
      else groups.set(year, [post]);
    }

    for (const [year, groupPosts] of groups) {
      const section = document.createElement('section');
      section.setAttribute('aria-labelledby', `archive-${year}`);

      const heading = document.createElement('h2');
      heading.id = `archive-${year}`;
      heading.className = 'archive-year';
      heading.textContent = `${year} 年`;
      section.append(heading);

      const list = document.createElement('ul');
      list.className = 'archive-list';
      for (const post of groupPosts) {
        const item = document.createElement('li');
        item.className = 'archive-item';
        const time = document.createElement('time');
        time.className = 'archive-date';
        time.dateTime = post.date;
        time.textContent = post.dateLabel;
        const link = document.createElement('a');
        link.href = postHref(post);
        link.textContent = post.title;
        item.append(time, link);
        if (import.meta.env.DEV && post.draft) {
          const badge = document.createElement('span');
          badge.className = 'badge';
          badge.textContent = '草稿';
          item.append(badge);
        }
        list.append(item);
      }
      section.append(list);
      container.append(section);
    }
  }

  async function initHome(): Promise<void> {
    const manifest = await loadManifest();
    const posts = manifest ? [...manifest.values()] : [];
    const filterForm = document.querySelector<HTMLFormElement>('[data-post-filter]');
    const filterQ = filterForm?.querySelector<HTMLInputElement>('[data-filter-q]') ?? null;
    const filterTag = filterForm?.querySelector<HTMLSelectElement>('[data-filter-tag]') ?? null;
    const filterSort = filterForm?.querySelector<HTMLSelectElement>('[data-sort]') ?? null;
    const filterSummary = filterForm?.querySelector<HTMLElement>('[data-filter-summary]') ?? null;
    const paginationNav = document.querySelector<HTMLElement>('[data-pagination="home"]');
    let currentPage = readRequestedPage();
    let currentViews: Record<string, number> | null = null;
    const rawSort = new URLSearchParams(window.location.search).get('sort');
    const initialSort: SortMode = rawSort === 'hot' ? 'hot' : rawSort === 'recommend' ? 'recommend' : 'latest';
    if (filterSort) filterSort.value = initialSort;
    const filterState = { q: '', tag: '', sort: initialSort };

    const applyHomeView = (): void => {
      if (!manifest) return;
      const q = filterState.q.trim().toLowerCase();
      const tag = filterState.tag;
      const filtered = posts.filter((post) => {
        if (tag && !post.tags.includes(tag)) return false;
        if (!q) return true;
        return (
          post.title.toLowerCase().includes(q) ||
          post.summary.toLowerCase().includes(q) ||
          post.slug.toLowerCase().includes(q) ||
          post.tags.some((item) => item.toLowerCase().includes(q))
        );
      });
      const hasFilter = q !== '' || tag !== '';
      const ordered = filterState.sort === 'hot' ? sortByViews(filtered, currentViews) : filterState.sort === 'recommend' ? sortByRecommend(filtered) : filtered;
      const totalPages = Math.max(1, Math.ceil(ordered.length / latestLimit));
      currentPage = Math.min(Math.max(1, currentPage), totalPages);
      renderHomeList(
        ordered,
        currentPage,
        hasFilter ? '没有符合条件的文章，试试调整筛选条件。' : '还没有文章。',
      );
      if (filterSummary) {
        filterSummary.textContent = hasFilter ? `找到 ${filtered.length} 篇文章` : `共 ${posts.length} 篇文章`;
      }
      renderPagination('home', currentPage, totalPages);
      updatePageMeta();
      applyViews(currentViews);
    };

    if (manifest) applyHomeView();
    filterQ?.addEventListener('input', () => {
      filterState.q = filterQ.value;
      currentPage = 1;
      setUrlPage(1, filterState.sort);
      applyHomeView();
    });
    filterTag?.addEventListener('change', () => {
      filterState.tag = filterTag.value;
      currentPage = 1;
      setUrlPage(1, filterState.sort);
      applyHomeView();
    });
    filterSort?.addEventListener('change', () => {
      filterState.sort = filterSort.value === 'hot' ? 'hot' : filterSort.value === 'recommend' ? 'recommend' : 'latest';
      currentPage = 1;
      setUrlPage(1, filterState.sort);
      applyHomeView();
    });
    filterForm?.addEventListener('reset', (event) => {
      event.preventDefault();
      if (filterQ) filterQ.value = '';
      if (filterTag) filterTag.value = '';
      if (filterSort) filterSort.value = 'latest';
      filterState.q = '';
      filterState.tag = '';
      filterState.sort = 'latest';
      currentPage = 1;
      setUrlPage(1, 'latest');
      applyHomeView();
    });
    paginationNav?.addEventListener('click', (event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const link = target.closest('a');
      if (!link) return;
      const url = new URL(link.href, window.location.href);
      const pageParam = Number(url.searchParams.get('page'));
      if (!Number.isInteger(pageParam) || pageParam < 1) return;
      event.preventDefault();
      currentPage = pageParam;
      setUrlPage(currentPage, filterState.sort);
      applyHomeView();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    const slugs = posts.map((post) => post.slug).slice(0, 100);
    let overview: OverviewData | null = null;
    try {
      const query = new URLSearchParams();
      query.set('slugs', slugs.join(','));
      query.set('hot', '10');
      query.set('tags', String(tagLimit));
      const state = await loadAppState(query.toString());
      overview = state?.overview ?? null;
    } catch {
      overview = null;
    }

    if (!overview) {
      renderHot(null, manifest, true);
      renderTags(null, manifest, true);
      return;
    }
    currentViews = overview.views;
    if (filterState.sort === 'hot') applyHomeView();
    else applyViews(currentViews);
    renderHot(overview.hot, manifest, false);
    renderTags(overview.tags, manifest, false);
  }

  async function initArchive(): Promise<void> {
    const manifest = await loadManifest();
    if (!manifest) return;
    const posts = sortArchivePosts([...manifest.values()]);
    const filterForm = document.querySelector<HTMLFormElement>('[data-archive-filter]');
    const filterQ = filterForm?.querySelector<HTMLInputElement>('[data-filter-q]') ?? null;
    const filterTag = filterForm?.querySelector<HTMLSelectElement>('[data-filter-tag]') ?? null;
    const filterSort = filterForm?.querySelector<HTMLSelectElement>('[data-sort]') ?? null;
    const filterSummary = filterForm?.querySelector<HTMLElement>('[data-filter-summary]') ?? null;
    const paginationNav = document.querySelector<HTMLElement>('[data-pagination="archive"]');
    const initialParams = new URLSearchParams(window.location.search);
    const initialQ = initialParams.get('q') ?? '';
    const initialTag = initialParams.get('tag') ?? '';
    const rawSort = initialParams.get('sort');
    const initialSort: SortMode = rawSort === 'hot' ? 'hot' : rawSort === 'recommend' ? 'recommend' : 'latest';
    if (filterQ) filterQ.value = initialQ;
    if (filterTag) filterTag.value = initialTag;
    if (filterSort) filterSort.value = initialSort;
    let currentPage = readRequestedPage();
    let currentViews: Record<string, number> | null = null;
    let viewsRequest: Promise<void> | null = null;
    const filterState = { q: initialQ, tag: initialTag, sort: initialSort };

    const syncArchiveUrl = (): void => {
      const url = new URL(window.location.href);
      if (currentPage > 1) url.searchParams.set('page', String(currentPage));
      else url.searchParams.delete('page');
      if (filterState.q.trim()) url.searchParams.set('q', filterState.q.trim());
      else url.searchParams.delete('q');
      if (filterState.tag) url.searchParams.set('tag', filterState.tag);
      else url.searchParams.delete('tag');
      if (filterState.sort === 'hot') url.searchParams.set('sort', 'hot');
      else if (filterState.sort === 'recommend') url.searchParams.set('sort', 'recommend');
      else url.searchParams.delete('sort');
      window.history.replaceState(null, '', url);
    };

    const applyArchiveView = (): void => {
      const q = filterState.q.trim().toLowerCase();
      const tag = filterState.tag;
      const filtered = posts.filter((post) => {
        if (tag && !post.tags.includes(tag)) return false;
        if (!q) return true;
        return (
          post.title.toLowerCase().includes(q) ||
          post.summary.toLowerCase().includes(q) ||
          post.slug.toLowerCase().includes(q) ||
          post.tags.some((item) => item.toLowerCase().includes(q))
        );
      });
      const hasFilter = q !== '' || tag !== '';
      const ordered = filterState.sort === 'hot' ? sortByViews(filtered, currentViews) : filterState.sort === 'recommend' ? sortByRecommend(filtered) : filtered;
      const totalPages = Math.max(1, Math.ceil(ordered.length / archivePageSize));
      currentPage = Math.min(Math.max(1, currentPage), totalPages);
      renderArchiveList(ordered, currentPage, hasFilter ? '没有符合条件的归档文章。' : '还没有文章。');
      if (filterSummary) {
        filterSummary.textContent = hasFilter ? `找到 ${filtered.length} 篇文章` : `共 ${posts.length} 篇文章`;
      }
      renderPagination('archive', currentPage, totalPages);
      updatePageMeta();
    };

    const ensureViews = (): void => {
      if (currentViews) {
        if (filterState.sort === 'hot') applyArchiveView();
        return;
      }
      if (viewsRequest) return;
      viewsRequest = (async () => {
        const slugs = posts.map((post) => post.slug).slice(0, 100);
        try {
          const query = new URLSearchParams();
          query.set('slugs', slugs.join(','));
          query.set('hot', '10');
          query.set('tags', String(tagLimit));
          const state = await loadAppState(query.toString());
          currentViews = state?.overview?.views ?? null;
          if (currentViews && filterState.sort === 'hot') applyArchiveView();
        } catch {
          // 热度接口不可用时保持日期排序
        } finally {
          viewsRequest = null;
        }
      })();
    };

    applyArchiveView();
    if (filterState.sort === 'hot') ensureViews();
    filterQ?.addEventListener('input', () => {
      filterState.q = filterQ.value;
      currentPage = 1;
      syncArchiveUrl();
      applyArchiveView();
    });
    filterTag?.addEventListener('change', () => {
      filterState.tag = filterTag.value;
      currentPage = 1;
      syncArchiveUrl();
      applyArchiveView();
    });
    filterSort?.addEventListener('change', () => {
      filterState.sort = filterSort.value === 'hot' ? 'hot' : filterSort.value === 'recommend' ? 'recommend' : 'latest';
      currentPage = 1;
      syncArchiveUrl();
      applyArchiveView();
      if (filterState.sort === 'hot') ensureViews();
    });
    filterForm?.addEventListener('reset', (event) => {
      event.preventDefault();
      if (filterQ) filterQ.value = '';
      if (filterTag) filterTag.value = '';
      if (filterSort) filterSort.value = 'latest';
      filterState.q = '';
      filterState.tag = '';
      filterState.sort = 'latest';
      currentPage = 1;
      syncArchiveUrl();
      applyArchiveView();
    });
    paginationNav?.addEventListener('click', (event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const link = target.closest('a');
      if (!link) return;
      const url = new URL(link.href, window.location.href);
      const pageParam = Number(url.searchParams.get('page'));
      if (!Number.isInteger(pageParam) || pageParam < 1) return;
      event.preventDefault();
      currentPage = pageParam;
      syncArchiveUrl();
      applyArchiveView();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });

  }

  function initTags(): void {
    const root = document.querySelector<HTMLElement>('[data-tags-page]');
    if (!root) return;
    const cards = [...document.querySelectorAll<HTMLElement>('[data-tag-name]')];
    if (cards.length === 0) return;
    const search = document.querySelector<HTMLInputElement>('[data-tag-search]');
    const summary = document.querySelector<HTMLElement>('[data-tag-summary]');
    const toggle = document.querySelector<HTMLButtonElement>('[data-tag-toggle]');
    const empty = document.querySelector<HTMLElement>('[data-tags-empty]');
    const topLimit = parsePositiveInt(root.dataset.tagsTopLimit, 20);
    let expanded = false;

    const apply = (): void => {
      const q = search?.value.trim().toLowerCase() ?? '';
      let visible = 0;
      for (const card of cards) {
        const index = Number(card.dataset.tagIndex ?? '0');
        const name = (card.dataset.tagName ?? '').toLowerCase();
        const matches = q === '' || name.includes(q);
        const show = matches && (q !== '' || expanded || index < topLimit);
        card.hidden = !show;
        if (show) visible += 1;
      }
      if (summary) {
        summary.textContent =
          q !== ''
            ? `找到 ${visible} 个标签`
            : expanded
              ? `展示全部 ${cards.length} 个标签`
              : `展示前 ${Math.min(topLimit, cards.length)} 个 / 共 ${cards.length} 个标签`;
      }
      if (empty) empty.hidden = visible !== 0;
      if (toggle) {
        toggle.hidden = q !== '';
        toggle.textContent = expanded ? '收起标签' : '展开全部标签';
      }
    };

    search?.addEventListener('input', apply);
    toggle?.addEventListener('click', () => {
      expanded = !expanded;
      apply();
    });
    apply();
  }

  async function initArticle(): Promise<void> {
    if (!articleSlug) return;
    const storageKey = `futurvo-blog:viewed:${articleSlug}`;
    let alreadyViewed = false;
    try {
      alreadyViewed = window.sessionStorage.getItem(storageKey) !== null;
    } catch {
      alreadyViewed = false;
    }

    const progressBar = document.querySelector<HTMLElement>('[data-reading-progress] > span');
    const articleElement = document.querySelector<HTMLElement>('.article');
    if (progressBar && articleElement) {
      let progressTicking = false;
      const updateProgress = (): void => {
        const rect = articleElement.getBoundingClientRect();
        const total = rect.height - window.innerHeight;
        const scrolled = Math.min(Math.max(-rect.top, 0), Math.max(total, 1));
        const ratio = total > 0 ? scrolled / total : 1;
        progressBar.style.transform = `scaleX(${Math.min(1, Math.max(0, ratio))})`;
        progressTicking = false;
      };
      window.addEventListener(
        'scroll',
        () => {
          if (!progressTicking) {
            progressTicking = true;
            window.requestAnimationFrame(updateProgress);
          }
        },
        { passive: true },
      );
      window.addEventListener('resize', updateProgress, { passive: true });
      updateProgress();
    }

    const manifest = await loadManifest();
    const postTags = manifest?.get(articleSlug)?.tags ?? [];
    let hot: HotItem[] | null = null;
    let tags: TagItem[] | null = null;
    let failed = false;

    if (!alreadyViewed) {
      try {
        const payload = await fetchApiJson(`/api/v1/views?hot=10&tags=${tagLimit}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ slug: articleSlug, tags: postTags }),
        });
        const parsed = parsePostedViews(payload);
        if (!parsed) {
          failed = true;
        } else {
          try {
            window.sessionStorage.setItem(storageKey, '1');
          } catch {
            // sessionStorage 不可用时仍允许本次计数
          }
          updateViewElements(articleSlug, parsed.views);
          hot = parsed.hot;
          tags = parsed.tags;
          if (parsed.site) {
            loadedSiteInfo = parsed.site;
            rememberSiteInfo(parsed.site);
            applySiteInfo();
          }
        }
      } catch {
        failed = true;
      }
    } else {
      try {
        const query = new URLSearchParams();
        query.set('slugs', articleSlug);
        query.set('hot', '10');
        query.set('tags', String(tagLimit));
        const state = await loadAppState(query.toString());
        const parsed = state?.overview ?? null;
        if (!parsed) {
          failed = true;
        } else {
          const current = Object.prototype.hasOwnProperty.call(parsed.views, articleSlug)
            ? parsed.views[articleSlug]
            : 0;
          if (isNonNegativeInteger(current)) updateViewElements(articleSlug, current);
          hot = parsed.hot;
          tags = parsed.tags;
        }
      } catch {
        failed = true;
      }
    }

    renderHot(hot, manifest, failed || !hot);
    renderTags(tags, manifest, failed || tags === null);
  }

  const cachedSite = readCachedSite();
  if (cachedSite) {
    loadedSiteInfo = cachedSite.info;
    applySiteInfo();
  }
  trackVisit();
  if (page === 'home') {
    void initHome();
  } else if (page === 'article') {
    void initArticle();
  } else if (page === 'archive') {
    void initArchive();
    void initSiteInfo();
  } else if (page === 'tags') {
    initTags();
    void initSiteInfo();
  } else {
    void initSiteInfo();
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', main, { once: true });
} else {
  main();
}
