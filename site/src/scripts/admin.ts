export {};

type AdminView = 'site' | 'logs';
interface SiteInfo { title: string; description: string; author: string; url: string; }
interface AdminLog { id: number; action: string; ip: string; country: string; region: string; city: string; colo: string; timezone: string; userAgent: string; detail: string; createdAt: string; }
interface StoredSession { token: string; expiresAt: string; }

const SESSION_KEY = 'futurvo-blog:admin-session';
const ACTION_LABELS: Record<string, string> = {
  login: '登录成功',
  login_failed: '登录失败',
  logout: '退出登录',
  site_update: '修改站点信息',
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
  const navButtons = [...document.querySelectorAll<HTMLButtonElement>('[data-admin-view]')];
  const viewSite = $('view-site');
  const viewLogs = $('view-logs');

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

  function renderLogs(logs: AdminLog[]): void {
    logsBody.replaceChildren();
    logCount.textContent = String(logs.length);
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
      const response = await adminFetch('/api/v1/admin/logs?limit=50');
      if (!response.ok) {
        if (response.status !== 401) setMessage(logsStatus, `读取日志失败（HTTP ${response.status}）`, 'error');
        return;
      }
      const payload: unknown = await response.json();
      const logs = (payload as { logs?: unknown } | null)?.logs;
      if (!Array.isArray(logs)) {
        setMessage(logsStatus, '读取日志失败：响应格式不正确', 'error');
        return;
      }
      renderLogs(logs as AdminLog[]);
      setMessage(logsStatus, '');
    } catch {
      setMessage(logsStatus, '读取日志失败：网络不可用', 'error');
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
    viewLogs.hidden = view !== 'logs';
    document.title = view === 'logs' ? '操作日志 · 站点后台' : '站点信息 · 站点后台';
    if (view === 'logs') void loadLogs();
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
  for (const button of navButtons) {
    button.addEventListener('click', () => switchView(button.dataset.adminView === 'logs' ? 'logs' : 'site'));
  }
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
