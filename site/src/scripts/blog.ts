export {};

type HotItem = { slug: string; views: number };

interface OverviewData {
  views: Record<string, number>;
  hot: HotItem[];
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
}

declare global {
  interface Window {
    __futurvoBlogScriptInitialized?: boolean;
  }
}

const REQUEST_TIMEOUT_MS = 6000;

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
  return { views, hot };
}

function parsePostedViews(payload: unknown): { views: number; hot: HotItem[] } | null {
  if (!isPlainObject(payload)) return null;
  if (!isNonNegativeInteger(payload.views)) return null;
  const hot = parseHotArray(payload.hot);
  if (!hot) return null;
  return { views: payload.views, hot };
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

  const body = document.body;
  const apiBase = (body.dataset.apiBase ?? '').replace(/\/+$/, '');
  const hotLimit = parsePositiveInt(body.dataset.hotLimit, 5);
  const latestLimit = parsePositiveInt(body.dataset.latestLimit, 10);
  const archivePageSize = parsePositiveInt(body.dataset.archivePageSize, 10);
  const page = body.dataset.page ?? '';
  const articleSlug = body.dataset.slug ?? '';

  async function fetchWithTimeout(input: string, init: RequestInit = {}): Promise<Response> {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      return await fetch(input, { ...init, signal: controller.signal });
    } finally {
      window.clearTimeout(timer);
    }
  }

  async function fetchApiJson(path: string, init: RequestInit = {}): Promise<unknown> {
    const response = await fetchWithTimeout(`${apiBase}${path}`, init);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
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

  let pendingHref = '';
  let pendingTrigger: HTMLAnchorElement | null = null;
  let dialogElement: HTMLDialogElement | null = null;
  let dialogUrlElement: HTMLElement | null = null;

  function reportExternalClick(targetUrl: string): void {
    try {
      void fetch(`${apiBase}/api/v1/link-clicks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: targetUrl }),
        keepalive: true,
      }).catch(() => undefined);
    } catch {
      // 上报失败不阻塞跳转
    }
  }

  function ensureExternalDialog(): { dialog: HTMLDialogElement; urlElement: HTMLElement } | null {
    if (dialogElement && dialogUrlElement) {
      return { dialog: dialogElement, urlElement: dialogUrlElement };
    }

    const dialog = document.createElement('dialog');
    dialog.className = 'external-link-dialog';
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'external-dialog-title');
    dialog.setAttribute('aria-describedby', 'external-dialog-desc');

    const heading = document.createElement('h2');
    heading.id = 'external-dialog-title';
    heading.textContent = '即将离开本站';

    const description = document.createElement('p');
    description.id = 'external-dialog-desc';
    description.textContent = '你即将访问站外链接，请确认目标地址：';

    const urlElement = document.createElement('code');
    urlElement.className = 'external-dialog-url';

    const actions = document.createElement('div');
    actions.className = 'external-dialog-actions';

    const cancelButton = document.createElement('button');
    cancelButton.type = 'button';
    cancelButton.className = 'button-secondary';
    cancelButton.textContent = '取消';
    cancelButton.addEventListener('click', () => dialog.close());

    const continueButton = document.createElement('button');
    continueButton.type = 'button';
    continueButton.className = 'button-primary';
    continueButton.textContent = '继续访问';
    continueButton.addEventListener('click', () => {
      const targetUrl = pendingHref;
      pendingHref = '';
      dialog.close();
      if (!targetUrl) return;
      reportExternalClick(targetUrl);
      window.location.assign(targetUrl);
    });

    actions.append(cancelButton, continueButton);
    dialog.append(heading, description, urlElement, actions);

    dialog.addEventListener('close', () => {
      pendingHref = '';
      if (pendingTrigger && document.contains(pendingTrigger)) {
        pendingTrigger.focus();
      }
      pendingTrigger = null;
    });
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) dialog.close();
    });

    document.body.append(dialog);
    dialogElement = dialog;
    dialogUrlElement = urlElement;
    return { dialog, urlElement };
  }

  function openExternalDialog(href: string, trigger: HTMLAnchorElement): void {
    const dialogParts = ensureExternalDialog();
    if (!dialogParts) return;
    pendingHref = href;
    pendingTrigger = trigger;
    dialogParts.urlElement.textContent = href;
    if (typeof dialogParts.dialog.showModal === 'function') {
      if (!dialogParts.dialog.open) dialogParts.dialog.showModal();
    } else {
      dialogParts.dialog.setAttribute('open', '');
    }
  }

  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    const anchor = target.closest('a[data-external-link]:not([data-mapping-link])');
    if (!(anchor instanceof HTMLAnchorElement)) return;
    const href = anchor.href;
    if (!href) return;
    event.preventDefault();
    openExternalDialog(href, anchor);
  });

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

  function updatePageMeta(currentPage: number): void {
    if (currentPage <= 1) return;
    const href = `${window.location.origin}${window.location.pathname}?page=${currentPage}`;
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

  function renderHomeList(posts: ManifestPost[], currentPage: number): void {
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
      empty.textContent = '还没有文章。';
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

  function renderArchiveList(posts: ManifestPost[], currentPage: number): void {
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
      empty.textContent = '还没有文章。';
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
        list.append(item);
      }
      section.append(list);
      container.append(section);
    }
  }

  async function initHome(): Promise<void> {
    const manifest = await loadManifest();
    let currentPage = readRequestedPage();

    if (manifest) {
      const posts = [...manifest.values()];
      const totalPages = Math.max(1, Math.ceil(posts.length / latestLimit));
      currentPage = Math.min(currentPage, totalPages);
      if (currentPage > 1) renderHomeList(posts, currentPage);
      renderPagination('home', currentPage, totalPages);
      updatePageMeta(currentPage);
    }

    const elements = [...document.querySelectorAll<HTMLElement>('[data-view-count]')];
    const slugs: string[] = [];
    for (const element of elements) {
      const slug = element.dataset.viewCount;
      if (slug && !slugs.includes(slug)) slugs.push(slug);
    }

    let overview: OverviewData | null = null;
    try {
      const query = new URLSearchParams();
      query.set('slugs', slugs.join(','));
      query.set('hot', '10');
      const payload = await fetchApiJson(`/api/v1/overview?${query.toString()}`);
      overview = parseOverview(payload);
    } catch {
      overview = null;
    }

    if (!overview) {
      renderHot(null, manifest, true);
      return;
    }
    for (const element of elements) {
      const slug = element.dataset.viewCount;
      if (!slug) continue;
      const value = Object.prototype.hasOwnProperty.call(overview.views, slug)
        ? overview.views[slug]
        : 0;
      if (isNonNegativeInteger(value)) element.textContent = String(value);
    }
    renderHot(overview.hot, manifest, false);
  }

  async function initArchive(): Promise<void> {
    const manifest = await loadManifest();
    if (!manifest) return;
    const posts = sortArchivePosts([...manifest.values()]);
    const totalPages = Math.max(1, Math.ceil(posts.length / archivePageSize));
    let currentPage = readRequestedPage();
    currentPage = Math.min(currentPage, totalPages);
    if (currentPage > 1) renderArchiveList(posts, currentPage);
    renderPagination('archive', currentPage, totalPages);
    updatePageMeta(currentPage);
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

    const manifestPromise = loadManifest();
    let hot: HotItem[] | null = null;
    let failed = false;

    if (!alreadyViewed) {
      try {
        const payload = await fetchApiJson('/api/v1/views?hot=10', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ slug: articleSlug }),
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
        }
      } catch {
        failed = true;
      }
    } else {
      try {
        const query = new URLSearchParams();
        query.set('slugs', articleSlug);
        query.set('hot', '10');
        const payload = await fetchApiJson(`/api/v1/overview?${query.toString()}`);
        const parsed = parseOverview(payload);
        if (!parsed) {
          failed = true;
        } else {
          const current = Object.prototype.hasOwnProperty.call(parsed.views, articleSlug)
            ? parsed.views[articleSlug]
            : 0;
          if (isNonNegativeInteger(current)) updateViewElements(articleSlug, current);
          hot = parsed.hot;
        }
      } catch {
        failed = true;
      }
    }

    const manifest = await manifestPromise;
    renderHot(hot, manifest, failed || !hot);
  }

  if (page === 'home') {
    void initHome();
  } else if (page === 'article') {
    void initArticle();
  } else if (page === 'archive') {
    void initArchive();
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', main, { once: true });
} else {
  main();
}
