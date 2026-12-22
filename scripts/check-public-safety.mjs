#!/usr/bin/env node
// 公开仓库安全检查：确保模板仓库里不出现真实域名、D1/Cloudflare 配置、Token 或本机信息。
// 运行：npm run check:public
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const failures = [];
const fail = (file, message) => failures.push(`${file}: ${message}`);
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const exists = (file) => fs.existsSync(path.join(root, file));

// 只有上游模板仓库需要执行这套"占位符"检查；Fork 出的个人博客需要写真实域名和 D1 配置，不适用。
const TEMPLATE_REPO = 'CoplenSasbian/futurvo-blog';
function isTemplateRepo() {
  const fromEnv = process.env.GITHUB_REPOSITORY;
  if (fromEnv) return fromEnv.toLowerCase() === TEMPLATE_REPO.toLowerCase();
  try {
    const url = execFileSync('git', ['remote', 'get-url', 'origin'], { cwd: root, encoding: 'utf8' })
      .trim()
      .toLowerCase()
      .replace(/\.git$/, '')
      .replace(/\/$/, '');
    return url.endsWith(`github.com/${TEMPLATE_REPO.toLowerCase()}`);
  } catch {
    return false;
  }
}
if (!isTemplateRepo()) {
  console.log('非上游模板仓库（fork / 个人博客），跳过模板占位符安全检查。');
  process.exit(0);
}

const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
  cwd: root,
  encoding: 'utf8',
})
  .split('\0')
  .filter(Boolean);

