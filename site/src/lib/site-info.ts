import fs from 'node:fs/promises';
import path from 'node:path';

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
  // 测试可注入；正常构建直接读取 site/content/site.json
  const inline = process.env.SITE_INFO_JSON?.trim();
  if (inline) {
    try {
      return normalizeSiteInfo(JSON.parse(inline));
    } catch {
      return { ...EMPTY_SITE_INFO };
    }
  }
  try {
    const raw = await fs.readFile(path.resolve(process.cwd(), 'content/site.json'), 'utf8');
    return normalizeSiteInfo(JSON.parse(raw));
  } catch {
    return { ...EMPTY_SITE_INFO };
  }
}

export function getBuildSiteInfo(): Promise<SiteInfo> {
  if (!cached) cached = loadSiteInfo();
  return cached;
}
