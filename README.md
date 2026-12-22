# 蜉蝣

一个可直接复制部署的个人技术博客模板：以 GitHub 仓库为唯一内容源，Astro 构建为静态站点并部署到 GitHub Pages；阅读量、热点排行、映射链接和点击量统计由 Cloudflare Worker + D1 提供，与站点同源。

> 下文中的 `example.com`、`blog.example.com`、`sitemap.xml` 等均为示例占位符，请替换成你自己的域名和配置。

## 架构

```text
浏览器 → https://blog.example.com（由 Cloudflare 代理 / 橙色云）
  ├─ /api/*  ──▶ Cloudflare Worker（futurvo-blog-views）──▶ D1
  ├─ /go/*   ──▶ 同一个 Worker（映射链接提示页与跳转）
  └─ 其他路径 ─▶ 回源 GitHub Pages（Astro 静态站点）
```

- 前端默认使用同源相对路径（`/api/v1/...`、`/go/<key>`），不需要跨域配置。
- Worker 只通过两条 Cloudflare Worker Routes 接管站点域名下的 `/api/*` 与 `/go/*`，其余静态资源继续由 Cloudflare 回源 GitHub Pages。
- push 到 `main` 后，GitHub Actions 自动运行 CI、构建并部署 `site/dist` 到 GitHub Pages；Worker 需要手动执行 `npm run worker:deploy` 部署。

## 目录结构

```text
.
├─ package.json                 npm workspaces 与统一脚本
├─ package-lock.json
├─ content/
│  ├─ posts/<slug>.md           文章 Markdown（唯一内容源）
│  └─ images/                   文章图片，构建时复制到发布根 /images/
├─ site/
│  ├─ astro.config.mjs          站点、Markdown 处理、图片复制、链接标记、生成 CNAME
│  ├─ public/                   favicon 等静态文件
│  ├─ src/
│  │  ├─ config.ts              站点与 API 配置（读取环境变量）
│  │  ├─ content.config.ts      内容集合与 frontmatter 校验
│  │  ├─ lib/core.ts            校验、日期、排序、manifest 纯逻辑
│  │  ├─ lib/posts.ts           文章加载与本地图片/cover 校验
│  │  ├─ layouts/ components/   Astro 布局与组件
│  │  ├─ pages/                 首页、文章页、归档、标签、404、RSS、sitemap、robots.txt、posts.json
│  │  ├─ scripts/blog.ts        前端交互脚本（阅读量、热点、外链提示、点击上报）
│  │  └─ styles/global.css      响应式样式与可访问性
│  └─ test/                     单元测试与构建集成测试
├─ worker/
│  ├─ wrangler.jsonc            Worker 配置模板（域名 / D1 / 变量均需替换成你自己的）
│  ├─ migrations/
│  │  ├─ 0001_views.sql         views 表
│  │  └─ 0002_link_clicks.sql   link_clicks 表
│  ├─ src/index.ts              Worker 入口（API + /go 提示页）
│  ├─ src/validation.ts         参数、URL、配置校验
│  ├─ src/links.json            映射链接配置（key → 目标 URL）
│  └─ test/worker.test.ts       Miniflare + 本地 D1 测试
└─ .github/workflows/
   ├─ ci.yml
   └─ pages.yml
```

## 前置条件

- GitHub 账号（免费账号的 GitHub Pages 仅支持公开仓库）
- Cloudflare 账号，且你的域名已接入 Cloudflare（NS 托管在 Cloudflare，Worker Routes 才能生效）
- Node.js 22 LTS、npm

```bash
git clone https://github.com/<your-github-username>/futurvo-blog.git
cd futurvo-blog
npm ci
```

## 部署步骤

### 1. 把代码里的站点地址改成你的域名

站点地址直接写在站点配置里，不需要在 GitHub Actions 或构建时注入任何环境变量：

