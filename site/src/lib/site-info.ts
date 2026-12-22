export interface SiteInfo {
  title: string;
  description: string;
  author: string;
  url: string;
}

export const EMPTY_SITE_INFO: SiteInfo = { title: '', description: '', author: '', url: '' };

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function normalizeSiteInfo(value: unknown): SiteInfo {
  if (typeof value !== 'object' || value === null) return { ...EMPTY_SITE_INFO };
  const record = value as Record<string, unknown>;
  return {
    title: asString(record.title),
    description: asString(record.description),
    author: asString(record.author),
    url: asString(record.url),
  };
}

let cached: Promise<SiteInfo> | null = null;

async function loadSiteInfo(): Promise<SiteInfo> {
  // 测试/本机构建可注入；生产构建由 pages.yml 通过 SITE_INFO_API_BASE 从 Worker 接口读取
  const inline = process.env.SITE_INFO_JSON?.trim();
  if (inline) {
    try {
      return normalizeSiteInfo(JSON.parse(inline));
    } catch {
      return { ...EMPTY_SITE_INFO };
    }
  }
  const apiBase = process.env.SITE_INFO_API_BASE?.trim();
  if (!apiBase) return { ...EMPTY_SITE_INFO };
  try {
    const response = await fetch(`${apiBase.replace(/\/+$/, '')}/api/v1/site`, {
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) return { ...EMPTY_SITE_INFO };
    const payload: unknown = await response.json();
    if (typeof payload === 'object' && payload !== null && 'site' in payload) {
      return normalizeSiteInfo((payload as { site?: unknown }).site);
    }
    return { ...EMPTY_SITE_INFO };
  } catch {
    return { ...EMPTY_SITE_INFO };
  }
}

export function getBuildSiteInfo(): Promise<SiteInfo> {
  if (!cached) cached = loadSiteInfo();
  return cached;
}
