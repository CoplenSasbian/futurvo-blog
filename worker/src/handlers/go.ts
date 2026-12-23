import linksRaw from '../links.json';
import type { Env } from '../env';
import { HOME_URL, HTML_SECURITY_HEADERS } from '../constants';
import { escapeHtml, isValidSlug, validateLinkConfig } from '../validation';
import { incrementLinkClick } from '../services/data';
import { findLinkMappingTarget } from '../services/link-mappings';

const linksValidation = validateLinkConfig(linksRaw);
const linksConfig = linksValidation.ok ? linksValidation.config : null;
const PROMPT_CLOSE_SCRIPT = 'document.getElementById("close-page").addEventListener("click",()=>window.close());';
const PROMPT_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; script-src 'sha256-SEs/8mrHIuB0XpLVXq0N7QwVk+3xVf4n6eUvS/CzfQc='; base-uri 'none'; form-action 'none'";

function htmlPage(title: string, body: string): string {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)}</title>
<style>
:root { color-scheme: light dark; }
* { box-sizing: border-box; }
body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; line-height: 1.6; background: #f6f7f9; color: #1f2328; }
main { width: min(100%, 640px); padding: 28px; border-radius: 12px; background: #fff; border: 1px solid #d0d7de; box-shadow: 0 8px 24px rgb(0 0 0 / 6%); }
h1 { margin: 0 0 12px; font-size: 1.35rem; }
p { margin: 0 0 16px; }
.target { display: block; padding: 10px 12px; border-radius: 8px; background: #f0f2f5; word-break: break-all; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 0.92rem; }
.actions { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 20px; }
a, .link-button { color: #0969da; }
.button { display: inline-block; padding: 8px 16px; border-radius: 8px; background: #0969da; color: #fff; text-decoration: none; }
.link-button { padding: 0; border: 0; background: transparent; font: inherit; cursor: pointer; }
@media (prefers-color-scheme: dark) { body { background: #0d1117; color: #e6edf3; } main { background: #161b22; border-color: #30363d; } .target { background: #21262d; } a, .link-button { color: #58a6ff; } .button { background: #1f6feb; color: #fff; } }
</style>
</head>
<body>
<main>
${body}
</main>
</body>
</html>`;
}

function htmlResponse(
  html: string,
  status: number,
  extraHeaders?: Record<string, string>,
): Response {
  const headers = new Headers({
    'Content-Type': 'text/html; charset=utf-8',
    ...HTML_SECURITY_HEADERS,
  });
  if (extraHeaders) {
    for (const [name, value] of Object.entries(extraHeaders)) headers.set(name, value);
  }
  return new Response(html, { status, headers });
}

function goNotFoundResponse(): Response {
  return htmlResponse(
    htmlPage(
      '链接不存在',
      `<h1>链接不存在或已失效</h1>
<p>这个映射链接未配置或已被移除。</p>
<p><a href="${HOME_URL}">返回蜉蝣首页</a></p>`,
    ),
    404,
  );
}

function goPromptResponse(key: string, target: string): Response {
  const safeKey = encodeURIComponent(key);
  return htmlResponse(
    htmlPage(
      '即将离开本站',
      `<h1>即将离开蜉蝣</h1>
<p>你即将前往以下外部链接：</p>
<code class="target">${escapeHtml(target)}</code>
<div class="actions">
<a class="button" href="/go/${safeKey}/confirm" rel="noopener noreferrer">继续访问</a>
<button class="link-button" type="button" id="close-page">关闭此页</button>
</div>
<script>${PROMPT_CLOSE_SCRIPT}</script>`,
    ),
    200,
    { 'Content-Security-Policy': PROMPT_CSP },
  );
}

export function goServerErrorResponse(): Response {
  return htmlResponse(
    htmlPage(
      '服务暂时不可用',
      `<h1>服务暂时不可用</h1>
<p>请稍后再试。</p>
<p><a href="${HOME_URL}">返回蜉蝣首页</a></p>`,
    ),
    500,
  );
}

export async function handleGo(
  request: Request,
  url: URL,
  env: Env,
): Promise<Response> {
  if (request.method !== 'GET') {
    return new Response('Method Not Allowed', {
      status: 405,
      headers: {
        Allow: 'GET',
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  const promptMatch = /^\/go\/([^/]+)$/.exec(url.pathname);
  const confirmMatch = /^\/go\/([^/]+)\/confirm$/.exec(url.pathname);
  if (!promptMatch && !confirmMatch) return goNotFoundResponse();

  let key: string;
  try {
    key = decodeURIComponent(promptMatch?.[1] ?? confirmMatch?.[1] ?? '');
  } catch {
    return goNotFoundResponse();
  }
  if (!isValidSlug(key)) return goNotFoundResponse();
  const stored = await findLinkMappingTarget(env.DB, key);
  if (stored && !stored.enabled) return goNotFoundResponse();
  const target = stored ? stored.target : linksConfig?.[key];
  if (!target) return goNotFoundResponse();

  if (confirmMatch) {
    try {
      await incrementLinkClick(env.DB, 'mapping', key, new Date().toISOString());
    } catch {
      // 统计失败不应阻塞跳转
    }
    return new Response(null, {
      status: 302,
      headers: {
        Location: target,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
      },
    });
  }
  return goPromptResponse(key, target);
}