- `site/public/CNAME`：改成你的站点域名，例如 `blog.example.com`
- `site/public/robots.txt`：把 `Sitemap:` 地址改成 `https://blog.example.com/sitemap.xml`
- `site/src/config.ts`：`siteConfig.url` 改成 `https://blog.example.com`
- `site/astro.config.mjs`：`SITE_URL` 改成 `https://blog.example.com`
- （可选）文章里的站内绝对链接建议改成相对路径，例如 `/archive.html`

前端 API 请求默认就是同源相对路径（`/api/v1/...`、`/go/<key>`），不需要配置 API 域名，也不需要 CORS。

### 2. 创建 D1 并配置 Worker

```bash
# 登录 Cloudflare
npx wrangler login

# 在项目根目录创建 D1（名称可自定，模板默认 futurvo-blog-views-db）
npx wrangler d1 create futurvo-blog-views-db
```

把输出中的 `database_id` 填到 `worker/wrangler.jsonc`，并修改该文件里的占位符：

```jsonc
{
  "$schema": "../node_modules/wrangler/config-schema.json",
  "name": "futurvo-blog-views",
  "main": "src/index.ts",
  "compatibility_date": "2026-12-22",
  "d1_databases": [
    {
      "binding": "DB",
      "database_name": "futurvo-blog-views-db",
      "database_id": "YOUR_D1_DATABASE_ID",
      "migrations_dir": "migrations"
    }
  ],
  "routes": [
    { "pattern": "blog.example.com/api/*", "zone_name": "example.com" },
    { "pattern": "blog.example.com/go/*", "zone_name": "example.com" }
  ],
  "vars": {
    "ALLOWED_ORIGINS": "https://blog.example.com,http://localhost:4321,http://127.0.0.1:4321"
  }
}
```

需要修改的地方：

| 配置 | 改成什么 |
| --- | --- |
| `d1_databases[0].database_id` | 上面 `wrangler d1 create` 输出的真实 ID |
| `routes[].pattern` | 你的站点域名 + `/api/*`、`/go/*`，例如 `blog.example.com/api/*` |
| `routes[].zone_name` | 站点域名所在的 Cloudflare Zone，例如 `example.com`（必须与 CF 账号中的 zone 同名） |
| `vars.ALLOWED_ORIGINS` | 逗号分隔的允许来源，生产必须包含 `https://blog.example.com`；本地开发可保留 `http://localhost:4321` 与 `http://127.0.0.1:4321` |

`binding` 必须保持为 `DB`（与 `worker/src/index.ts` 里的 `env.DB` 对应）；`name`、`database_name`、`migrations_dir` 可以按需修改。不要把填好的真实配置提交到公开仓库。

应用数据库迁移并部署 Worker：

```bash
cd worker
npx wrangler d1 migrations apply futurvo-blog-views-db --local
npx wrangler d1 migrations apply futurvo-blog-views-db --remote
cd ..
npm run worker:deploy
```

部署成功后会看到两条 Worker Route：`blog.example.com/api/*`、`blog.example.com/go/*`。

> 注意：不要给站点域名配置 Worker 自定义域（`custom_domain: true`）或整站路由，否则静态页面会被 Worker 接管而无法访问；只需要上面两条带路径的 Route。静态页面由 Cloudflare 正常回源 GitHub Pages。

### 3. 配置 Cloudflare DNS

1. 把代码 push 到 GitHub 的 `main` 分支。仓库保持公开；个人域名、账号和密钥都不要写进仓库配置。
2. 在 Cloudflare 的 DNS 中添加记录：
   - 类型：`CNAME`
   - 名称：`blog`
   - 目标：`<your-github-username>.github.io`
   - 代理状态：**Proxied / 橙色云**（Worker Routes 只在代理状态下生效）
3. push 到 `main` 会自动触发仓库里的 `Deploy Pages` 工作流，把 `site/dist` 发布到 GitHub Pages；Cloudflare 会把静态页面回源到 GitHub Pages，并把同域的 `/api/*` 与 `/go/*` 交给 Worker。
4. Cloudflare 侧建议 SSL/TLS 模式设为 **Full (strict)**。

### 4. 验证部署

