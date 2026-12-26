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
├─ scripts/dev.mjs              一条命令启动本地 Worker + Astro dev（含代理）
├─ content/
│  ├─ posts/<slug>.md           已发布文章 Markdown
│  ├─ drafts/<slug>.md          草稿 Markdown（仅 dev 可见，生产排除）
│  └─ images/                   文章图片，构建时复制到发布根 /images/
├─ site/
│  ├─ astro.config.mjs          站点、Markdown 处理、图片复制、链接标记、生成 CNAME
│  ├─ content/
│  │  ├─ about.md               关于页正文（独立于仓库 README，支持 Markdown）
│  │  ├─ footer.md              页脚正文（每页注入，支持 Markdown 链接）
│  │  └─ site.json              站点标题、描述、作者、站点地址
│  ├─ public/                   logo.svg 等静态文件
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
│  │  ├─ 0002_link_clicks.sql   link_clicks 表
│  │  ├─ 0003_tag_views.sql     tag_views 表（热门标签）
│  │  ├─ 0004_admin_logs.sql    后台审计日志表
│  │  ├─ 0005_real_views.sql    热度真实值列
│  │  ├─ 0006_visitors.sql      访客统计表
│  │  ├─ 0007_link_mappings.sql 后台可编辑的短链映射表
│  │  └─ 0008_link_mapping_status.sql 短链启用/停用状态
│  ├─ src/index.ts              Worker 入口（导出 Hono app）
│  ├─ src/app.ts                Hono 应用：来源校验/CORS、404 与错误处理
│  ├─ src/routes/              Hono 路由表（public / admin / go）
│  ├─ src/handlers/            各接口处理函数（public / admin / go）
│  ├─ src/services/            D1/KV 数据、管理会话与审计日志服务
│  ├─ src/http.ts              响应/错误辅助、JSON body 解析、Hono 适配
│  ├─ src/constants.ts / env.ts
│  ├─ src/validation.ts         参数、URL、配置校验
│  ├─ src/links.json            代码内置的映射（可选兜底，后台 D1 映射优先）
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

### 1. 设置站点域名

- 把 `site/public/CNAME` 改成你的站点域名，例如 `blog.example.com`（同时用于构建时判断站内链接）。
- 文章里的站内链接建议使用相对路径，例如 `/archive.html`。
- 站点标题、描述、作者、站点地址（`title` / `description` / `author` / `url`）写在 `site/content/site.json`，构建时直接读取并烘焙进静态 HTML、RSS、sitemap；修改后重新构建部署即可。

前端 API 请求默认就是同源相对路径（`/api/v1/...`、`/go/<key>`），不需要配置 API 域名，也不需要 CORS。

### 2. 创建 D1 并配置 Worker

```bash
# 登录 Cloudflare
npx wrangler login

# 在项目根目录创建 D1（名称可自定，模板默认 futurvo-blog-views-db）
npx wrangler d1 create futurvo-blog-views-db

# 创建 KV 命名空间（存储站点配置）
npx wrangler kv namespace create SITE_KV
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
  "kv_namespaces": [
    {
      "binding": "SITE_KV",
      "id": "YOUR_KV_NAMESPACE_ID"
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

然后设置后台管理令牌（Worker Secret，不要写进仓库）：

```bash
cd worker
npx wrangler secret put ADMIN_TOKEN
cd ..
```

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

### 4. 配置站点信息（JSON 文件）

编辑 `site/content/site.json`，填写 `title`、`description`、`author`、`url`，提交后重新构建部署。后台管理页不再编辑站点信息，只保留热度管理、短链映射、操作日志和访客统计。

登录成功/失败、退出登录以及每次修改站点信息都会写入 D1 的 `admin_logs` 审计日志，记录 IP、Cloudflare 提供的国家/地区/城市/机房/时区、User-Agent 与操作详情；后台控制台左侧的「操作日志」页面可以查看。

也可以直接调用接口：

```bash
# 1. 登录换取会话 token
curl -X POST https://blog.example.com/api/v1/admin/login \
  -H "Content-Type: application/json" \
  -d '{"password":"<ADMIN_TOKEN>"}'
# 返回：{"token":"...","expiresAt":"..."}

