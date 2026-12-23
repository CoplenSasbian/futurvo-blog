import { defineConfig } from 'astro/config';
import { unified } from '@astrojs/markdown-remark';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const siteRoot = path.dirname(fileURLToPath(import.meta.url));
// 站点域名来自 site/public/CNAME（GitHub Pages 自定义域配置），不在代码里写死。
const CNAME_FILE = path.join(siteRoot, 'public', 'CNAME');
const CNAME_HOST = fs.existsSync(CNAME_FILE)
  ? fs.readFileSync(CNAME_FILE, 'utf8').trim().split(/\s+/)[0].toLowerCase()
  : '';
const SITE_HOST = CNAME_HOST || 'localhost';
const SITE_URL = `https://${SITE_HOST}`;
// 本地开发时把 /api 与 /go 代理到本地 Worker，保持与线上一致的同源相对路径。
const DEV_WORKER_ORIGIN = (process.env.WORKER_ORIGIN?.trim() || 'http://127.0.0.1:8787').replace(/\/+$/, '');
const KEY_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const contentImagesDir = process.env.BLOG_CONTENT_IMAGES_DIR
  ? path.resolve(process.env.BLOG_CONTENT_IMAGES_DIR)
  : path.resolve(siteRoot, '../content/images');
const outDir = process.env.BLOG_OUT_DIR
  ? path.resolve(process.env.BLOG_OUT_DIR)
  : path.resolve(siteRoot, 'dist');

function classifyHref(href) {
  if (typeof href !== 'string' || href.trim() === '') return 'ignore';
  let url;
  try {
    url = new URL(href.trim(), SITE_URL);
  } catch {
    return 'ignore';
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return 'ignore';
  const host = url.hostname.toLowerCase();
  const mappingMatch = /^\/go\/([^/]+)$/.exec(url.pathname);
  if (
    host === SITE_HOST &&
    mappingMatch &&
    mappingMatch[1].length <= 80 &&
    KEY_PATTERN.test(mappingMatch[1])
  ) {
    return 'mapping';
  }
  if (host === SITE_HOST) return 'internal';
  return 'external';
}

function remarkDisableHtml() {
  return (tree) => {
    const visit = (node) => {
      if (!node || typeof node !== 'object' || !Array.isArray(node.children)) return;
      for (let index = 0; index < node.children.length; index += 1) {
        const child = node.children[index];
        if (child && child.type === 'html' && typeof child.value === 'string') {
          node.children[index] = { type: 'text', value: child.value };
        } else {
          visit(child);
        }
      }
    };
    visit(tree);
  };
}

function rehypeAnnotateLinks() {
  return (tree) => {
    const visit = (node) => {
      if (!node || typeof node !== 'object') return;
      if (node.type === 'element' && node.tagName === 'h1') {
        node.tagName = 'h2';
      }
      if (
        node.type === 'element' &&
        node.tagName === 'a' &&
        node.properties &&
        typeof node.properties.href === 'string'
      ) {
        const kind = classifyHref(node.properties.href);
        if (kind === 'external' || kind === 'mapping') {
          node.properties.rel = 'noopener noreferrer';
          node.properties.target = '_blank';
          if (kind === 'mapping') {
            node.properties['data-mapping-link'] = 'true';
          } else {
            const originalHref = node.properties.href.trim();
            node.properties.href = `/leave.html?url=${encodeURIComponent(originalHref)}`;
            node.properties['data-external-url'] = originalHref;
            node.properties['data-external-link'] = 'true';
          }
        }
      }
      if (Array.isArray(node.children)) {
        for (const child of node.children) visit(child);
      }
    };
    visit(tree);
  };
}

function copyDirRecursive(source, destination) {
  if (!fs.existsSync(source)) return;
  fs.mkdirSync(destination, { recursive: true });
  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    const sourcePath = path.join(source, entry.name);
    const destPath = path.join(destination, entry.name);
    if (entry.isDirectory()) copyDirRecursive(sourcePath, destPath);
    else if (entry.isFile()) fs.copyFileSync(sourcePath, destPath);
  }
}

const MIME_TYPES = {
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
};

function devImagesMiddleware() {
  return (req, res, next) => {
    try {
      const requestPath = decodeURIComponent((req.url ?? '').split('?')[0] ?? '');
      const relative = requestPath.replace(/^\/+/, '');
      const filePath = path.resolve(contentImagesDir, relative);
      const baseWithSep = contentImagesDir.endsWith(path.sep)
        ? contentImagesDir
        : contentImagesDir + path.sep;
      if (filePath !== contentImagesDir && !filePath.startsWith(baseWithSep)) {
        next();
        return;
      }
      if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
        next();
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.setHeader('Content-Type', MIME_TYPES[ext] ?? 'application/octet-stream');
      fs.createReadStream(filePath).pipe(res);
    } catch {
      next();
    }
  };
}

function contentImagesIntegration() {
  return {
    name: 'futurvo-content-images',
    hooks: {
      'astro:build:done': ({ dir }) => {
        const target = fileURLToPath(new URL('images/', dir));
        copyDirRecursive(contentImagesDir, target);
      },
      'astro:server:setup': ({ server }) => {
        server.middlewares.use('/images', devImagesMiddleware());
      },
    },
  };
}

export default defineConfig({
  output: 'static',
  outDir,
  cacheDir: process.env.BLOG_CACHE_DIR ? path.resolve(process.env.BLOG_CACHE_DIR) : undefined,
  vite: {
    server: {
      proxy: {
        '/api': { target: DEV_WORKER_ORIGIN, changeOrigin: true },
        '/go': { target: DEV_WORKER_ORIGIN, changeOrigin: true },
      },
    },
  },
  build: {
    format: 'file',
    assets: 'assets',
  },
  trailingSlash: 'never',
  markdown: {
    processor: unified({
      remarkPlugins: [remarkDisableHtml],
      rehypePlugins: [rehypeAnnotateLinks],
    }),
    shikiConfig: {
      theme: 'github-dark',
    },
  },
  integrations: [contentImagesIntegration()],
});