```bash
# Worker 健康检查（应返回 200 JSON：{ "ok": true, ... }）
curl https://blog.example.com/api/v1/health

# 映射链接提示页
curl -I https://blog.example.com/go/example-link

# 首页应由 GitHub Pages 返回 200 HTML
curl -I https://blog.example.com/
```

浏览器打开首页，热点排行和阅读量能显示即说明前端同源请求正常；点一次站外链接并确认，`GET /api/v1/link-clicks` 的 `external` 计数应增加。

## Fork 与同步上游更新

- 本模板仓库的 Actions 默认关闭。Fork 后 GitHub 默认也不会在 fork 中运行 workflow：进入 fork 仓库的 **Actions** 页面启用工作流，之后 push 文章或代码会自动触发 CI 与 Deploy Pages。
- fork 是独立副本，模板仓库之后的更新**不会自动同步**到 fork。需要在 fork 的仓库主页点击 **Sync fork → Update branch**，或执行：

```bash
gh repo sync <your-github-username>/futurvo-blog --source <template-owner>/futurvo-blog
```

- 如果 fork 里已经写了自己的文章，或改过站点配置（`site/public/CNAME`、`site/src/config.ts`、`site/astro.config.mjs`、`site/public/robots.txt`），同步时这些文件可能冲突：保留自己的域名配置，合并模板的其他改动即可。
- 本地同步：`git remote add upstream <模板仓库地址>` 后执行 `git fetch upstream && git merge upstream/main`。

## 配置项一览

### Worker 绑定与变量（`worker/wrangler.jsonc`）

| 名称 | 类别 | 示例 | 说明 |
| --- | --- | --- | --- |
| `DB` | D1 binding | `DB` | 代码里固定使用 `env.DB`，不要改 |
| `database_name` | D1 | `futurvo-blog-views-db` | D1 数据库名称 |
| `database_id` | D1 | `YOUR_D1_DATABASE_ID` | `wrangler d1 create` 输出 |
| `routes[].pattern` | Route | `blog.example.com/api/*`、`blog.example.com/go/*` | 只接管这两个路径前缀 |
| `routes[].zone_name` | Route | `example.com` | 站点域名所在的 Cloudflare zone |
| `vars.ALLOWED_ORIGINS` | Worker 环境变量 | `https://blog.example.com,http://localhost:4321,http://127.0.0.1:4321` | 允许的请求 `Origin`，逗号分隔；不在列表中的跨域 API 请求返回 403 `ORIGIN_NOT_ALLOWED`；不带 Origin 的请求（curl）允许 |

Worker 没有需要保密的 API Key；如果以后添加密钥，用 `npx wrangler secret put <NAME>` 设置，不要写进 `wrangler.jsonc` 或代码。

### 可选环境变量

| 名称 | 何时需要 | 示例 | 说明 |
| --- | --- | --- | --- |
| `PUBLIC_API_BASE` | 可选，仅本地直连 Worker 时 | `http://127.0.0.1:8787` | 覆盖前端 API 基地址；生产构建留空/不设置即使用同源相对路径 |
| `PUBLIC_PAGE_SIZE` | 可选 | `10` | 首页每页文章数 |
| `PUBLIC_ARCHIVE_PAGE_SIZE` | 可选 | `10` | 归档每页文章数 |

## 本地开发

首次本地运行前，先按「部署步骤 2」把 `worker/wrangler.jsonc` 的 `database_id` 替换成有效的 D1 ID（本地开发也可以用任意 UUID 占位或真实 ID），然后：

```bash
# 初始化本地 D1（在 worker 目录执行）
cd worker
npx wrangler d1 migrations apply futurvo-blog-views-db --local
npx wrangler dev          # http://127.0.0.1:8787

# 另开终端，在项目根目录：让前端请求本地 Worker
PUBLIC_API_BASE=http://127.0.0.1:8787 npm run dev   # http://localhost:4321
```

PowerShell 下设置环境变量：`$env:PUBLIC_API_BASE='http://127.0.0.1:8787'; npm run dev`。

