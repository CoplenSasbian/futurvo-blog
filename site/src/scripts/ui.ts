const THEME_KEY = 'futurvo-theme';
const BACK_TO_TOP_THRESHOLD = 420;
const HEADER_SHOW_AT_TOP = 24;
const HEADER_HIDE_THRESHOLD = 96;

type Theme = 'light' | 'dark';

function preferredTheme(): Theme {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function storedTheme(): Theme | null {
  try {
    const value = window.localStorage.getItem(THEME_KEY);
    return value === 'light' || value === 'dark' ? value : null;
  } catch {
    return null;
  }
}

export function currentTheme(): Theme {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

function syncThemeButtons(): void {
  const theme = currentTheme();
  const label = theme === 'dark' ? '切换到浅色主题' : '切换到深色主题';
  document.querySelectorAll<HTMLButtonElement>('[data-theme-toggle]').forEach((button) => {
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-pressed', String(theme === 'dark'));
    button.title = label;
  });
}

export function applyTheme(theme: Theme, persist = true): void {
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
  if (persist) {
    try {
      window.localStorage.setItem(THEME_KEY, theme);
    } catch {
      // 隐私模式或存储不可用时，仅在当前页面切换主题。
    }
  }
  syncThemeButtons();
}

export function initThemeToggle(): void {
  applyTheme(storedTheme() ?? currentTheme(), false);
  document.querySelectorAll<HTMLButtonElement>('[data-theme-toggle]').forEach((button) => {
    button.addEventListener('click', () => {
      applyTheme(currentTheme() === 'dark' ? 'light' : 'dark');
    });
  });
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  media.addEventListener('change', () => {
    if (!storedTheme()) applyTheme(preferredTheme(), false);
  });
}

export function initBackToTop(): void {
  const button = document.querySelector<HTMLButtonElement>('[data-back-to-top]');
  if (!button) return;
  let scheduled = false;
  const updateVisibility = (): void => {
    button.hidden = window.scrollY < BACK_TO_TOP_THRESHOLD;
    scheduled = false;
  };
  const onScroll = (): void => {
    if (scheduled) return;
    scheduled = true;
    window.requestAnimationFrame(updateVisibility);
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  updateVisibility();
  button.addEventListener('click', () => {
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
  });
}

export function initHeaderAutoHide(): void {
  const header = document.querySelector<HTMLElement>('.site-header');
  if (!header) return;

  // 沉浸式阅读目前只在文章页启用，首页、列表和后台仍保持常驻导航。
  if (document.body.dataset.page !== 'article' || !document.querySelector('.article')) return;

  let lastY = window.scrollY;
  let ticking = false;
  let hidden = false;

  const setHidden = (next: boolean): void => {
    if (hidden === next) return;
    hidden = next;
    header.classList.toggle('is-header-hidden', next);
  };

  const update = (): void => {
    ticking = false;
    const currentY = window.scrollY;
    const delta = currentY - lastY;
    lastY = currentY;

    if (currentY <= HEADER_SHOW_AT_TOP || header.contains(document.activeElement)) {
      setHidden(false);
      return;
    }

    if (delta > 0 && currentY > HEADER_HIDE_THRESHOLD) {
      setHidden(true);
    } else if (delta < 0) {
      setHidden(false);
    }
  };

  const requestUpdate = (): void => {
    if (ticking) return;
    ticking = true;
    window.requestAnimationFrame(update);
  };

  window.addEventListener('scroll', requestUpdate, { passive: true });
  window.addEventListener('resize', requestUpdate, { passive: true });
  header.addEventListener('focusin', () => setHidden(false));
}

function headingSlug(text: string): string {
  return text
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '') || 'section';
}

function uniqueHeadingId(base: string, used: Set<string>): string {
  let candidate = base;
  let suffix = 2;
  while (used.has(candidate)) {
    candidate = `${base}-${suffix}`;
    suffix += 1;
  }
  used.add(candidate);
  return candidate;
}

export function initHeadingAnchors(root: ParentNode = document): void {
  const headings = [...root.querySelectorAll<HTMLHeadingElement>('.article-content h1, .article-content h2, .article-content h3, .article-content h4, .article-content h5, .article-content h6')];
  const used = new Set<string>();
  for (const heading of headings) {
    if (heading.id && !heading.dataset.headingAnchor) used.add(heading.id);
  }
  for (const heading of headings) {
    if (heading.dataset.headingAnchor) continue;
    const text = heading.textContent?.trim() ?? '';
    if (!text) continue;
    const id = heading.id || uniqueHeadingId(headingSlug(text), used);
    heading.id = id;
    heading.dataset.headingAnchor = 'true';
    heading.classList.add('heading-anchored');
    const anchor = document.createElement('a');
    anchor.className = 'heading-anchor';
    anchor.href = `#${id}`;
    anchor.textContent = '#';
    anchor.setAttribute('aria-label', `链接到「${text}」`);
    anchor.title = '复制此标题的链接';
    anchor.addEventListener('click', (event) => {
      event.stopPropagation();
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
      event.preventDefault();
      const nextUrl = `${window.location.pathname}${window.location.search}#${id}`;
      window.history.pushState(null, '', nextUrl);
      heading.scrollIntoView({ block: 'start' });
      void copyHeadingLink(anchor);
    });
    heading.append(anchor);
    heading.addEventListener('click', (event) => {
      if ((event.target as Element | null)?.closest('a, button, input')) return;
      if (window.getSelection()?.toString().trim()) return;
      const nextUrl = `${window.location.pathname}${window.location.search}#${id}`;
      window.history.pushState(null, '', nextUrl);
    });
  }
}

async function copyHeadingLink(anchor: HTMLAnchorElement): Promise<void> {
  const url = new URL(anchor.href, window.location.href).href;
  try {
    if (navigator.clipboard?.writeText && window.isSecureContext) {
      await navigator.clipboard.writeText(url);
      anchor.dataset.copyState = 'copied';
      anchor.title = '已复制链接';
      window.setTimeout(() => {
        delete anchor.dataset.copyState;
        anchor.title = '复制此标题的链接';
      }, 1600);
    }
  } catch {
    // 地址栏已包含锚点；剪贴板权限不可用时仍可手动复制。
  }
}

/**
 * Split wrapped textual links into inline spans at measured line boundaries.
 * Each span animates its own underline when the parent link is hovered/focused.
 */
const UNDERLINE_LINK_SELECTOR = [
  '.article-content a',
  '.post-card-title a',
  '.sidebar-post-list a',
  '.hot-link',
  '.archive-item a',
  '.tag-card-posts a',
  '.tag-section a',
  '.article-footer a',
  '.error-page a',
  '.site-footer-content a',
].join(',');

const UNDERLINE_EXCLUDED_SELECTOR = '.heading-anchor, .tag, .article-pager-link, [data-underline-exclude]';
const UNDERLINE_THIN_PARENTS = '.sidebar-post-list, .hot-posts';

function isEligibleUnderlineLink(anchor: HTMLAnchorElement): boolean {
  if (!anchor.firstChild || anchor.childNodes.length !== 1 || anchor.firstChild.nodeType !== Node.TEXT_NODE) return false;
  if (anchor.matches(UNDERLINE_EXCLUDED_SELECTOR)) return false;
  if (anchor.querySelector('img, svg, .underline-line')) return false;
  return Boolean(anchor.textContent?.trim());
}

function splitUnderlineLines(anchor: HTMLAnchorElement, measure = true): void {
  const text = anchor.textContent ?? '';
  const textNode = anchor.firstChild;
  if (!textNode || textNode.nodeType !== Node.TEXT_NODE) return;

  if (anchor.closest('.article-content')?.contains(anchor) && anchor.classList.contains('tag')) return;

  if (!measure) {
    const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
    const lines: Array<{ from: number; to: number }> = [];
    let lineStart = 0;
    let offset = 0;
    for (const grapheme of segmenter.segment(text)) {
      if (grapheme.segment === '\n') {
        lines.push({ from: lineStart, to: offset });
        lineStart = offset + grapheme.segment.length;
      }
      offset += grapheme.segment.length;
    }
    lines.push({ from: lineStart, to: text.length });
    buildUnderlineSpans(anchor, text, lines);
    return;
  }

  const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  const range = document.createRange();
  const lines: Array<{ from: number; to: number }> = [];
  let lineStart = 0;
  let currentTop: number | null = null;

  for (const grapheme of segmenter.segment(text)) {
    if (grapheme.segment === '\n') {
      lines.push({ from: lineStart, to: grapheme.index });
      lineStart = grapheme.index + grapheme.segment.length;
      currentTop = null;
      continue;
    }
    range.setStart(textNode, grapheme.index);
    range.setEnd(textNode, grapheme.index + grapheme.segment.length);
    const rect = range.getBoundingClientRect();
    if (!rect.width && !rect.height) continue;
    if (currentTop === null) {
      currentTop = rect.top;
    } else if (Math.abs(rect.top - currentTop) > 1) {
      lines.push({ from: lineStart, to: grapheme.index });
      lineStart = grapheme.index;
      currentTop = rect.top;
    }
  }
  lines.push({ from: lineStart, to: text.length });
  buildUnderlineSpans(anchor, text, lines);
}

function buildUnderlineSpans(
  anchor: HTMLAnchorElement,
  text: string,
  lines: Array<{ from: number; to: number }>,
): void {
  const fragment = document.createDocumentFragment();
  const isThin = Boolean(anchor.closest(UNDERLINE_THIN_PARENTS));
  let lineIndex = 0;

  lines.forEach(({ from, to }) => {
    const raw = text.slice(from, to);
    const visible = raw.replace(/\s+$/, '');
    const trailing = raw.slice(visible.length);
    if (visible) {
      const span = document.createElement('span');
      span.className = 'underline-line';
      span.textContent = visible;
      span.style.setProperty('--underline-line-index', String(lineIndex));
      if (isThin) span.classList.add('is-thin');
      fragment.append(span);
      lineIndex += 1;
    }
    if (trailing) fragment.append(document.createTextNode(trailing));
  });

  anchor.replaceChildren(fragment);
  anchor.classList.add('underline-animated');
  anchor.dataset.underlineMeasured = 'true';
}

export function restoreUnderlineText(root: ParentNode = document): void {
  root.querySelectorAll<HTMLAnchorElement>('a.underline-animated').forEach((anchor) => {
    anchor.textContent = anchor.textContent ?? '';
    anchor.classList.remove('underline-animated');
    delete anchor.dataset.underlineMeasured;
  });
}

export function initAnimatedUnderlines(root: ParentNode = document): void {
  const anchors = [...root.querySelectorAll<HTMLAnchorElement>(UNDERLINE_LINK_SELECTOR)];
  for (const anchor of anchors) {
    if (!isEligibleUnderlineLink(anchor)) continue;
    splitUnderlineLines(anchor, true);
  }
}

export function refreshAnimatedUnderlines(root: ParentNode = document): void {
  const anchors = [...root.querySelectorAll<HTMLAnchorElement>('a.underline-animated')];
  for (const anchor of anchors) {
    anchor.textContent = anchor.textContent ?? '';
    anchor.classList.remove('underline-animated');
    delete anchor.dataset.underlineMeasured;
  }
  initAnimatedUnderlines(root);
}

let underlineRefreshTimer: number | undefined;
let underlineResizeObserver: ResizeObserver | null = null;

export function initUnderlineLayoutTracking(root: ParentNode = document): void {
  initAnimatedUnderlines(root);
  const scheduleRefresh = (): void => {
    if (underlineRefreshTimer !== undefined) window.clearTimeout(underlineRefreshTimer);
    underlineRefreshTimer = window.setTimeout(() => {
      refreshAnimatedUnderlines(document);
    }, 120);
  };
  if ('ResizeObserver' in window) {
    underlineResizeObserver?.disconnect();
    underlineResizeObserver = new ResizeObserver(scheduleRefresh);
    underlineResizeObserver.observe(document.body);
  }
  window.addEventListener('load', scheduleRefresh, { once: true });
  if (document.fonts?.ready) void document.fonts.ready.then(scheduleRefresh);
}
