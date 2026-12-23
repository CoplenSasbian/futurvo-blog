export {};

type AdminView = 'site' | 'stats' | 'links' | 'logs' | 'visitors';
interface SiteInfo { title: string; description: string; author: string; url: string; }
interface AdminLog { id: number; action: string; ip: string; country: string; region: string; city: string; colo: string; timezone: string; userAgent: string; detail: string; createdAt: string; }
interface StoredSession { token: string; expiresAt: string; }
interface LinkMappingItem { key: string; url: string; enabled: boolean; clicks: number; createdAt: string; updatedAt: string; }
interface ManifestPost { slug: string; title: string; tags: string[]; }
interface VisitorItem {
  fingerprint: string; visits: number; firstSeenAt: string; lastSeenAt: string;
  ip: string; country: string; region: string; city: string; colo: string; timezone: string;
  userAgent: string; lastPath: string;
}

const SESSION_KEY = 'futurvo-blog:admin-session';
const ACTION_LABELS: Record<string, string> = {
  login: '登录成功',
  login_failed: '登录失败',
  logout: '退出登录',
  site_update: '修改站点信息',
  stats_update: '修改热度数据',
  link_save: '修改短链映射',
  link_delete: '删除短链映射',
  link_status: '修改短链状态',
};

function $(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (!element) throw new Error(`缺少页面元素: ${id}`);
  return element;
}