不设置 `PUBLIC_API_BASE` 时前端请求同源 `/api/...`，本地 Astro dev 服务器没有这些接口，静态页面仍可正常预览。

## 常用命令

在仓库根目录执行：

```text
npm run dev             本地静态站点预览（Astro dev，默认 http://localhost:4321）
npm run build           构建 site/dist
npm run preview         预览构建结果
npm run typecheck       站点与 Worker 类型检查
npm test                运行全部测试（站点测试 + Worker Miniflare/D1 测试）
npm run worker:dev      本地启动 Worker（默认 http://127.0.0.1:8787）
npm run worker:deploy   部署 Worker（需 Cloudflare 登录、真实 D1 和已替换的 wrangler.jsonc）
```

## 写文章

### 1. 新建 Markdown

在 `content/posts/` 下新建一级 `.md` 文件，文件名去掉 `.md` 就是 URL slug：

```text
content/posts/hello-world-1.4.5.md
→ /page/hello-world-1.4.5.html
```

slug 规则：`^[a-z0-9]+(?:-[a-z0-9]+)*$`，长度 1–80。禁止大写字母、中文、空格、下划线、点、斜杠；文件名不合法会导致构建失败。不支持子目录作为文章。

### 2. Frontmatter

```yaml
---
title: "文章标题"
date: 2026-12-22T19:30:00+08:00
summary: "显示在文章卡片、详情页头部和 meta description 的摘要。"
tags: ["工具", "示例"]
cover: "/images/cover.webp"
draft: false
pinned: false
---
```

| 字段 | 必填 | 类型 | 约束与语义 |
| --- | --- | --- | --- |
| title | 是 | string | trim 后 1–120 字符 |
| date | 是 | ISO 8601 日期时间 | 必须带时区（如 `+08:00` 或 `Z`）；非法日期导致构建失败；展示时区 Asia/Shanghai |
| summary | 是 | string | trim 后 1–300 字符，用于卡片与 meta description |
| tags | 否 | string[] | 默认 `[]`；最多 8 个；每项 trim 后 1–30 字符；去重保持顺序 |
| cover | 否 | string | 站内根路径，例如 `/images/cover.webp`；构建时文件必须存在（`content/images/` 或 `site/public/`） |
| draft | 否 | boolean | 默认 `false`；`true` 时完全排除出页面、首页、归档、标签、manifest、RSS、sitemap |
| pinned | 否 | boolean | 默认 `false`；只影响最新文章排序并显示“置顶” |

### 3. 图片与链接

- 图片放在 `content/images/`，可使用子目录；构建时原样复制到 `dist/images/`。
- Markdown 和 cover 使用根路径引用：`![描述](/images/foo.webp)`、`cover: "/images/cover.webp"`。
- 站内链接建议使用相对路径（例如 `/archive.html`），这样更换域名时无需改文章；host 与站点域名一致的绝对链接也会被视为站内链接。
- 本地图片缺失时构建失败并指出文件名；Markdown 图片不支持相对路径，请使用根路径。
- 不自动压缩图片。大文件（exe/zip 等）请放到 GitHub Releases，文章只链接外部 URL。

### 4. 置顶、草稿与发布

- 最新文章排序：`pinned: true` 在前，组内按 `date` 降序、`date` 相同时按 slug 字典序升序；其余同样按 `date` 降序、slug 升序。
- 归档页按 Asia/Shanghai 年份分组，组内 `date` 降序、slug 升序。
- 草稿可放在普通分支，也可在 main 上标记 `draft: true` 后后续提交改为 `false`。
- 不实现定时发布；未来日期的非草稿文章仍会随本次构建发布，`date` 只用于展示与排序。
- 修改 title/summary/date/tags 只需 push Markdown，不需要改其他配置。
- 删除 Markdown 并 push 后，对应页面和 manifest/sitemap/RSS 条目会移除。

### 5. 分页