# 2. 使用会话 token 修改站点信息
curl -X PUT https://blog.example.com/api/v1/admin/site \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{"title":"<站点标题>","description":"<站点描述>","author":"<作者>","url":"https://blog.example.com"}'
```

### 5. 验证部署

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

- 如果 fork 里已经写了自己的文章，或改过 `site/public/CNAME`，同步时这些文件可能冲突：保留自己的域名配置，合并模板的其他改动即可。站点标题/描述/作者/地址已存 KV，不涉及文件冲突。
- 本地同步：`git remote add upstream <模板仓库地址>` 后执行 `git fetch upstream && git merge upstream/main`。

## 配置项一览

### Worker 绑定与变量（`worker/wrangler.jsonc`）

| 名称 | 类别 | 示例 | 说明 |
| --- | --- | --- | --- |
| `DB` | D1 binding | `DB` | 代码里固定使用 `env.DB`，不要改 |
| `database_name` | D1 | `futurvo-blog-views-db` | D1 数据库名称 |
| `database_id` | D1 | `YOUR_D1_DATABASE_ID` | `wrangler d1 create` 输出 |
| `kv_namespaces[0].id` | KV | `YOUR_KV_NAMESPACE_ID` | `wrangler kv namespace create SITE_KV` 输出的 id；`binding` 保持 `SITE_KV`（代码里用 `env.SITE_KV`） |
| `routes[].pattern` | Route | `blog.example.com/api/*`、`blog.example.com/go/*` | 只接管这两个路径前缀 |
| `routes[].zone_name` | Route | `example.com` | 站点域名所在的 Cloudflare zone |
| `vars.ALLOWED_ORIGINS` | Worker 环境变量 | `https://blog.example.com,http://localhost:4321,http://127.0.0.1:4321` | 允许的请求 `Origin`，逗号分隔；不在列表中的跨域 API 请求返回 403 `ORIGIN_NOT_ALLOWED`；不带 Origin 的请求（curl）允许 |
| `ADMIN_TOKEN` | Worker Secret | 不写在仓库里 | 后台登录密码，用 `npx wrangler secret put ADMIN_TOKEN` 设置；后台页 `/admin.html` 登录时输入，换取 8 小时有效的会话 token |

Worker 的 `ADMIN_TOKEN` 属于敏感信息，只能通过 Worker Secret 或本地 gitignore 的 `.dev.vars` 配置，不要写进 `wrangler.jsonc` 或代码。

### 可选环境变量

| 名称 | 何时需要 | 示例 | 说明 |
| --- | --- | --- | --- |
| `PUBLIC_API_BASE` | 可选，一般不需要 | `http://127.0.0.1:8787` | 覆盖前端 API 基地址；默认留空即同源相对路径。`npm run dev` 已通过开发代理走同源，无需设置 |
| `PUBLIC_PAGE_SIZE` | 可选 | `10` | 首页每页文章数 |
| `PUBLIC_ARCHIVE_PAGE_SIZE` | 可选 | `10` | 归档每页文章数 |
| `WORKER_ORIGIN` | 可选，仅 `npm run dev` | `http://127.0.0.1:8787` | Astro dev 的 `/api`、`/go` 代理目标；默认即 `http://127.0.0.1:8787` |
| `SITE_INFO_API_BASE` | 已废弃 | — | 站点信息改由 `site/content/site.json` 提供 |
| `SITE_INFO_JSON` | 可选，测试/本机构建 | `{"title":"Test","url":"https://example.com"}` | 直接注入站点信息 JSON，优先级高于 `site/content/site.json` |

## 自定义外观（站点信息、页脚、logo/icon）

模板把“站点身份”和“外观素材”都放在仓库里，改完重新构建部署即可，不需要改 Worker 或 KV。

### 1. 站点信息：`site/content/site.json`

```json
{
  "title": "蜉蝣",
  "description": "项目记录",
  "author": "futurvo",
  "url": "https://blog.futurvo.cc"
}
```

- `title`：浏览器标题、页头站点名、RSS/sitemap 里的站点名。
- `description`：默认 meta description。
- `author`：RSS 作者等身份字段。
- `url`：canonical、RSS、sitemap 使用的站点根地址，末尾不要带 `/`。
- 后台管理页不再编辑站点信息；改这个 JSON 后重新构建部署。

### 2. 页脚：`site/content/footer.md`

页脚区域**完全只渲染这个文件的内容**，没有额外硬编码的版权行。支持 Markdown 和站内/站外链接，例如：

```md
@futurvo 原创内容持续更新 · [RSS 订阅](/rss.xml) · [关于蜉蝣](/about.html)
```

- 想加版权、备案号、社交链接，都直接写进 `footer.md`。
- 改完重新构建部署；不需要改 `BaseLayout.astro`。

### 3. Logo / icon：`site/public/logo.svg`

模板只维护一个 logo 文件，以下位置都引用它：

- 页头左上角站点 logo：`site/src/layouts/BaseLayout.astro` 里的 `/logo.svg`（显示尺寸 28×28）。
- 浏览器 favicon：`BaseLayout.astro` 里的 `<link rel="icon" href="/logo.svg" type="image/svg+xml" />`。
- 后台登录页/控制台品牌图标：`site/src/pages/admin.astro` 里的 `/logo.svg`。
- 离开页图标：`site/src/pages/leave.astro` 里的 `/logo.svg`。

**最省事的改法**：直接替换 `site/public/logo.svg`，保持文件名不变。建议使用正方形 SVG（例如 `viewBox="0 0 64 64"` 或 `128 128`），深色/浅色主题下都要能看清。

**如果换成 PNG/WebP 或想用独立 favicon**：

1. 把新文件放到 `site/public/`，例如 `logo.png`、`favicon.ico`。
2. 把上面四处引用改成新文件名；如果只换 favicon，保留页头继续用 `logo.svg`，只改 `<link rel="icon">`。
3. 页头 logo 的显示尺寸在 `site/src/styles/global.css` 的 `.site-title-logo`；后台品牌图标在 `admin.astro` 的 `.a-brand-mark`，按新图比例调整宽高即可。

### 4. 其他常见外观项

- **主题色/圆角/字体变量**：`site/src/styles/global.css` 顶部的 `:root` 和 `:root[data-theme="dark"]`，例如 `--background`、`--foreground`、`--accent`、`--radius`。
- **文章封面**：`content/images/<slug>/cover.svg`（或 png/jpg），并在文章 frontmatter 的 `cover` 指向它。
- **站点域名**：`site/public/CNAME`，同时把 `site/content/site.json` 的 `url` 改成同一个域名。
- **首页顶部统计条**：`site/src/components/HomeView.astro` 的 `.home-hero-compact` 区块；目前只显示文章数、标签数和“浏览全部文章”按钮。

改完统一执行：

```bash
npm run build
npm run typecheck
npm test -w site
```

## 本地开发

在项目根目录执行一条命令：

```bash
npm run dev
```

`scripts/dev.mjs` 会先应用本地 D1 迁移，再同时启动：

- 本地 Worker：`http://127.0.0.1:8787`（使用本地 D1）
- Astro dev：`http://localhost:4321`，并把 `/api`、`/go` 代理到本地 Worker

前端页面始终使用同源相对路径，和线上完全一致，不需要设置 `PUBLIC_API_BASE`。按 Ctrl+C 会一起退出两个进程；端口可用 `WORKER_PORT`、`SITE_PORT` 覆盖。也可以分别执行 `npm run worker:dev` 和 `npm run dev:site`。

本地后台管理需要一个管理令牌：在 `worker/.dev.vars`（已被 `.gitignore` 忽略）写入 `ADMIN_TOKEN=你的令牌`，然后打开 `http://localhost:4321/admin.html`，输入同一个令牌登录（登录后拿到会话 token 才能管理热度和短链，并可查看操作日志）。站点信息直接编辑 `site/content/site.json`，不再依赖本地 KV。

```bash
npx wrangler kv key put site:config '{"title":"...","description":"...","author":"...","url":"https://blog.example.com"}' --binding SITE_KV --local
```

## 常用命令

在仓库根目录执行：

```text
npm run dev             一条命令启动本地 Worker + Astro dev（同源代理，默认 8787 / 4321）
npm run dev:site        只启动 Astro dev（http://localhost:4321）
npm run build           构建 site/dist
npm run preview         预览构建结果
npm run typecheck       站点与 Worker 类型检查
npm test                运行全部测试（站点测试 + Worker Miniflare/D1 测试）
npm run worker:dev      本地启动 Worker（默认 http://127.0.0.1:8787）
npm run worker:deploy   部署 Worker（需 Cloudflare 登录、真实 D1 和已替换的 wrangler.jsonc）
```

## 写文章

### 1. 新建 Markdown

在 `content/posts/` 下新建一级 `.md` 文件，文件名去掉 `.md` 就是内部 slug。公开的文章地址不是文件名，而是 `/page/<hash>.html`：hash 取 slug 的 SHA-256 十六进制前 12 位，文件名不变 hash 就不变。草稿放在 `content/drafts/`，文件名规则相同：

```text
content/posts/hello-world-1.4.5.md
→ 内部 slug: hello-world-1.4.5
→ 公开地址: /page/803196818096.html
content/drafts/my-next-post.md
→ 仅 dev 可见的草稿
```

slug 规则：`^[a-z0-9]+(?:-[a-z0-9]+)*$`，长度 1–80。禁止大写字母、中文、空格、下划线、点、斜杠；文件名不合法会导致构建失败。`posts/` 与 `drafts/` 内都不支持再建子目录作为文章。文章正文里引用站内文章时，请写 `/page/<hash>.html`，不要写文件名；改文件名会同时改变 hash 和公开地址。

### 2. Frontmatter

```yaml
---
title: "文章标题"
date: 2026-12-22T19:30:00+08:00
summary: "显示在文章卡片、详情页头部和 meta description 的摘要。"
tags: ["工具", "示例"]
cover: "/images/cover.webp"
pinned: false
recommend: 80
---
```

| 字段 | 必填 | 类型 | 约束与语义 |
| --- | --- | --- | --- |
| title | 是 | string | trim 后 1–120 字符 |
| date | 是 | ISO 8601 日期时间 | 必须带时区（如 `+08:00` 或 `Z`）；非法日期导致构建失败；展示时区 Asia/Shanghai |
| summary | 是 | string | trim 后 1–300 字符，用于卡片与 meta description |
| tags | 否 | string[] | 默认 `[]`；最多 8 个；每项 trim 后 1–30 字符；去重保持顺序 |
| cover | 否 | string | 站内根路径，例如 `/images/cover.webp`；构建时文件必须存在（`content/images/` 或 `site/public/`） |
| pinned | 否 | boolean | 默认 `false`；只影响最新文章排序并显示“置顶” |
| recommend | 否 | number | 默认 `0`，范围 0–100；人为推荐分，用于首页/归档“推荐”排序，不在前台展示 |

### 3. 图片与链接

- 每篇文章一个图片目录：`content/images/<slug>/`，例如 `content/images/welcome/cover.svg`、`content/images/deploy-guide/step-01-fork.png`；构建时原样复制到 `dist/images/`。
- Markdown 和 cover 使用根路径引用：`![描述](/images/deploy-guide/step-01-fork.png)`、`cover: "/images/welcome/cover.svg"`。
- 站内链接建议使用相对路径（例如 `/archive.html`），这样更换域名时无需改文章；host 与站点域名一致的绝对链接也会被视为站内链接。
- 本地图片缺失时构建失败并指出文件名；Markdown 图片不支持相对路径，请使用根路径。
- 不自动压缩图片。大文件（exe/zip 等）请放到 GitHub Releases，文章只链接外部 URL。

### 4. 置顶、草稿与发布

- 最新文章排序：`pinned: true` 在前，组内按 `date` 降序、`date` 相同时按 slug 字典序升序；其余同样按 `date` 降序、slug 升序。
- 推荐排序：按 frontmatter 的 `recommend` 分数降序，同分再按 `date` 降序、slug 升序；分数会写入 `data/posts.json` 的 `recommend` 字段。
- 归档页按 Asia/Shanghai 年份分组，组内 `date` 降序、slug 升序。
- 草稿与发布文章按目录区分：`content/posts/` 是已发布文章，`content/drafts/` 是草稿；frontmatter 不再使用 `draft` 字段。
- 只有 Astro `dev` 模式会在首页、归档、标签、manifest 与详情页展示 `content/drafts/` 中的草稿，并以 DEV-only「草稿」徽标标识；生产构建和 RSS/sitemap 始终排除草稿。
- 发布草稿时，把 Markdown 从 `content/drafts/` 移到 `content/posts/`，不需要修改 frontmatter。
- 不实现定时发布；未来日期的非草稿文章仍会随本次构建发布，`date` 只用于展示与排序。
- 修改 title/summary/date/tags 只需 push Markdown，不需要改其他配置。
- 删除 Markdown 并 push 后，对应页面和 manifest/sitemap/RSS 条目会移除。

### 5. 分页

- 首页与归档的第一页静态生成；翻页由浏览器读取 `/data/posts.json` 后动态渲染，不生成额外的分页 HTML 文件。
- 首页每页 `latestLimit` 篇（默认 10），第 2 页起地址为 `/?page=2`、`/?page=3`…
- 归档每页 `archivePageSize` 篇（默认 10），第 2 页起地址为 `/archive.html?page=2`、`/archive.html?page=3`…
- 可用环境变量覆盖每页数量：`PUBLIC_PAGE_SIZE`、`PUBLIC_ARCHIVE_PAGE_SIZE`。

### 6. 代码块

- 用 Markdown 的围栏代码块（三个反引号）书写，构建时由 Shiki 生成带语言标签的高亮代码。
- 文章页和关于页的代码块会自动加一条顶部工具栏：左侧显示代码类型（如 `Rust`、`C++`、`TOML`、`CMake`、`Bash`，来自 Shiki 的 `data-language`）和行数，右侧是图标复制按钮；超过 3 行的代码块还会带折叠/展开按钮（由 `site/src/scripts/code-copy.ts` 渐进增强，无 JS 时仍可正常阅读和手动选择）。
- 超过 3 行的代码块显示「展开全部」/「收起」按钮，并默认折叠；不超过 3 行的不显示按钮，保持展开。折叠后统一显示前 3 行加第 4 行的上半行（约 3.5 行），底部覆盖一条延伸到两侧的渐变蒙版：颜色与代码块底色相同，只是透明度从透明过渡到底色。默认蒙版较淡、不显示文字；鼠标悬停时蒙版加深，并显示「展开」文字和向下箭头，点击蒙版或工具栏按钮都能展开。
- 复制按钮使用 SVG 图标（复制/成功/失败三种状态，保留 aria-label 与原生 title）；点击后复制纯代码文本（折叠状态下也复制完整代码），1.8 秒后恢复图标状态。
- 折叠按钮保留 `aria-expanded`、`aria-controls` 和 `aria-label`；无 JS 时所有代码块完整显示，可正常阅读与手动选择。

### 7. 内容源、导航与视觉交互

- **关于页**：`site/content/about.md`，Markdown 直接编译进 `/about.html`；不再读取模板仓库根目录的 `README.md`，因此模板说明与站点自我介绍互不耦合。
- **页脚**：`site/content/footer.md`，页脚区域完全只渲染这个文件的内容，支持 Markdown 链接；可放站点声明、RSS 入口与版权说明。
- **主题切换**：右上角太阳/月亮按钮切换浅色/深色；优先读取 localStorage 的 `futurvo-theme`，未设置时跟随系统，并在 `<head>` 内同步初始化避免闪烁。
- **返回顶部**：滚动超过 420px 在右下角出现悬浮按钮；点击平滑回顶，尊重 `prefers-reduced-motion`。
- **标题钩子**：文章与关于页的 Markdown 各级标题由 `ui.ts` 添加稳定 slug ID、`#` 锚点链接和顶部偏移；点击标题会把 `#标题` 写入地址栏并复制完整链接，支持同页跳转与段落分享。
- **视觉风格**：以 shadcn 的中性色 token 为基线，优化卡片阴影、边框、圆角、页头与移动端布局；所有颜色差异通过 `--background`、`--foreground`、`--card`、`--border` 等 token 适配深浅主题。

## 外链与映射链接

### 站外链接提示

- host 与站点域名一致的绝对链接视为站内链接；相对路径、根路径、`#` 锚点、`mailto:`、`tel:` 不触发外链提示。
- 其他绝对 http/https 链接由构建阶段改写到本站确认页 `/leave.html?url=<编码后的原 URL>`，并标记 `data-external-link`、`data-external-url`，加上 `target="_blank"` 与 `rel="noopener noreferrer"`。点击后在新标签页打开本站提示页，页面展示即将前往的目标 URL；点「继续访问」才在同一个新标签页跳转并上报点击，原文章标签保留。确认页提供「关闭此页」按钮。
- `leave.html` 的脚本只接受合法的 http/https 目标；缺少或非法 `url` 参数时显示无效提示并隐藏继续访问按钮。旧的页内 `<dialog>` 提示已移除。

### 短链映射（易变外链）

适合下载页、发布页、活动地址等目标可能变化的链接。文章只写固定短链 `/go/<name>`，真实目标保存在 D1，在后台「短链映射」里维护；以后改目标不用改文章、重建站点或重新部署 Worker。

1. 文章里写站内短链：

```md
[下载最新版](/go/vodka-releases)
```

2. 登录 `/admin.html`，打开「短链映射」，填写名称（例如 `vodka-releases`）和真实目标 URL 后保存。列表支持按名称或目标 URL 搜索、按启用状态筛选、分页（默认每页 20 条）；已有映射可点「编辑」修改目标，也可启用、停用或删除。后台修改立即生效，点击统计继续按短链名称累计。

3. 访问 `https://blog.example.com/go/vodka-releases`：先显示确认页（展示当前最终目标，不计数），点「继续访问」进入 `/go/vodka-releases/confirm`，Worker 原子增加点击量后 302 到最新目标；「关闭此页」按钮只关闭当前新标签页。

- 文章 Markdown 里的 `/go/<name>` 链接同样由构建阶段加上 `target="_blank"` 与 `rel="noopener noreferrer"`：点击后在新标签页打开确认页，点「继续访问」后在同一个新标签页完成 302 跳转，原文章标签保留。两类确认页现在视觉与操作一致，都会展示最终 URL、提供「继续访问」与「关闭此页」；区别仅是目标来源：直链由 URL 参数传入，短链由 Worker 从 D1 解析。
- name 规则与 slug 相同：`^[a-z0-9]+(?:-[a-z0-9]+)*$`，长度 1–80。目标必须是绝对 `http://` 或 `https://` URL，禁止 `javascript:`、`data:`、相对路径、协议相对 URL。
- 后台映射存 D1 `link_mappings` 表，优先于 `worker/src/links.json`；后者只保留为代码内置的静态兜底（模板示例只有 `example-link`），日常改目标不需要编辑它。
- 停用后台映射后，该 name 不再跳转（提示页和确认页均返回 404），也不会回退到同名静态内置项；已有点击量保留，重新启用后恢复。更新目标 URL 不会改变启用状态，也不会重置点击量。
- 删除后台映射后，该 name 会立即失效；如果 `links.json` 里仍有同名内置项，则会回退到内置目标。同名内置项被后台覆盖时，删除覆盖即可恢复内置目标。
- 打开提示页本身不计数；未配置或非法 name 返回 404 提示页；`?url=` 等查询参数不会改变目标，避免开放重定向。每次新增、修改、启停、删除都会写后台操作日志。
- 新部署或升级模板后首次使用前，先执行 D1 迁移（新增 `0007_link_mappings.sql`、`0008_link_mapping_status.sql`）：`npx wrangler d1 migrations apply futurvo-blog-views-db --remote`，再运行 `npm run worker:deploy`。

## Worker API 概览

所有接口与 `/go` 都挂在站点域名下（同源）。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/v1/health` | 健康检查，执行 D1 轻量查询；成功 200，D1 异常 503 |
| GET | `/api/v1/site` | 读取站点信息 `{ title, description, author, url }`（存于 KV `site:config`，未配置时返回空字符串） |
| POST | `/api/v1/admin/login` | 后台登录：body `{ "password": "<ADMIN_TOKEN>" }`，校验成功后签发 8 小时有效的会话 token，并写登录审计日志（含 IP、地域） |
| POST | `/api/v1/admin/logout` | 退出登录：注销会话 token，写退出日志 |
| GET | `/api/v1/admin/logs` | 操作日志：需要会话 token；分页参数 `?page=1&pageSize=20`（`pageSize` 1–100），返回 `logs` 与 `pagination: { page, pageSize, total, totalPages }`（含 IP、国家/地区/城市/机房/时区、User-Agent、详情） |
| GET | `/api/v1/admin/stats` | 热度管理：需要会话 token；返回 `views`（展示阅读量）、`realViews`（真实阅读量）、`tags`（展示标签热度）、`realTags`（真实标签热度） |
| POST | `/api/v1/visit` | 前台访客上报：body `{ "fingerprint": "...", "path": "/page/..." }`；按指纹 upsert 到 `visitors` 表（记录访问次数、首末访问时间、IP、Cloudflare 地域、User-Agent、最近路径） |
| GET | `/api/v1/admin/visitors` | 访客统计：需要会话 token；`?page=1&pageSize=20` 服务端分页，返回 `visitors`、`pagination { page, pageSize, total, totalPages }`、`totalVisits` |
| PUT | `/api/v1/admin/stats` | 热度管理：需要会话 token；body `{ "views": { "slug": N }, "tags": { "标签": N } }`，**只修改展示列**，真实列保持不变；写入 `stats_update` 审计日志 |
| PUT | `/api/v1/admin/site` | 后台管理：写入站点信息，需要会话 token `Authorization: Bearer <token>`；body 为 `{ title, description, author, url }`；修改写入审计日志 |
| GET | `/api/v1/state` | 聚合状态接口：始终返回 `site`；带 `slugs` / `hot` / `tags` 参数时同时返回 `views` / `hot` / `tags`（前台首页、文章页使用，替代原先的 site + overview 两次请求） |
| GET | `/api/v1/overview` | 批量查询 slug 阅读量，并返回热点排行与热门标签；首页一次请求拿到全部动态数据；不递增 |
| GET | `/api/v1/tags` | 按标签阅读量返回热门标签，`?limit=8`（1–20） |
| POST | `/api/v1/views` | 文章阅读量原子自增并累加标签阅读量；body `{ "slug": "...", "tags": ["标签1", "标签2"] }`（`tags` 可省略）；返回最新值、热点与热门标签 |
| POST | `/api/v1/link-clicks` | 上报站外绝对链接点击，body `{ "url": "..." }` |
| GET | `/api/v1/admin/links` | 短链映射：需要会话 token；支持 `?q=<名称或URL关键词>&status=all\|enabled\|disabled&page=1&pageSize=20`（`pageSize` 1–100）；返回当前页 `links`（`key`、`url`、`enabled`、`clicks`、`createdAt`、`updatedAt`）与 `pagination: { page, pageSize, total, totalPages }` |
| POST | `/api/v1/admin/links` | 新增或更新短链映射：需要会话 token；body `{ "key": "<name>", "url": "https://..." }`；新增返回 201 且默认启用，更新 URL 返回 200，不改变启用状态；立即生效并写审计日志 |
| POST | `/api/v1/admin/links/<name>/status` | 启用或停用短链映射：需要会话 token；body `{ "enabled": true \| false }`，成功返回更新后的 `link`，不存在返回 404，并写审计日志 |
| DELETE | `/api/v1/admin/links/<name>` | 删除 D1 中的短链映射：需要会话 token；成功返回 `{ deleted: true, key }`，不存在返回 404，并写审计日志 |
| GET | `/api/v1/link-clicks` | 查询外链与映射链接累计点击量 |
| GET | `/go/<key>` | 映射链接跳转提示页（不计数），目标来自后台 D1 映射或 `links.json` 兜底 |
| GET | `/go/<key>/confirm` | 映射点击计数并 302 到当前配置目标 |
| OPTIONS | `/api/v1/*` | CORS 预检（主要用于本地跨端口调试） |

通用约束：

- 站点标题、描述、作者、站点地址来自 `GET /api/v1/site`（KV）；运行时前端通过合并接口 `GET /api/v1/state` 与页面数据一起读取。构建时（`pages.yml` 自动用 `CNAME` 设置 `SITE_INFO_API_BASE`）也会调用 `/api/v1/site` 并烘焙进静态 HTML、RSS、sitemap。
- 首页只发一次 `GET /api/v1/state?slugs=...&hot=10&tags=8`；文章页首次 `POST /api/v1/views` 的响应直接带 `site`、`views`、`hot`、`tags`，同一会话再次打开才走 `GET /api/v1/state`。前端把 `site` 单独缓存 5 分钟、state 响应缓存 2 分钟（localStorage + 内存），归档/标签/关于页有新鲜 site 缓存时不再请求后端；任何写操作后清理 API 缓存。
- Worker 使用 Hono 作为路由库：`src/routes/` 只放路由表，`src/handlers/` 放接口实现，`src/services/` 放共享数据/会话/审计逻辑，`src/app.ts` 负责 CORS、来源校验和 404/错误处理。
- 动态数据在浏览器本地按 60 秒 TTL 缓存（localStorage，请求失败时回退到过期缓存，写操作成功后清空缓存），并发重复请求会合并，刷新页面不会重复请求 API。
- 标签阅读量来自 `POST /api/v1/views` 随文章传入的 `tags`；没有阅读数据的标签会回退为按文章数排序的「推荐标签」。
- 访客统计：前台每个页面加载时用浏览器特征（UA、语言、平台、屏幕、时区、Canvas 等）在本地计算 16 位十六进制哈希作为指纹（缓存在 localStorage），连同当前路径 POST 到 `/api/v1/visit`；Worker 按指纹去重统计独立游客数并累计访问次数，同时记录 IP 与 Cloudflare 地域信息。后台「访客统计」页分页查看，不保存 Cookie。
- 热度分「真实值」与「展示值」：每次真实阅读会让两列同时 +1；后台「热度管理」只能修改展示列，首页热点文章/热门标签永远按展示列排序，真实列只读。文章与标签的真实值分别存在 `views.real_views`、`tag_views.real_views`。
- Worker 校验 `Origin`（`vars.ALLOWED_ORIGINS`）；带不允许 Origin 的 API 请求返回 403 `ORIGIN_NOT_ALLOWED`；不带 Origin 的 curl/服务端请求允许。前端同源请求不需要 CORS。
- API 响应包含 `Cache-Control: no-store`、`X-Content-Type-Options: nosniff`、`Vary: Origin`；所有 D1 查询参数绑定。
- 错误响应统一为 `{ "error": { "code": "...", "message": "..." } }`。
- Worker 不保存文章、不渲染 Markdown、不代理整站资源；`/go/<key>` 仅返回固定无脚本提示页。
- 只保存累计点击量（`external` 为规范化后的 URL，`mapping` 为 key），不保存点击明细、IP、User-Agent、Referer、Cookie 或用户标识。
- 后台管理页为 `/admin.html`（GitHub Pages 静态页），使用独立的后台 Console UI，不复用前台样式和脚本；登录获取的会话 token 仅存于当前浏览器 `sessionStorage`，有效期 8 小时，过期或退出后失效。审计日志保存在 D1 的 `admin_logs` 表中，后台「操作日志」页按每页 20 条分页查看。

## 测试

```bash
npm test
```

- 站点测试：`site/test/core.test.ts` 校验 frontmatter schema、日期与排序、manifest、图片引用解析；`site/test/code-copy.test.ts` 校验代码块复制文本的换行归一化；`site/test/build.test.ts` 用临时 fixture 执行完整 `astro build`，验证输出文件、草稿排除、manifest、链接标记、外链提示占位、原始 HTML 处理、代码高亮、非法 slug 与缺失图片构建失败等。
- Worker 测试：`worker/test/worker.test.ts` 使用 Miniflare + 本地 D1 应用 `worker/migrations/` 迁移，覆盖健康检查、overview/views/tags、link-clicks、`/go` 提示页与 confirm 计数、后台短链映射 CRUD、分页/搜索/状态筛选、启停与覆盖优先级/校验、并发自增、CORS、参数/请求体校验等。
- 测试不依赖真实网络、真实 D1 或生产 Worker。

## 故障排查

- **同源 `/api/...` 返回 404 或 HTML 页面**：确认已执行 `npm run worker:deploy` 绑定 `blog.example.com/api/*` 与 `/go/*` 路由、`zone_name` 正确，且 Cloudflare 的 `blog` 记录为 Proxied；确认没有给站点域名设置 Worker 自定义域或整站路由。
- **API 返回 403 ORIGIN_NOT_ALLOWED**：检查 `worker/wrangler.jsonc` 的 `vars.ALLOWED_ORIGINS` 是否包含当前页面来源（含协议和端口，完整匹配）。
- **映射链接返回 404**：检查 name 是否符合 slug 规则，并在后台「短链映射」或 D1 `link_mappings` 表确认该映射存在；如果只存在于 `worker/src/links.json`，确认当前 Worker 已部署包含它的版本。
- **后台看不到「短链映射」或接口 404**：需要部署包含路由的新 Worker（`npm run worker:deploy`）以及对应的新后台静态页；并确认 D1 已应用 `0007_link_mappings.sql`、`0008_link_mapping_status.sql` 迁移。
- **映射链接目标没变化**：若在后台修改，先刷新列表确认保存成功，并检查是否有另一个同名映射/旧 Worker 版本；若修改的是 `worker/src/links.json` 内置兜底，需要重新部署 Worker。静态站点无需重新构建。
- **构建失败提示 slug 不合法**：检查 `content/posts/` 或 `content/drafts/` 文件名是否匹配 `^[a-z0-9]+(?:-[a-z0-9]+)*$` 且不超过 80 字符。
- **构建失败提示日期非法**：frontmatter 的 `date` 必须带时区，例如 `2026-12-22T19:30:00+08:00`；日期值必须真实存在。
- **构建失败提示图片或 cover 不存在**：检查文件是否在 `content/images/` 或 `site/public/`，Markdown 图片请使用 `/images/...` 根路径。
- **本地 Worker 启动失败/D1 不可用**：先执行 `npx wrangler d1 migrations apply futurvo-blog-views-db --local`；确认 `worker/wrangler.jsonc` 的 `database_id` 已填入有效值。
- **修改站点域名后 canonical / sitemap / CNAME 还是旧域名**：确认 `site/public/CNAME`、`site/public/robots.txt`、`site/src/config.ts`、`site/astro.config.mjs` 四处都已改成你的域名，再重新 push 触发构建。