function initAdmin(): void {
  const loginView = $('login-view');
  const consoleView = $('console-view');
  const loginForm = $('admin-login-form') as HTMLFormElement;
  const passwordInput = $('admin-password') as HTMLInputElement;
  const loginStatus = $('login-status');
  const siteForm = $('site-info-form') as HTMLFormElement;
  const titleInput = $('site-title') as HTMLInputElement;
  const descriptionInput = $('site-description') as HTMLTextAreaElement;
  const authorInput = $('site-author') as HTMLInputElement;
  const urlInput = $('site-url') as HTMLInputElement;
  const siteStatus = $('site-status');
  const siteReload = $('site-reload') as HTMLButtonElement;
  const logoutButton = $('admin-logout') as HTMLButtonElement;
  const logsStatus = $('logs-status');
  const logsBody = $('admin-logs-body') as HTMLTableSectionElement;
  const logsEmpty = $('logs-empty');
  const logsTableWrap = $('logs-table-wrap');
  const logsRefresh = $('logs-refresh') as HTMLButtonElement;
  const logCount = $('log-count');
  const logsPrev = $('logs-prev') as HTMLButtonElement;
  const logsNext = $('logs-next') as HTMLButtonElement;
  const logsPageEl = $('logs-page');
  const viewVisitors = $('view-visitors');
  const viewLinks = $('view-links');
  const linkForm = $('link-form') as HTMLFormElement;
  const linkKeyInput = $('link-key') as HTMLInputElement;
  const linkUrlInput = $('link-url') as HTMLInputElement;
  const linkStatus = $('link-status');
  const linkReset = $('link-reset') as HTMLButtonElement;
  const linksStatus = $('links-status');
  const linksBody = $('links-body') as HTMLTableSectionElement;
  const linksEmpty = $('links-empty');
  const linksTableWrap = $('links-table-wrap');
  const linksRefresh = $('links-refresh') as HTMLButtonElement;
  const linksCount = $('links-count');
  const linksSearch = $('links-search') as HTMLInputElement;
  const linksStatusFilter = $('links-status-filter') as HTMLSelectElement;
  const linksPageEl = $('links-page');
  const linksPrev = $('links-prev') as HTMLButtonElement;
  const linksNext = $('links-next') as HTMLButtonElement;
  const LINKS_PAGE_SIZE = 20;
  let linksPage = 1;
  let linksRequestSeq = 0;
  let linksSearchTimer = 0;
  let linkItems: LinkMappingItem[] = [];
  const visitorsTotal = $('visitors-total');
  const visitsTotal = $('visits-total');
  const visitorsRefresh = $('visitors-refresh') as HTMLButtonElement;
  const visitorsStatus = $('visitors-status');
  const visitorsPageEl = $('visitors-page');
  const visitorsPrev = $('visitors-prev') as HTMLButtonElement;
  const visitorsNext = $('visitors-next') as HTMLButtonElement;
  const visitorsBody = $('visitors-body') as HTMLTableSectionElement;
  const visitorsEmpty = $('visitors-empty');
  const visitorsTableWrap = $('visitors-table-wrap');
  const LOGS_PAGE_SIZE = 20;
  let logsPage = 1;
  const VISITORS_PAGE_SIZE = 20;
  let visitorsPage = 1;
  const navButtons = [...document.querySelectorAll<HTMLButtonElement>('[data-admin-view]')];
  const viewSite = $('view-site');
  const viewLogs = $('view-logs');
  const viewStats = $('view-stats');
  const statsSave = $('stats-save') as HTMLButtonElement;
  const statsRandom = $('stats-random') as HTMLButtonElement;
  const statsReload = $('stats-reload') as HTMLButtonElement;
  const statsStatus = $('stats-status');
  const statsViewsBody = $('stats-views-body') as HTMLTableSectionElement;
  const statsTagsBody = $('stats-tags-body') as HTMLTableSectionElement;
  const statsArticleSearch = $('stats-article-search') as HTMLInputElement;
  const statsArticleTag = $('stats-article-tag') as HTMLSelectElement;
  const statsArticlesSummary = $('stats-articles-summary');
  const statsArticlesPageEl = $('stats-articles-page');
  const statsArticlesPrev = $('stats-articles-prev') as HTMLButtonElement;
  const statsArticlesNext = $('stats-articles-next') as HTMLButtonElement;
  const statsTagSearch = $('stats-tag-search') as HTMLInputElement;
  const statsTagsSummary = $('stats-tags-summary');
  const statsTagsPageEl = $('stats-tags-page');
  const statsTagsPrev = $('stats-tags-prev') as HTMLButtonElement;
  const statsTagsNext = $('stats-tags-next') as HTMLButtonElement;
  const STATS_PAGE_SIZE = 10;
  let statsViews: Record<string, number> = {};
  let statsRealViews: Record<string, number> = {};
  let statsTags: Record<string, number> = {};
  let statsRealTags: Record<string, number> = {};
  let manifestPosts: ManifestPost[] | null = null;
  let statsViewValues: Record<string, string> = {};
  let statsTagValues: Record<string, string> = {};
  let statsArticlesPage = 1;
  let statsTagsPage = 1;

  let currentToken = '';
  let currentView: AdminView = 'site';

  function setMessage(element: HTMLElement, message: string, state: 'idle' | 'error' | 'success' = 'idle'): void {
    element.textContent = message;
    element.dataset.state = state;
  }

  function readStoredSession(): StoredSession | null {
    try {
      const raw = window.sessionStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed !== 'object' || parsed === null) return null;
      const record = parsed as Record<string, unknown>;
      if (typeof record.token !== 'string' || typeof record.expiresAt !== 'string') return null;
      if (Number.isNaN(Date.parse(record.expiresAt)) || Date.parse(record.expiresAt) <= Date.now()) return null;
      return { token: record.token, expiresAt: record.expiresAt };
    } catch {
      return null;
    }
  }

  function clearStoredSession(): void {
    currentToken = '';
    try {
      window.sessionStorage.removeItem(SESSION_KEY);
    } catch {
      // 忽略存储异常
    }
  }

  function showLogin(message = '', state: 'idle' | 'error' | 'success' = 'idle'): void {
    clearStoredSession();
    loginView.hidden = false;
    consoleView.hidden = true;
    passwordInput.value = '';
    setMessage(loginStatus, message, state);
  }

  function clearApiCache(): void {
    try {
      const keys: string[] = [];
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const key = window.localStorage.key(i);
        if (key && key.startsWith('futurvo-blog:api-cache:v1:')) keys.push(key);
      }
      for (const key of keys) window.localStorage.removeItem(key);
    } catch {
      // 忽略存储异常
    }
  }

  async function adminFetch(input: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${currentToken}`);
    const response = await fetch(input, { ...init, headers, cache: 'no-store' });
    if (response.status === 401) showLogin('登录已过期，请重新登录', 'error');
    return response;
  }

  async function loadSite(): Promise<void> {
    setMessage(siteStatus, '正在读取站点信息…');
    try {
      const response = await fetch('/api/v1/site', { cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload: unknown = await response.json();
      const site = (payload as { site?: Partial<SiteInfo> } | null)?.site ?? {};
      titleInput.value = typeof site.title === 'string' ? site.title : '';
      descriptionInput.value = typeof site.description === 'string' ? site.description : '';
      authorInput.value = typeof site.author === 'string' ? site.author : '';
      urlInput.value = typeof site.url === 'string' ? site.url : '';
      setMessage(siteStatus, '');
    } catch {
      setMessage(siteStatus, '读取失败：站点信息接口不可用', 'error');
    }
  }

  function formatTime(value: string): string {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return date.toLocaleString('zh-CN', { hour12: false });
  }

  function renderLogs(logs: AdminLog[], total: number): void {
    logsBody.replaceChildren();
    logCount.textContent = String(total);
    if (logs.length === 0) {
      logsEmpty.hidden = false;
      logsTableWrap.hidden = true;
      return;
    }
    logsEmpty.hidden = true;
    logsTableWrap.hidden = false;
    for (const log of logs) {
      const row = document.createElement('tr');

      const timeCell = document.createElement('td');
      const time = document.createElement('span');
      time.className = 'a-log-time';
      time.textContent = formatTime(log.createdAt);
      timeCell.append(time);

      const actionCell = document.createElement('td');
      const badge = document.createElement('span');
      badge.className = 'a-log-badge';
      if (log.action === 'login_failed') badge.classList.add('is-error');
      if (log.action === 'site_update') badge.classList.add('is-success');
      badge.textContent = ACTION_LABELS[log.action] ?? log.action;
      actionCell.append(badge);

      const ipCell = document.createElement('td');
      const ip = document.createElement('span');
      ip.className = 'a-log-ip';
      ip.textContent = log.ip || '—';
      ipCell.append(ip);

      const geoCell = document.createElement('td');
      const geo = document.createElement('div');
      geo.className = 'a-log-geo';
      const regionText = [log.country, log.region, log.city].filter(Boolean).join(' / ');
      geo.textContent = regionText || '—';
      const extra = [log.colo, log.timezone].filter(Boolean).join(' · ');
      if (extra) {
        const small = document.createElement('small');
        small.textContent = extra;
        geo.append(small);
      }
      geoCell.append(geo);

      const detailCell = document.createElement('td');
      const detail = document.createElement('div');
      detail.className = 'a-log-detail';
      detail.textContent = log.detail || '—';
      detailCell.append(detail);
      if (log.userAgent) {
        const ua = document.createElement('div');
        ua.className = 'a-log-ua';
        ua.textContent = log.userAgent;
        detailCell.append(ua);
      }

      row.append(timeCell, actionCell, ipCell, geoCell, detailCell);
      logsBody.append(row);
    }
  }

  async function loadLogs(): Promise<void> {
    if (!currentToken) return;
    setMessage(logsStatus, '正在加载日志…');
    try {
      const response = await adminFetch(`/api/v1/admin/logs?page=${logsPage}&pageSize=${LOGS_PAGE_SIZE}`);
      if (!response.ok) {
        if (response.status !== 401) setMessage(logsStatus, `读取日志失败（HTTP ${response.status}）`, 'error');
        return;
      }
      const payload = (await response.json()) as {
        logs?: unknown;
        pagination?: { page?: unknown; pageSize?: unknown; total?: unknown; totalPages?: unknown };
      } | null;
      const logs = payload?.logs;
      if (!Array.isArray(logs)) {
        setMessage(logsStatus, '读取日志失败：响应格式不正确', 'error');
        return;
      }
      const pagination = payload?.pagination;
      const total = typeof pagination?.total === 'number' ? pagination.total : logs.length;
      const totalPages = typeof pagination?.totalPages === 'number' && pagination.totalPages >= 1 ? pagination.totalPages : 1;
      const page = typeof pagination?.page === 'number' && pagination.page >= 1 ? pagination.page : 1;
      logsPage = page;
      renderLogs(logs as AdminLog[], total);
      logsPageEl.textContent = `第 ${logsPage} / ${totalPages} 页 · 共 ${total} 条`;
      logsPrev.disabled = logsPage <= 1;
      logsNext.disabled = logsPage >= totalPages;
      setMessage(logsStatus, '');
    } catch {
      setMessage(logsStatus, '读取日志失败：网络不可用', 'error');
    }
  }

  function resetLinkForm(): void {
    linkKeyInput.readOnly = false;
    linkForm.reset();
    linkReset.hidden = true;
  }


  function renderLinks(links: LinkMappingItem[]): void {
    linksBody.replaceChildren();
    if (links.length === 0) {
      linksEmpty.hidden = false;
      linksTableWrap.hidden = true;
      return;
    }
    linksEmpty.hidden = true;
    linksTableWrap.hidden = false;
    for (const link of links) {
      const row = document.createElement('tr');
      if (!link.enabled) row.classList.add('a-link-row-disabled');
      const keyCell = document.createElement('td');
      const path = document.createElement('a');
      path.className = 'a-link-key';
      path.href = `/go/${encodeURIComponent(link.key)}`;
      path.target = '_blank';
      path.rel = 'noopener noreferrer';
      path.textContent = `/go/${link.key}`;
      keyCell.append(path);
      const stateCell = document.createElement('td');
      const badge = document.createElement('span');
      badge.className = `a-link-status ${link.enabled ? 'is-enabled' : 'is-disabled'}`;
      badge.textContent = link.enabled ? '启用' : '停用';
      stateCell.append(badge);
      const urlCell = document.createElement('td');
      const url = document.createElement('div');
      url.className = 'a-link-url';
      url.textContent = link.url;
      urlCell.append(url);
      const clicksCell = document.createElement('td');
      const clicks = document.createElement('span');
      clicks.className = 'a-link-clicks';
      clicks.textContent = String(link.clicks);
      clicksCell.append(clicks);
      const updatedCell = document.createElement('td');
      const updated = document.createElement('span');
      updated.className = 'a-log-time';
      updated.textContent = formatTime(link.updatedAt);
      updatedCell.append(updated);
      const actionCell = document.createElement('td');
      const actions = document.createElement('div');
      actions.className = 'a-link-actions';
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'a-btn a-btn-ghost a-link-action';
      edit.dataset.linkAction = 'edit';
      edit.dataset.linkKey = link.key;
      edit.textContent = '编辑';
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'a-btn a-btn-ghost a-link-action';
      toggle.dataset.linkAction = 'toggle';
      toggle.dataset.linkKey = link.key;
      toggle.textContent = link.enabled ? '停用' : '启用';
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'a-btn a-btn-ghost a-link-action a-link-action-danger';
      remove.dataset.linkAction = 'delete';
      remove.dataset.linkKey = link.key;
      remove.textContent = '删除';
      actions.append(edit, toggle, remove);
      actionCell.append(actions);
      row.append(keyCell, stateCell, urlCell, clicksCell, updatedCell, actionCell);
      linksBody.append(row);
    }
  }

  async function loadLinks(): Promise<void> {
    if (!currentToken) return;
    const requestSeq = ++linksRequestSeq;
    setMessage(linksStatus, '正在读取短链映射…');
    const search = linksSearch.value.trim();
    const status = linksStatusFilter.value;
    const query = new URLSearchParams({ page: String(linksPage), pageSize: String(LINKS_PAGE_SIZE) });
    if (search) query.set('q', search);
    if (status && status !== 'all') query.set('status', status);
    try {
      const response = await adminFetch(`/api/v1/admin/links?${query.toString()}`);
      if (requestSeq !== linksRequestSeq) return;
      if (!response.ok) {
        if (response.status !== 401) setMessage(linksStatus, `读取短链映射失败（HTTP ${response.status}）`, 'error');
        return;
      }
      const payload = (await response.json()) as {
        links?: unknown;
        pagination?: { page?: unknown; pageSize?: unknown; total?: unknown; totalPages?: unknown };
      } | null;
      if (requestSeq !== linksRequestSeq) return;
      if (!Array.isArray(payload?.links)) {
        setMessage(linksStatus, '读取短链映射失败：响应格式不正确', 'error');
        return;
      }
      const links: LinkMappingItem[] = [];
      for (const raw of payload.links) {
        if (typeof raw !== 'object' || raw === null) continue;
        const record = raw as Record<string, unknown>;
        if (typeof record.key !== 'string' || typeof record.url !== 'string') continue;
        links.push({
          key: record.key,
          url: record.url,
          enabled: typeof record.enabled === 'boolean' ? record.enabled : true,
          clicks: typeof record.clicks === 'number' ? record.clicks : 0,
          createdAt: typeof record.createdAt === 'string' ? record.createdAt : '',
          updatedAt: typeof record.updatedAt === 'string' ? record.updatedAt : '',
        });
      }
      const pagination = payload.pagination;
      const total = typeof pagination?.total === 'number' ? pagination.total : links.length;
      const totalPages = typeof pagination?.totalPages === 'number' && pagination.totalPages >= 1 ? pagination.totalPages : 1;
      const page = typeof pagination?.page === 'number' && pagination.page >= 1 ? pagination.page : 1;
      linksPage = page;
      linkItems = links;
      linksCount.textContent = String(total);
      renderLinks(links);
      linksPageEl.textContent = `第 ${linksPage} / ${totalPages} 页 · 共 ${total} 条`;
      linksPrev.disabled = linksPage <= 1;
      linksNext.disabled = linksPage >= totalPages;
      if (links.length === 0) {
        linksEmpty.textContent = search || (status && status !== 'all')
          ? '没有符合条件的短链，试试清空搜索或切换状态。'
          : '还没有后台映射，先在上面添加第一条短链。';
      }
      setMessage(linksStatus, '');
    } catch {
      if (requestSeq === linksRequestSeq) setMessage(linksStatus, '读取短链映射失败：网络不可用', 'error');
    }
  }

  function renderVisitors(
    visitors: VisitorItem[],
    total: number,
    totalVisits: number,
    page: number,
    totalPages: number,
  ): void {
    visitorsTotal.textContent = String(total);
    visitsTotal.textContent = String(totalVisits);
    visitorsBody.replaceChildren();
    if (visitors.length === 0) {
      visitorsEmpty.hidden = false;
      visitorsTableWrap.hidden = true;
    } else {
      visitorsEmpty.hidden = true;
      visitorsTableWrap.hidden = false;
      for (const visitor of visitors) {
        const row = document.createElement('tr');
        const fpCell = document.createElement('td');
        const fp = document.createElement('span');
        fp.className = 'a-fp';
        fp.textContent = visitor.fingerprint;
        fpCell.append(fp);
        const ipCell = document.createElement('td');
        const ip = document.createElement('span');
        ip.className = 'a-log-ip';
        ip.textContent = visitor.ip || '—';
        ipCell.append(ip);
        const geoCell = document.createElement('td');
        const geo = document.createElement('div');
        geo.className = 'a-log-geo';
        geo.textContent = [visitor.country, visitor.region, visitor.city].filter(Boolean).join(' / ') || '—';
        const extra = [visitor.colo, visitor.timezone].filter(Boolean).join(' · ');
        if (extra) {
          const small = document.createElement('small');
          small.textContent = extra;
          geo.append(small);
        }
        geoCell.append(geo);
        const visitsCell = document.createElement('td');
        visitsCell.textContent = String(visitor.visits);
        const seenCell = document.createElement('td');
        const seen = document.createElement('div');
        seen.className = 'a-log-time';
        seen.textContent = formatTime(visitor.lastSeenAt);
        seenCell.append(seen);
        const first = document.createElement('div');
        first.className = 'a-log-ua';
        first.textContent = `首次 ${formatTime(visitor.firstSeenAt)}`;
        seenCell.append(first);
        const pathCell = document.createElement('td');
        const pathEl = document.createElement('div');
        pathEl.className = 'a-visit-path';
        pathEl.textContent = visitor.lastPath || '—';
        pathCell.append(pathEl);
        if (visitor.userAgent) {
          const ua = document.createElement('div');
          ua.className = 'a-log-ua';
          ua.textContent = visitor.userAgent;
          pathCell.append(ua);
        }
        row.append(fpCell, ipCell, geoCell, visitsCell, seenCell, pathCell);
        visitorsBody.append(row);
      }
    }
    visitorsPageEl.textContent = `第 ${page} / ${totalPages} 页 · 共 ${total} 位游客`;
    visitorsPrev.disabled = page <= 1;
    visitorsNext.disabled = page >= totalPages;
  }

  async function loadVisitors(): Promise<void> {
    if (!currentToken) return;
    setMessage(visitorsStatus, '正在加载访客…');
    try {
      const response = await adminFetch(`/api/v1/admin/visitors?page=${visitorsPage}&pageSize=${VISITORS_PAGE_SIZE}`);
      if (!response.ok) {
        if (response.status !== 401) setMessage(visitorsStatus, `读取访客失败（HTTP ${response.status}）`, 'error');
        return;
      }
      const payload = (await response.json()) as {
        visitors?: unknown;
        pagination?: { page?: unknown; totalPages?: unknown; total?: unknown };
        totalVisits?: unknown;
      } | null;
      const visitors = payload?.visitors;
      if (!Array.isArray(visitors)) {
        setMessage(visitorsStatus, '读取访客失败：响应格式不正确', 'error');
        return;
      }
      const pagination = payload?.pagination ?? {};
      const total = typeof pagination.total === 'number' ? pagination.total : visitors.length;
      const totalPages = typeof pagination.totalPages === 'number' && pagination.totalPages >= 1 ? pagination.totalPages : 1;
      const page = typeof pagination.page === 'number' && pagination.page >= 1 ? pagination.page : 1;
      const totalVisits = typeof payload?.totalVisits === 'number' ? payload.totalVisits : 0;
      visitorsPage = page;
      renderVisitors(visitors as VisitorItem[], total, totalVisits, page, totalPages);
      setMessage(visitorsStatus, '');
    } catch {
      setMessage(visitorsStatus, '读取访客失败：网络或接口不可用', 'error');
    }
  }

  function switchView(view: AdminView): void {
    currentView = view;
    for (const button of navButtons) {
      const active = button.dataset.adminView === view;
      button.classList.toggle('is-active', active);
      if (active) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    }
    viewSite.hidden = view !== 'site';
    viewStats.hidden = view !== 'stats';
    viewLinks.hidden = view !== 'links';
    viewLogs.hidden = view !== 'logs';
    viewVisitors.hidden = view !== 'visitors';
    const titles: Record<AdminView, string> = { site: '站点信息', stats: '热度管理', links: '短链映射', logs: '操作日志', visitors: '访客统计' };
    document.title = `${titles[view]} · 站点后台`;
    if (view === 'logs') void loadLogs();
    if (view === 'stats') void loadStats();
    if (view === 'links') void loadLinks();
    if (view === 'visitors') void loadVisitors();
  }

  function toCountMap(value: unknown): Record<string, number> {
    const result: Record<string, number> = {};
    if (typeof value !== 'object' || value === null) return result;
    for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
      if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 0) result[key] = raw;
    }
    return result;
  }

  async function loadManifestPosts(): Promise<ManifestPost[]> {
    if (manifestPosts) return manifestPosts;
    const response = await fetch('/data/posts.json', { cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const payload: unknown = await response.json();
    const posts = (payload as { posts?: unknown } | null)?.posts;
    if (!Array.isArray(posts)) throw new Error('manifest 格式不正确');
    const list: ManifestPost[] = [];
    for (const item of posts) {
      if (typeof item !== 'object' || item === null) continue;
      const record = item as Record<string, unknown>;
      if (typeof record.slug !== 'string' || typeof record.title !== 'string') continue;
      const tags = Array.isArray(record.tags)
        ? record.tags.filter((tag): tag is string => typeof tag === 'string')
        : [];
      list.push({ slug: record.slug, title: record.title, tags });
    }
    manifestPosts = list;
    return list;
  }

  function tagCountsMap(posts: ManifestPost[]): Map<string, number> {
    const counts = new Map<string, number>();
    for (const post of posts) {
      for (const tag of post.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
    return counts;
  }

  function allTagNames(posts: ManifestPost[]): string[] {
    const tagCounts = tagCountsMap(posts);
    return [...new Set([...tagCounts.keys(), ...Object.keys(statsTags)])].sort(
      (a, b) => (tagCounts.get(b) ?? 0) - (tagCounts.get(a) ?? 0) || a.localeCompare(b, 'zh-CN'),
    );
  }

  function syncStatsValues(posts: ManifestPost[], viewsMap: Record<string, number>, tagsMap: Record<string, number>): void {
    statsViewValues = {};
    for (const post of posts) statsViewValues[post.slug] = String(viewsMap[post.slug] ?? 0);
    statsTagValues = {};
    for (const name of allTagNames(posts)) statsTagValues[name] = String(tagsMap[name] ?? 0);
  }

  function renderStats(posts: ManifestPost[]): void {
    const tagCounts = tagCountsMap(posts);
    const tagNames = allTagNames(posts);
    for (const post of posts) {
      if (!(post.slug in statsViewValues)) statsViewValues[post.slug] = String(statsViews[post.slug] ?? 0);
    }
    for (const name of tagNames) {
      if (!(name in statsTagValues)) statsTagValues[name] = String(statsTags[name] ?? 0);
    }

    // 标签筛选下拉（文章列表用）
    const previousTag = statsArticleTag.value;
    statsArticleTag.replaceChildren();
    const allOption = document.createElement('option');
    allOption.value = '';
    allOption.textContent = '全部标签';
    statsArticleTag.append(allOption);
    for (const name of [...tagCounts.keys()].sort((a, b) => a.localeCompare(b, 'zh-CN'))) {
      const option = document.createElement('option');
      option.value = name;
      option.textContent = name;
      statsArticleTag.append(option);
    }
    statsArticleTag.value = tagNames.includes(previousTag) ? previousTag : '';

    // 文章热度：搜索 + 标签筛选 + 分页
    const query = statsArticleSearch.value.trim().toLowerCase();
    const selectedTag = statsArticleTag.value;
    const filteredPosts = posts.filter((post) => {
      if (selectedTag && !post.tags.includes(selectedTag)) return false;
      if (!query) return true;
      return post.title.toLowerCase().includes(query) || post.slug.toLowerCase().includes(query);
    });
    const totalArticlePages = Math.max(1, Math.ceil(filteredPosts.length / STATS_PAGE_SIZE));
    statsArticlesPage = Math.min(Math.max(1, statsArticlesPage), totalArticlePages);
    const articleSlice = filteredPosts.slice(
      (statsArticlesPage - 1) * STATS_PAGE_SIZE,
      statsArticlesPage * STATS_PAGE_SIZE,
    );
    statsViewsBody.replaceChildren();
    if (articleSlice.length === 0) {
      const row = document.createElement('tr');
      const cell = document.createElement('td');
      cell.colSpan = 5;
      cell.className = 'a-stat-empty';
      cell.textContent = '没有匹配的文章';
      row.append(cell);
      statsViewsBody.append(row);
    } else {
      for (const post of articleSlice) {
        const row = document.createElement('tr');
        const titleCell = document.createElement('td');
        titleCell.textContent = post.title;
        const slugCell = document.createElement('td');
        const slug = document.createElement('span');
        slug.className = 'a-stat-slug';
        slug.textContent = post.slug;
        slugCell.append(slug);
        const tagsCell = document.createElement('td');
        const tagsWrap = document.createElement('div');
        tagsWrap.className = 'a-stat-tags';
        for (const tag of post.tags) {
          const tagEl = document.createElement('span');
          tagEl.className = 'a-stat-tag';
          tagEl.textContent = tag;
          tagsWrap.append(tagEl);
        }
        tagsCell.append(tagsWrap);
        const viewsCell = document.createElement('td');
        const input = document.createElement('input');
        input.type = 'number';
        input.min = '0';
        input.max = '1000000000';
        input.step = '1';
        input.className = 'a-stat-input';
        input.dataset.statSlug = post.slug;
        input.value = statsViewValues[post.slug] ?? '0';
        input.setAttribute('aria-label', `${post.title} 展示阅读量`);
        viewsCell.append(input);
        const realCell = document.createElement('td');
        const realCount = document.createElement('span');
        realCount.className = 'a-stat-count';
        realCount.textContent = String(statsRealViews[post.slug] ?? 0);
        realCell.append(realCount);
        row.append(titleCell, slugCell, tagsCell, realCell, viewsCell);
        statsViewsBody.append(row);
      }
    }
    statsArticlesSummary.textContent = `共 ${filteredPosts.length} 篇`;
    statsArticlesPageEl.textContent = `第 ${statsArticlesPage} / ${totalArticlePages} 页`;
    statsArticlesPrev.disabled = statsArticlesPage <= 1;
    statsArticlesNext.disabled = statsArticlesPage >= totalArticlePages;

    // 标签热度：搜索 + 分页
    const tagQuery = statsTagSearch.value.trim().toLowerCase();
    const filteredTags = tagNames.filter((name) => !tagQuery || name.toLowerCase().includes(tagQuery));
    const totalTagPages = Math.max(1, Math.ceil(filteredTags.length / STATS_PAGE_SIZE));
    statsTagsPage = Math.min(Math.max(1, statsTagsPage), totalTagPages);
    const tagSlice = filteredTags.slice((statsTagsPage - 1) * STATS_PAGE_SIZE, statsTagsPage * STATS_PAGE_SIZE);
    statsTagsBody.replaceChildren();
    if (tagSlice.length === 0) {
      const row = document.createElement('tr');
      const cell = document.createElement('td');
      cell.colSpan = 4;
      cell.className = 'a-stat-empty';
      cell.textContent = '没有匹配的标签';
      row.append(cell);
      statsTagsBody.append(row);
    } else {
      for (const name of tagSlice) {
        const row = document.createElement('tr');
        const nameCell = document.createElement('td');
        const tagEl = document.createElement('span');
        tagEl.className = 'a-stat-tag';
        tagEl.textContent = name;
        nameCell.append(tagEl);
        const countCell = document.createElement('td');
        const count = document.createElement('span');
        count.className = 'a-stat-count';
        count.textContent = `${tagCounts.get(name) ?? 0} 篇`;
        countCell.append(count);
        const viewsCell = document.createElement('td');
        const input = document.createElement('input');
        input.type = 'number';
        input.min = '0';
        input.max = '1000000000';
        input.step = '1';
        input.className = 'a-stat-input';
        input.dataset.statTag = name;
        input.value = statsTagValues[name] ?? '0';
        input.setAttribute('aria-label', `${name} 展示热度`);
        viewsCell.append(input);
        const realCell = document.createElement('td');
        const realCount = document.createElement('span');
        realCount.className = 'a-stat-count';
        realCount.textContent = String(statsRealTags[name] ?? 0);
        realCell.append(realCount);
        row.append(nameCell, countCell, realCell, viewsCell);
        statsTagsBody.append(row);
      }
    }
    statsTagsSummary.textContent = `共 ${filteredTags.length} 个标签`;
    statsTagsPageEl.textContent = `第 ${statsTagsPage} / ${totalTagPages} 页`;
    statsTagsPrev.disabled = statsTagsPage <= 1;
    statsTagsNext.disabled = statsTagsPage >= totalTagPages;
  }

  async function loadStats(): Promise<void> {
    if (!currentToken) return;
    setMessage(statsStatus, '正在读取热度数据…');
    try {
      const [posts, response] = await Promise.all([loadManifestPosts(), adminFetch('/api/v1/admin/stats')]);
      if (!response.ok) {
        if (response.status !== 401) setMessage(statsStatus, `读取热度失败（HTTP ${response.status}）`, 'error');
        return;
      }
      const payload = (await response.json()) as { views?: unknown; tags?: unknown; realViews?: unknown; realTags?: unknown };
      statsViews = toCountMap(payload.views);
      statsTags = toCountMap(payload.tags);
      statsRealViews = toCountMap(payload.realViews);
      statsRealTags = toCountMap(payload.realTags);
      syncStatsValues(posts, statsViews, statsTags);
      renderStats(posts);
      setMessage(statsStatus, '');
    } catch {
      setMessage(statsStatus, '读取热度失败：网络或数据不可用', 'error');
    }
  }

  function collectStatsPayload(): { views: Record<string, number>; tags: Record<string, number> } | null {
    const views: Record<string, number> = {};
    const tags: Record<string, number> = {};
    for (const [slug, raw] of Object.entries(statsViewValues)) {
      const value = Number(raw);
      if (raw.trim() === '' || !Number.isInteger(value) || value < 0 || value > 1_000_000_000) return null;
      views[slug] = value;
    }
    for (const [name, raw] of Object.entries(statsTagValues)) {
      const value = Number(raw);
      if (raw.trim() === '' || !Number.isInteger(value) || value < 0 || value > 1_000_000_000) return null;
      tags[name] = value;
    }
    return { views, tags };
  }

  async function saveStats(): Promise<void> {
    if (!currentToken) {
      showLogin('请先登录', 'error');
      return;
    }
    const payload = collectStatsPayload();
    if (!payload) {
      setMessage(statsStatus, '请输入 0 以上的整数热度值', 'error');
      return;
    }
    setMessage(statsStatus, '正在保存…');
    try {
      const response = await adminFetch('/api/v1/admin/stats', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await response.json().catch(() => null)) as { views?: unknown; tags?: unknown; realViews?: unknown; realTags?: unknown; error?: { message?: string } } | null;
      if (!response.ok) {
        if (response.status !== 401) setMessage(statsStatus, `保存失败：${data?.error?.message ?? `HTTP ${response.status}`}`, 'error');
        return;
      }
      const posts = manifestPosts ?? [];
      statsViews = toCountMap(data?.views);
      statsTags = toCountMap(data?.tags);
      statsRealViews = toCountMap(data?.realViews);
      statsRealTags = toCountMap(data?.realTags);
      syncStatsValues(posts, statsViews, statsTags);
      renderStats(posts);
      clearApiCache();
      setMessage(statsStatus, '已保存热度数据。前台刷新后即可看到新的热点文章与热门标签。', 'success');
      void loadLogs();
    } catch {
      setMessage(statsStatus, '保存失败：网络或接口不可用', 'error');
    }
  }

  function randomizeStats(): void {
    for (const slug of Object.keys(statsViewValues)) {
      statsViewValues[slug] = String(Math.floor(Math.random() * 2500) + 100);
    }
    for (const name of Object.keys(statsTagValues)) {
      statsTagValues[name] = String(Math.floor(Math.random() * 800) + 30);
    }
    renderStats(manifestPosts ?? []);
    setMessage(statsStatus, '已随机填充假数据（尚未保存），点击「保存热度数据」生效。');
  }
  function showConsole(): void {
    loginView.hidden = true;
    consoleView.hidden = false;
    switchView(currentView);
    void loadSite();
    void loadLogs();
  }

  loginForm.addEventListener('submit', (event) => {
    event.preventDefault();
    void (async () => {
      const password = passwordInput.value.trim();
      if (!password) {
        setMessage(loginStatus, '请输入管理令牌', 'error');
        passwordInput.focus();
        return;
      }
      setMessage(loginStatus, '正在登录…');
      try {
        const response = await fetch('/api/v1/admin/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password }),
        });
        const payload: unknown = await response.json().catch(() => null);
        if (!response.ok) {
          setMessage(loginStatus, response.status === 401 ? '管理令牌不正确' : '登录失败，请稍后重试', 'error');
          return;
        }
        const data = payload as { token?: unknown; expiresAt?: unknown } | null;
        if (typeof data?.token !== 'string' || typeof data.expiresAt !== 'string') {
          setMessage(loginStatus, '登录失败：响应格式不正确', 'error');
          return;
        }
        currentToken = data.token;
        try {
          const stored: StoredSession = { token: data.token, expiresAt: data.expiresAt };
          window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(stored));
        } catch {
          // 会话存储不可用时，刷新页面后需要重新登录
        }
        passwordInput.value = '';
        setMessage(loginStatus, '');
        showConsole();
      } catch {
        setMessage(loginStatus, '登录失败：网络不可用', 'error');
      }
    })();
  });

  siteForm.addEventListener('submit', (event) => {
    event.preventDefault();
    void (async () => {
      if (!currentToken) {
        showLogin('请先登录', 'error');
        return;
      }
      setMessage(siteStatus, '正在保存…');
      try {
        const response = await adminFetch('/api/v1/admin/site', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: titleInput.value,
            description: descriptionInput.value,
            author: authorInput.value,
            url: urlInput.value,
          }),
        });
        const payload: unknown = await response.json().catch(() => null);
        if (!response.ok) {
          if (response.status !== 401) {
            const message = (payload as { error?: { message?: string } } | null)?.error?.message;
            setMessage(siteStatus, `保存失败：${message ?? `HTTP ${response.status}`}`, 'error');
          }
          return;
        }
        const saved = (payload as { site?: Partial<SiteInfo> } | null)?.site;
        if (saved) {
          if (typeof saved.title === 'string') titleInput.value = saved.title;
          if (typeof saved.description === 'string') descriptionInput.value = saved.description;
          if (typeof saved.author === 'string') authorInput.value = saved.author;
          if (typeof saved.url === 'string') urlInput.value = saved.url;
        }
        clearApiCache();
        setMessage(siteStatus, '已保存。刷新前台页面即可看到最新站点信息。', 'success');
        void loadLogs();
      } catch {
        setMessage(siteStatus, '保存失败：网络或接口不可用', 'error');
      }
    })();
  });

  siteReload.addEventListener('click', () => { void loadSite(); });
  logsRefresh.addEventListener('click', () => { void loadLogs(); });
  logsPrev.addEventListener('click', () => {
    if (logsPage > 1) {
      logsPage -= 1;
      void loadLogs();
    }
  });
  logsNext.addEventListener('click', () => {
    logsPage += 1;
    void loadLogs();
  });
  statsReload.addEventListener('click', () => { void loadStats(); });
  statsSave.addEventListener('click', () => { void saveStats(); });
  statsRandom.addEventListener('click', randomizeStats);
  statsArticleSearch.addEventListener('input', () => {
    statsArticlesPage = 1;
    renderStats(manifestPosts ?? []);
  });
  statsArticleTag.addEventListener('change', () => {
    statsArticlesPage = 1;
    renderStats(manifestPosts ?? []);
  });
  statsTagSearch.addEventListener('input', () => {
    statsTagsPage = 1;
    renderStats(manifestPosts ?? []);
  });
  statsArticlesPrev.addEventListener('click', () => {
    if (statsArticlesPage > 1) {
      statsArticlesPage -= 1;
      renderStats(manifestPosts ?? []);
    }
  });
  statsArticlesNext.addEventListener('click', () => {
    statsArticlesPage += 1;
    renderStats(manifestPosts ?? []);
  });
  statsTagsPrev.addEventListener('click', () => {
    if (statsTagsPage > 1) {
      statsTagsPage -= 1;
      renderStats(manifestPosts ?? []);
    }
  });
  statsTagsNext.addEventListener('click', () => {
    statsTagsPage += 1;
    renderStats(manifestPosts ?? []);
  });
  statsViewsBody.addEventListener('input', (event) => {
    const input = event.target as HTMLInputElement;
    const slug = input.dataset.statSlug;
    if (slug) statsViewValues[slug] = input.value;
  });
  statsTagsBody.addEventListener('input', (event) => {
    const input = event.target as HTMLInputElement;
    const name = input.dataset.statTag;
    if (name) statsTagValues[name] = input.value;
  });
  visitorsRefresh.addEventListener('click', () => { void loadVisitors(); });
  visitorsPrev.addEventListener('click', () => {
    if (visitorsPage > 1) {
      visitorsPage -= 1;
      void loadVisitors();
    }
  });
  visitorsNext.addEventListener('click', () => {
    visitorsPage += 1;
    void loadVisitors();
  });
  for (const button of navButtons) {
    button.addEventListener('click', () => {
      const view = button.dataset.adminView;
      switchView(view === 'links' || view === 'logs' || view === 'stats' || view === 'visitors' ? view : 'site');
    });
  }
  linkReset.addEventListener('click', () => {
    resetLinkForm();
    setMessage(linkStatus, '已取消编辑。');
    linkKeyInput.focus();
  });
  linksRefresh.addEventListener('click', () => { void loadLinks(); });
  linksSearch.addEventListener('input', () => {
    window.clearTimeout(linksSearchTimer);
    linksSearchTimer = window.setTimeout(() => {
      linksPage = 1;
      void loadLinks();
    }, 250);
  });
  linksStatusFilter.addEventListener('change', () => {
    linksPage = 1;
    void loadLinks();
  });
  linksPrev.addEventListener('click', () => {
    if (linksPage > 1) {
      linksPage -= 1;
      void loadLinks();
    }
  });
  linksNext.addEventListener('click', () => {
    linksPage += 1;
    void loadLinks();
  });
  linkForm.addEventListener('submit', (event) => {
    event.preventDefault();
    void (async () => {
      const key = linkKeyInput.value.trim();
      const url = linkUrlInput.value.trim();
      const isEditing = linkKeyInput.readOnly;
      if (key.length < 1 || key.length > 80 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(key)) {
        setMessage(linkStatus, '短链名称需为 1–80 位小写字母、数字或连字符。', 'error');
        linkKeyInput.focus();
        return;
      }
      let validTarget = false;
      try {
        const parsed = new URL(url);
        validTarget = parsed.protocol === 'http:' || parsed.protocol === 'https:';
      } catch {
        validTarget = false;
      }
      if (!validTarget) {
        setMessage(linkStatus, '目标 URL 必须是完整的 http:// 或 https:// 地址。', 'error');
        linkUrlInput.focus();
        return;
      }
      setMessage(linkStatus, '正在保存…');
      try {
        const response = await adminFetch('/api/v1/admin/links', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ key, url }),
        });
        let payload: { error?: { message?: unknown } } | null = null;
        try { payload = (await response.json()) as { error?: { message?: unknown } } | null; } catch { payload = null; }
        if (!response.ok) {
          if (response.status !== 401) {
            const detail = payload?.error?.message;
            setMessage(linkStatus, typeof detail === 'string' ? `保存失败：${detail}` : `保存失败（HTTP ${response.status}）`, 'error');
          }
          return;
        }
        resetLinkForm();
        if (!isEditing) {
          linksSearch.value = '';
          linksStatusFilter.value = 'all';
        }
        linksPage = 1;
        setMessage(linkStatus, `${isEditing ? '已更新' : '已新增'}短链 /go/${key}，立即生效。`, 'success');
        await loadLinks();
      } catch {
        setMessage(linkStatus, '保存失败：网络不可用', 'error');
      }
    })();
  });
  linksBody.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const button = target.closest<HTMLButtonElement>('button[data-link-action]');
    if (!button) return;
    const action = button.dataset.linkAction;
    const key = button.dataset.linkKey ?? '';
    if (action === 'edit') {
      const link = linkItems.find((item) => item.key === key);
      if (!link) return;
      linkKeyInput.value = link.key;
      linkKeyInput.readOnly = true;
      linkUrlInput.value = link.url;
      linkReset.hidden = false;
      setMessage(linkStatus, `正在编辑 /go/${key}：修改目标后保存即可。`);
      linkUrlInput.focus();
      linkUrlInput.scrollIntoView({ block: 'nearest' });
      return;
    }
    if (action === 'toggle') {
      const link = linkItems.find((item) => item.key === key);
      if (!link) return;
      const enabled = !link.enabled;
      void (async () => {
        setMessage(linksStatus, enabled ? '正在启用短链…' : '正在停用短链…');
        try {
          const response = await adminFetch(`/api/v1/admin/links/${encodeURIComponent(key)}/status`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ enabled }),
          });
          if (!response.ok) {
            if (response.status !== 401) {
              const text = response.status === 404 ? '映射不存在或已被删除' : `HTTP ${response.status}`;
              setMessage(linksStatus, `${enabled ? '启用' : '停用'}失败：${text}`, 'error');
            }
            return;
          }
          linksPage = 1;
          await loadLinks();
          setMessage(linksStatus, `${enabled ? '已启用' : '已停用'}短链 /go/${key}。`, 'success');
        } catch {
          setMessage(linksStatus, `${enabled ? '启用' : '停用'}失败：网络不可用`, 'error');
        }
      })();
      return;
    }
    if (action === 'delete') {
      if (!window.confirm(`确定删除短链 /go/${key} 吗？删除后该短链会失效。`)) return;
      void (async () => {
        setMessage(linksStatus, '正在删除…');
        try {
          const response = await adminFetch(`/api/v1/admin/links/${encodeURIComponent(key)}`, { method: 'DELETE' });
          if (!response.ok) {
            if (response.status !== 401) {
              const text = response.status === 404 ? '映射不存在或已被删除' : `HTTP ${response.status}`;
              setMessage(linksStatus, `删除失败：${text}`, 'error');
            }
            return;
          }
          if (linkKeyInput.readOnly && linkKeyInput.value === key) resetLinkForm();
          await loadLinks();
          setMessage(linksStatus, `已删除短链 /go/${key}。`, 'success');
        } catch {
          setMessage(linksStatus, '删除失败：网络不可用', 'error');
        }
      })();
    }
  });
  logoutButton.addEventListener('click', () => {
    void (async () => {
      if (currentToken) {
        try {
          await fetch('/api/v1/admin/logout', {
            method: 'POST',
            headers: { Authorization: `Bearer ${currentToken}` },
          });
        } catch {
          // 退出失败也清理本地会话
        }
      }
      showLogin('已退出登录', 'success');
    })();
  });

  const stored = readStoredSession();
  if (stored) {
    currentToken = stored.token;
    showConsole();
  } else {
    showLogin();
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initAdmin, { once: true });
} else {
  initAdmin();
}