- 首页与归档的第一页静态生成；翻页由浏览器读取 `/data/posts.json` 后动态渲染，不生成额外的分页 HTML 文件。
- 首页每页 `latestLimit` 篇（默认 10），第 2 页起地址为 `/?page=2`、`/?page=3`…
- 归档每页 `archivePageSize` 篇（默认 10），第 2 页起地址为 `/archive.html?page=2`、`/archive.html?page=3`…
- 可用环境变量覆盖每页数量：`PUBLIC_PAGE_SIZE`、`PUBLIC_ARCHIVE_PAGE_SIZE`。

## 外链与映射链接

### 站外链接提示

- host 与站点域名一致的绝对链接视为站内链接；相对路径、根路径、`#` 锚点、`mailto:`、`tel:` 不触发外链提示。
- 其他绝对 http/https 链接由构建阶段标记 `data-external-link` 并加 `rel="noopener noreferrer"`。点击时前端先弹出跳转提示，显示完整目标 URL：取消/Esc 留在当前页，点击“继续访问”才导航。
- 无 JS 时外链仍按原 href 直接打开；使用新标签/右键菜单打开可能绕过前端提示。

### 映射链接（易变外链）

适合下载链接、活动页等目标可能变化的链接。

1. 文章里写固定映射链接（相对或绝对同源地址均可）：

```md
[下载最新版](/go/latest-download)
```

2. 在 `worker/src/links.json` 维护 key → 目标 URL：

```json
{
  "example-link": "https://example.com/",
  "latest-download": "https://example.com/downloads/latest"
}
```

3. 运行 `npm test` 校验配置后重新部署 Worker：`npm run worker:deploy`。

- key 规则与 slug 相同：`^[a-z0-9]+(?:-[a-z0-9]+)*$`，长度 1–80。
- 目标必须是绝对 `http://` 或 `https://` URL，禁止 `javascript:`、`data:`、相对路径、协议相对 URL。
- 修改映射目标只需更新 `worker/src/links.json` 并重新部署 Worker，不需要改文章或重建站点。
- 访问 `https://blog.example.com/go/<key>` 返回无脚本提示页（显示最终目标，不计数）；点击“继续访问”进入 `/go/<key>/confirm`，Worker 原子增加该 key 的点击量后 302 到目标。
- 打开提示页本身不计数；未配置或非法 key 返回 404 提示页；`?url=` 等查询参数不会改变目标，避免开放重定向。

## Worker API 概览

