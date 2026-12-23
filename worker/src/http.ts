import type { Context } from 'hono';
import type { Env } from './env';
import { ERROR_MESSAGES, MAX_BODY_BYTES, type ApiErrorCode } from './constants';
import { isPlainObject } from './validation';

export function apiHeaders(
  origin: string | null,
  originAllowed: boolean,
  extra?: Record<string, string>,
): Headers {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    Vary: 'Origin',
  });
  if (origin && originAllowed) {
    headers.set('Access-Control-Allow-Origin', origin);
  }
  if (extra) {
    for (const [name, value] of Object.entries(extra)) headers.set(name, value);
  }
  return headers;
}

export function apiJson(
  body: unknown,
  status: number,
  origin: string | null,
  originAllowed: boolean,
  extra?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: apiHeaders(origin, originAllowed, extra),
  });
}

export function apiError(
  code: ApiErrorCode,
  status: number,
  origin: string | null,
  originAllowed: boolean,
  extra?: Record<string, string>,
): Response {
  return apiJson(
    { error: { code, message: ERROR_MESSAGES[code] } },
    status,
    origin,
    originAllowed,
    extra,
  );
}

export function preflightResponse(origin: string | null): Response {
  const headers = new Headers({
    'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    Vary: 'Origin',
  });
  if (origin) headers.set('Access-Control-Allow-Origin', origin);
  return new Response(null, { status: 204, headers });
}

export function methodNotAllowed(
  allow: string,
  origin: string | null,
  originAllowed: boolean,
): Response {
  return apiError('METHOD_NOT_ALLOWED', 405, origin, originAllowed, { Allow: allow });
}

export interface JsonBodyResult {
  ok: boolean;
  value?: Record<string, unknown>;
  code?: 'INVALID_JSON' | 'PAYLOAD_TOO_LARGE';
}

export async function readJsonObjectBody(request: Request): Promise<JsonBodyResult> {
  const contentLength = request.headers.get('Content-Length');
  if (contentLength !== null) {
    const declared = Number(contentLength);
    if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
      return { ok: false, code: 'PAYLOAD_TOO_LARGE' };
    }
  }

  let buffer: ArrayBuffer;
  try {
    buffer = await request.arrayBuffer();
  } catch {
    return { ok: false, code: 'INVALID_JSON' };
  }
  if (buffer.byteLength > MAX_BODY_BYTES) {
    return { ok: false, code: 'PAYLOAD_TOO_LARGE' };
  }

  const contentType = request.headers.get('Content-Type');
  if (!contentType) return { ok: false, code: 'INVALID_JSON' };
  const mediaType = contentType.split(';')[0]?.trim().toLowerCase();
  if (mediaType !== 'application/json') return { ok: false, code: 'INVALID_JSON' };
  if (buffer.byteLength === 0) return { ok: false, code: 'INVALID_JSON' };

  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    return { ok: false, code: 'INVALID_JSON' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, code: 'INVALID_JSON' };
  }
  if (!isPlainObject(parsed)) return { ok: false, code: 'INVALID_JSON' };
  return { ok: true, value: parsed };
}
export interface AppVariables {
  origin: string | null;
  originAllowed: boolean;
}

export type AppEnv = { Bindings: Env; Variables: AppVariables };

export type ApiHandler = (
  request: Request,
  url: URL,
  env: Env,
  origin: string | null,
  originAllowed: boolean,
) => Promise<Response>;

type FourArgApiHandler = (
  request: Request,
  env: Env,
  origin: string | null,
  originAllowed: boolean,
) => Promise<Response>;

// 有些接口不需要 URL，维持旧的四参数签名；按声明参数个数适配。
export function honoHandler(handler: ApiHandler | FourArgApiHandler) {
  return (c: Context<AppEnv>): Promise<Response> => {
    const origin = c.get('origin');
    const originAllowed = c.get('originAllowed');
    if (handler.length === 4) {
      return (handler as FourArgApiHandler)(c.req.raw, c.env, origin, originAllowed);
    }
    const url = new URL(c.req.url);
    return (handler as ApiHandler)(c.req.raw, url, c.env, origin, originAllowed);
  };
}
