export const SERVICE_NAME = 'futurvo-blog-views';
export const SERVICE_VERSION = '1';
export const SITE_CONFIG_KEY = 'site:config';
export const ADMIN_SESSION_PREFIX = 'admin:session:';
export const ADMIN_SESSION_TTL_SECONDS = 8 * 60 * 60;
export const DEFAULT_ALLOWED_ORIGINS = [
  'http://localhost:4321',
  'http://127.0.0.1:4321',
];
export const HOME_URL = '/';
export const MAX_BODY_BYTES = 2048;
export const HTML_SECURITY_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy':
    "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
};

export type ApiErrorCode =
  | 'INVALID_SLUG'
  | 'INVALID_URL'
  | 'INVALID_STATUS'
  | 'INVALID_TAGS'
  | 'INVALID_QUERY'
  | 'UNAUTHORIZED'
  | 'INVALID_SITE_CONFIG'
  | 'INVALID_STATS'
  | 'INVALID_VISIT'
  | 'INVALID_JSON'
  | 'PAYLOAD_TOO_LARGE'
  | 'ORIGIN_NOT_ALLOWED'
  | 'METHOD_NOT_ALLOWED'
  | 'NOT_FOUND'
  | 'INTERNAL_ERROR'
  | 'SERVICE_UNAVAILABLE';

export const ERROR_MESSAGES: Record<ApiErrorCode, string> = {
  INVALID_SLUG: 'slug 格式不合法',
  INVALID_URL: 'url 格式不合法',
  INVALID_STATUS: '状态值不合法',
  INVALID_TAGS: 'tags 格式不合法',
  INVALID_QUERY: '查询参数不合法',
  UNAUTHORIZED: '未授权：请检查管理令牌',
  INVALID_SITE_CONFIG: '站点配置格式不合法',
  INVALID_STATS: '热度数据格式不合法',
  INVALID_VISIT: '访客信息格式不合法',
  INVALID_JSON: '请求体不是合法 JSON',
  PAYLOAD_TOO_LARGE: '请求体过大',
  ORIGIN_NOT_ALLOWED: '来源不被允许',
  METHOD_NOT_ALLOWED: '请求方法不被允许',
  NOT_FOUND: '接口不存在',
  INTERNAL_ERROR: '服务暂时不可用',
  SERVICE_UNAVAILABLE: '服务暂时不可用',
};