所有接口与 `/go` 都挂在站点域名下（同源）。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/v1/health` | 健康检查，执行 D1 轻量查询；成功 200，D1 异常 503 |
| GET | `/api/v1/overview` | 批量查询 slug 阅读量并返回热点排行；不递增 |
| POST | `/api/v1/views` | 文章阅读量原子自增，返回最新值和热点；body `{ "slug": "..." }` |
| POST | `/api/v1/link-clicks` | 上报站外绝对链接点击，body `{ "url": "..." }` |
| GET | `/api/v1/link-clicks` | 查询外链与映射链接累计点击量 |
| GET | `/go/<key>` | 映射链接跳转提示页（不计数） |
| GET | `/go/<key>/confirm` | 映射点击计数并 302 到配置目标 |
| OPTIONS | `/api/v1/*` | CORS 预检（主要用于本地跨端口调试） |

通用约束：

- Worker 校验 `Origin`（`vars.ALLOWED_ORIGINS`）；带不允许 Origin 的 API 请求返回 403 `ORIGIN_NOT_ALLOWED`；不带 Origin 的 curl/服务端请求允许。前端同源请求不需要 CORS。
- API 响应包含 `Cache-Control: no-store`、`X-Content-Type-Options: nosniff`、`Vary: Origin`；所有 D1 查询参数绑定。
- 错误响应统一为 `{ "error": { "code": "...", "message": "..." } }`。
- Worker 不保存文章、不渲染 Markdown、不代理整站资源；`/go/<key>` 仅返回固定无脚本提示页。
- 只保存累计点击量（`external` 为规范化后的 URL，`mapping` 为 key），不保存点击明细、IP、User-Agent、Referer、Cookie 或用户标识。

## 测试

```bash
npm test
```

- 站点测试：`site/test/core.test.ts` 校验 frontmatter schema、日期与排序、manifest、图片引用解析；`site/test/build.test.ts` 用临时 fixture 执行完整 `astro build`，验证输出文件、草稿排除、manifest、链接标记、外链提示占位、原始 HTML 处理、代码高亮、非法 slug 与缺失图片构建失败等。
- Worker 测试：`worker/test/worker.test.ts` 使用 Miniflare + 本地 D1 应用 `worker/migrations/` 两个迁移，覆盖健康检查、overview/views、link-clicks、`/go` 提示页与 confirm 计数、并发自增、CORS、参数/请求体校验等。
- 测试不依赖真实网络、真实 D1 或生产 Worker。

## 公开仓库安全约定

本仓库是公开模板，**任何提交都不得包含私有信息**：

- 不要提交真实的 D1 `database_id`、Cloudflare Account ID / Zone ID、API Token、密码、`.env`、`.dev.vars` 或任何凭据。
- `worker/wrangler.jsonc` 必须保持占位符：`YOUR_D1_DATABASE_ID`、`example.com` 域名、`blog.example.com/api/*` 与 `blog.example.com/go/*`；真实部署配置放在仓库外，或本机被 `.gitignore` 忽略的 `worker/wrangler.prod.jsonc`。
- README、Worker 模板等文档和配置中不要写入真实站点域名，统一使用 `example.com` 占位符。
- 不要提交本机绝对路径、真实邮箱或账号信息。

`content/` 下的文章和图片是作者自己的内容，由作者自行负责，安全检查会跳过 `content/`，不限制文章里的链接、邮箱、作者信息等。

`npm run check:public` 会扫描工作区并拦截上述内容；CI 会在每次 push / pull request 时运行它，失败直接阻断检查。提交前请先在本地执行：

```bash
npm run check:public
```

以上占位符与扫描只针对本模板仓库（`CoplenSasbian/futurvo-blog`）本身；Fork 出的个人博客仓库请按部署步骤把占位符替换成自己的域名和 D1 配置，脚本会自动跳过模板检查。

## 故障排查

- **同源 `/api/...` 返回 404 或 HTML 页面**：确认已执行 `npm run worker:deploy` 绑定 `blog.example.com/api/*` 与 `/go/*` 路由、`zone_name` 正确，且 Cloudflare 的 `blog` 记录为 Proxied；确认没有给站点域名设置 Worker 自定义域或整站路由。
- **API 返回 403 ORIGIN_NOT_ALLOWED**：检查 `worker/wrangler.jsonc` 的 `vars.ALLOWED_ORIGINS` 是否包含当前页面来源（含协议和端口，完整匹配）。
- **映射链接返回 404**：检查 key 是否符合 slug 规则、是否存在于 `worker/src/links.json`、修改后是否重新部署 Worker。
- **映射链接目标没变化**：修改 `links.json` 后需要重新执行 `npm run worker:deploy`；静态站点无需重新构建。
- **构建失败提示 slug 不合法**：检查 `content/posts/` 文件名是否匹配 `^[a-z0-9]+(?:-[a-z0-9]+)*$` 且不超过 80 字符。
- **构建失败提示日期非法**：frontmatter 的 `date` 必须带时区，例如 `2026-12-22T19:30:00+08:00`；日期值必须真实存在。
- **构建失败提示图片或 cover 不存在**：检查文件是否在 `content/images/` 或 `site/public/`，Markdown 图片请使用 `/images/...` 根路径。
- **本地 Worker 启动失败/D1 不可用**：先执行 `npx wrangler d1 migrations apply futurvo-blog-views-db --local`；确认 `worker/wrangler.jsonc` 的 `database_id` 已填入有效值。
- **修改站点域名后 canonical / sitemap / CNAME 还是旧域名**：确认 `site/public/CNAME`、`site/public/robots.txt`、`site/src/config.ts`、`site/astro.config.mjs` 四处都已改成你的域名，再重新 push 触发构建。