// 1. 绝不能进入公开仓库的文件
const forbiddenPaths = [
  [/(^|\/)\.env(?:\.|$)/i, '.env 文件'],
  [/(^|\/)\.dev\.vars(?:\.|$)/i, '.dev.vars 文件'],
  [/(^|\/)\.wrangler\//, '.wrangler 本地缓存'],
  [/^worker\/wrangler\.(?!jsonc$).*$/i, '除模板 worker/wrangler.jsonc 以外的 wrangler 配置'],
  [/\.(pem|key|p12|pfx)$/i, '证书/私钥文件'],
];
for (const file of files) {
  for (const [pattern, label] of forbiddenPaths) {
    if (pattern.test(file)) fail(file, `禁止提交${label}`);
  }
}

// 2. .gitignore 必须忽略敏感文件
const ignoreLines = exists('.gitignore')
  ? read('.gitignore').split(/\r?\n/).map((line) => line.trim())
  : [];
for (const required of ['.env', '.dev.vars', '.wrangler/', 'worker/wrangler.prod.jsonc']) {
  if (!ignoreLines.includes(required)) fail('.gitignore', `缺少忽略规则 ${required}`);
}

// 3. 站点域名：模板仓库（存在 .template-repo 标记）必须保持 example.com 占位符；
//    README 不能泄露真实站点域名；站点配置必须与 CNAME 一致。
const PLACEHOLDER_DOMAIN = 'blog.example.com';
const siteDomain = exists('site/public/CNAME') ? read('site/public/CNAME').trim().toLowerCase() : '';
const readme = exists('README.md') ? read('README.md') : '';
if (!siteDomain) fail('site/public/CNAME', '缺少站点域名');
if (siteDomain !== PLACEHOLDER_DOMAIN) {
  fail('site/public/CNAME', `模板仓库的站点域名必须保持占位符 ${PLACEHOLDER_DOMAIN}`);
}
const expectedSiteUrl = `https://${siteDomain}`;
for (const [file, snippet] of [
  ['site/public/robots.txt', `Sitemap: ${expectedSiteUrl}/sitemap.xml`],
  ['site/src/config.ts', `url: '${expectedSiteUrl}'`],
  ['site/astro.config.mjs', `const SITE_URL = '${expectedSiteUrl}'`],
]) {
  if (!exists(file) || !read(file).includes(snippet)) {
    fail(file, `站点配置必须与 site/public/CNAME 一致（期望包含 ${snippet}）`);
  }
}

// 4. worker/wrangler.jsonc 必须保持占位符
const wranglerPath = 'worker/wrangler.jsonc';
if (!exists(wranglerPath)) {
  fail(wranglerPath, '缺少 Worker 配置模板');
} else {
  const wrangler = read(wranglerPath);
  const databaseIds = [...wrangler.matchAll(/"database_id"\s*:\s*"([^"]*)"/g)].map((m) => m[1]);
  if (databaseIds.length !== 1 || databaseIds[0] !== 'YOUR_D1_DATABASE_ID') {
    fail(wranglerPath, 'database_id 必须保持占位符 YOUR_D1_DATABASE_ID');
  }
  const zoneNames = [...wrangler.matchAll(/"zone_name"\s*:\s*"([^"]*)"/g)].map((m) => m[1]);
  if (zoneNames.length === 0 || zoneNames.some((zone) => zone !== 'example.com')) {
    fail(wranglerPath, 'zone_name 必须保持占位符 example.com');
  }
  const patterns = [...wrangler.matchAll(/"pattern"\s*:\s*"([^"]*)"/g)].map((m) => m[1]);
  const expectedPatterns = ['blog.example.com/api/*', 'blog.example.com/go/*'];
  if (
    patterns.length !== expectedPatterns.length ||
    expectedPatterns.some((expected) => !patterns.includes(expected))
  ) {
    fail(wranglerPath, 'routes.pattern 必须保持占位符 blog.example.com/api/* 与 blog.example.com/go/*');
  }
  const allowedOrigins = [...wrangler.matchAll(/"ALLOWED_ORIGINS"\s*:\s*"([^"]*)"/g)].map((m) => m[1]);
  if (allowedOrigins.length !== 1) {
    fail(wranglerPath, '缺少 ALLOWED_ORIGINS 模板值');
  } else {
    for (const origin of allowedOrigins[0].split(',').map((item) => item.trim()).filter(Boolean)) {
      let hostname;
      try {
        hostname = new URL(origin).hostname.toLowerCase();
      } catch {
        fail(wranglerPath, `ALLOWED_ORIGINS 中有非法来源：${origin}`);
        continue;
      }
      const isPlaceholder = /(^|\.)example\.com$/.test(hostname);
      const isLocal = hostname === 'localhost' || hostname === '127.0.0.1';
      if (!isPlaceholder && !isLocal) {
        fail(wranglerPath, `ALLOWED_ORIGINS 只能包含占位域名或本地地址：${origin}`);
      }
    }
  }
}

// 5. README 里的 URL 只能用 example.com / github.com / 本地地址
const allowedHostnames = new Set(['example.com', 'blog.example.com', 'github.com', 'www.github.com']);
for (const match of readme.matchAll(/https?:\/\/[^\s)\]"'<>`,，。；：、（）]+/g)) {
  let hostname;
  try {
    hostname = new URL(match[0]).hostname.toLowerCase();
  } catch {
    continue;
  }
  const isLocal = hostname === 'localhost' || hostname === '127.0.0.1';
  if (!allowedHostnames.has(hostname) && !hostname.endsWith('.example.com') && !isLocal) {
    fail('README.md', `README 中出现了非占位域名链接：${match[0]}`);
  }
}

// 6. 扫描所有文本文件中的凭据 / 真实 ID / 本机路径 / 个人邮箱
const textExtensions = new Set([
  '.ts', '.tsx', '.js', '.mjs', '.cjs', '.json', '.jsonc', '.md', '.mdx', '.yml', '.yaml',
  '.toml', '.html', '.css', '.svg', '.txt', '.sql', '.xml', '.sh', '.ps1',
]);
const secretPatterns = [
  [/gh[pousr]_[A-Za-z0-9]{20,}/g, '疑似 GitHub Token'],
  [/github_pat_[A-Za-z0-9_]{20,}/g, '疑似 GitHub fine-grained Token'],
  [/AKIA[0-9A-Z]{16}/g, '疑似 AWS Access Key'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/g, '疑似私钥'],
  [/\bBearer\s+[A-Za-z0-9._~-]{16,}/g, '疑似 Bearer Token'],
  [/\b(?:api[_-]?token|oauth_token|refresh_token|client_secret|access_token|api[_-]?key)\s*[:=]\s*["'][^"'\s]{8,}["']/gi, '疑似硬编码凭据'],
  [/\b[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\b/gi, '疑似真实 UUID（如 D1 database_id，不能出现在公开仓库）'],
  [/\b[a-f0-9]{32}\b/gi, '疑似 Cloudflare account id / zone id'],
  [/[A-Za-z]:\\[A-Za-z0-9_. -]+\\/g, '疑似本机绝对路径'],
  [/\/Users\/[A-Za-z0-9._-]+\//g, '疑似本机绝对路径'],
];
const allowedEmails = /@(?:[a-z0-9-]+\.)*(?:example\.com|example\.org|example\.net|users\.noreply\.github\.com)$/i;
const placeholderMarkers = ['YOUR_', '<your-', 'placeholder', '占位符'];
const fakeUuidMarkers = ['00000000-0000-0000-0000-000000000000', '12345678-1234-1234-1234-123456789012'];
for (const file of files) {
  if (file === 'package-lock.json') continue;
  // 文章内容（content/）归作者自己所有，安全检查不扫描、不限制其中的邮箱、链接、UUID 等信息。
  if (file.startsWith('content/')) continue;
  const ext = path.extname(file).toLowerCase();
  if (!textExtensions.has(ext) && path.basename(file) !== 'CNAME') continue;
  let text;
  try {
    text = fs.readFileSync(path.join(root, file), 'utf8');
  } catch {
    continue;
  }
  if (text.includes('\0')) continue;
  for (const [pattern, label] of secretPatterns) {
    pattern.lastIndex = 0;
    for (const match of text.matchAll(pattern)) {
      const value = match[0];
      const isPlaceholder = placeholderMarkers.some((marker) => value.includes(marker));
      const isFakeUuid = fakeUuidMarkers.some((fake) => value.toLowerCase().includes(fake));
      if (isPlaceholder || isFakeUuid) continue;
      fail(file, `${label}: ${value.slice(0, 80)}`);
    }
  }
  for (const match of text.matchAll(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g)) {
    const email = match[0];
    if (!allowedEmails.test(email)) fail(file, `疑似真实邮箱：${email}`);
  }
}

if (failures.length > 0) {
  console.error('\n公开仓库安全检查失败：');
  for (const failure of failures) console.error(`  ✗ ${failure}`);
  console.error('\n请移除上述私有信息后重试。真实配置请放在仓库外或 gitignore 的 worker/wrangler.prod.jsonc。');
  process.exit(1);
}
console.log(`公开仓库安全检查通过（${files.length} 个文件）。`);
