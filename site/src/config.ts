// 默认与站点同源，使用相对路径；仅本地开发需要时可用 PUBLIC_API_BASE 覆盖。
const rawApiBase = import.meta.env.PUBLIC_API_BASE?.trim() || '';

function positiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export const siteConfig = {
  title: '蜉蝣',
  description: 'Futurvo 的技术与项目记录',
  author: 'Futurvo',
  url: 'https://blog.example.com',
  apiBase: rawApiBase.replace(/\/+$/, ''),
  latestLimit: positiveInt(import.meta.env.PUBLIC_PAGE_SIZE, 10),
  archivePageSize: positiveInt(import.meta.env.PUBLIC_ARCHIVE_PAGE_SIZE, 10),
  hotLimit: 5,
  tagLimit: 8,
} as const;
