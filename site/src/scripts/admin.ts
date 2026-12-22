export {};

interface SiteInfo { title: string; description: string; author: string; url: string; }

const TOKEN_KEY = 'futurvo-blog:admin-token';

function byId<T extends HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

function initAdmin(): void {
  const form = byId<HTMLFormElement>('site-info-form');
  if (!form) return;
  const tokenInput = byId<HTMLInputElement>('admin-token')!;
  const titleInput = byId<HTMLInputElement>('site-title')!;
  const descriptionInput = byId<HTMLTextAreaElement>('site-description')!;
  const authorInput = byId<HTMLInputElement>('site-author')!;
  const urlInput = byId<HTMLInputElement>('site-url')!;
  const status = byId<HTMLElement>('admin-status')!;
  const reloadButton = byId<HTMLButtonElement>('admin-reload');
  if (!tokenInput || !titleInput || !descriptionInput || !authorInput || !urlInput || !status) return;

  function setStatus(message: string, state: 'idle' | 'error' | 'success' = 'idle'): void {
    status.textContent = message;
    status.dataset.state = state;
  }

  try {
    tokenInput.value = window.sessionStorage.getItem(TOKEN_KEY) ?? '';
  } catch {
    // 忽略存储异常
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

  async function loadSite(): Promise<void> {
    setStatus('正在读取站点信息…');
    try {
      const response = await fetch('/api/v1/site', { cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload: unknown = await response.json();
      const site = (payload as { site?: Partial<SiteInfo> } | null)?.site ?? {};
      titleInput.value = typeof site.title === 'string' ? site.title : '';
      descriptionInput.value = typeof site.description === 'string' ? site.description : '';
      authorInput.value = typeof site.author === 'string' ? site.author : '';
      urlInput.value = typeof site.url === 'string' ? site.url : '';
      setStatus('');
    } catch {
      setStatus('读取失败：站点信息接口不可用', 'error');
    }
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void (async () => {
      const token = tokenInput.value.trim();
      if (!token) {
        setStatus('请输入管理令牌', 'error');
        tokenInput.focus();
        return;
      }
      try {
        window.sessionStorage.setItem(TOKEN_KEY, token);
      } catch {
        // 忽略存储异常
      }
      setStatus('正在保存…');
      try {
        const response = await fetch('/api/v1/admin/site', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            title: titleInput.value,
            description: descriptionInput.value,
            author: authorInput.value,
            url: urlInput.value,
          }),
        });
        const payload: unknown = await response.json().catch(() => null);
        if (!response.ok) {
          const message = (payload as { error?: { message?: string } } | null)?.error?.message;
          if (response.status === 401) setStatus('保存失败：管理令牌不正确', 'error');
          else setStatus(`保存失败：${message ?? `HTTP ${response.status}`}`, 'error');
          return;
        }
        clearApiCache();
        setStatus('已保存。刷新页面即可看到最新站点信息。', 'success');
      } catch {
        setStatus('保存失败：网络或接口不可用', 'error');
      }
    })();
  });

  reloadButton?.addEventListener('click', () => { void loadSite(); });
  void loadSite();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initAdmin, { once: true });
} else {
  initAdmin();
}
