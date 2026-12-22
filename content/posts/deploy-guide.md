---
title: "部署指南：把蜉蝣部署到你的域名"
date: 2026-12-22T20:00:00+08:00
summary: "从 Fork 模板到上线：一步步配置 GitHub Actions、Cloudflare D1 与 Worker、DNS 和 GitHub Pages。"
tags: ["部署", "教程"]
cover: "/images/deploy-guide/cover.svg"
draft: false
pinned: false
---

> 这篇教程会带你把蜉蝣部署到自己的域名：静态页面交给 GitHub Pages，阅读量、热点排行和映射链接由 Cloudflare Worker + D1 在同源下提供。全程大约 15～20 分钟。

文中统一用 `blog.example.com` 代表你的博客域名，`example.com` 代表接入 Cloudflare 的主域名，`<your-github-username>` 代表你的 GitHub 用户名。实际操作时请全部替换成你自己的信息。

## 开始之前

- 一个 GitHub 账号
- 一个 Cloudflare 账号，且域名已经接入 Cloudflare（域名服务器 NS 托管在 Cloudflare 上）
- 本地安装 Node.js 22 LTS 和 npm

## 第 1 步：Fork 模板并启用 Actions

打开模板仓库页面，点击右上角的 **Fork**，把它复制到你自己的账号下。

![GitHub 上 Fork 模板仓库](/images/deploy-guide/step-01-fork.png)

*图 1：点击 Fork 创建属于自己的仓库*

Fork 完成后，GitHub 默认不会在 fork 中运行工作流。进入仓库的 **Actions** 标签页，点击按钮启用 workflows。

![在 Actions 页面启用工作流](/images/deploy-guide/step-02-enable-actions.png)

*图 2：Fork 后需要手动启用 Actions*

启用之后，每次 push 到 `main` 都会自动运行 CI 和 Deploy Pages。把仓库 clone 到本地，安装依赖：

```bash
git clone https://github.com/<your-github-username>/futurvo-blog.git
cd futurvo-blog
npm ci
```

## 第 2 步：设置站点域名

把 `site/public/CNAME` 改成你的站点域名（例如 `blog.example.com`）。模板里其余的站点身份信息不再写进代码：标题、描述、作者和站点地址会存到 Cloudflare KV，在部署完成后从后台管理页填写。

文章里的站内链接建议用相对路径（例如 `/archive.html`），这样换域名时不用改文章。前端 API 请求默认就是同源相对路径，不需要配置 API 地址。

## 第 3 步：创建 D1 并部署 Worker

回到项目根目录，登录 Cloudflare 并创建 D1 数据库：

```bash
npx wrangler login
npx wrangler d1 create futurvo-blog-views-db
npx wrangler kv namespace create SITE_KV
```

![终端里创建 D1 数据库](/images/deploy-guide/step-03-d1.png)

*图 3：复制输出中的 `database_id`*

把输出中的 `database_id` 填进 `worker/wrangler.jsonc`，同时把域名、Zone 和允许来源改成你自己的：

```jsonc
{
  "d1_databases": [
    {
      "binding": "DB",
      "database_name": "futurvo-blog-views-db",
      "database_id": "YOUR_D1_DATABASE_ID",
      "migrations_dir": "migrations"
    }
  ],
  "kv_namespaces": [
    { "binding": "SITE_KV", "id": "YOUR_KV_NAMESPACE_ID" }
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

几个容易填错的地方：

- `binding` 必须保持 `DB`，代码里用的是 `env.DB`。
- `zone_name` 是主域名 `example.com`，不要带 `blog.`；`pattern` 才是完整站点域名。
- 只需要 `/api/*` 和 `/go/*` 两条路径 Route，**不要**给站点域名设置 Worker 自定义域或整站路由，否则静态页面会被 Worker 接管。
- `kv_namespaces` 的 `id` 填 `wrangler kv namespace create SITE_KV` 输出的 id，`binding` 保持 `SITE_KV`（站点信息就存在这里）。
- `ALLOWED_ORIGINS` 是逗号分隔的允许来源，生产必须包含 `https://blog.example.com`。

然后应用数据库迁移并部署 Worker：

```bash
cd worker
npx wrangler d1 migrations apply futurvo-blog-views-db --local
npx wrangler d1 migrations apply futurvo-blog-views-db --remote
cd ..
npm run worker:deploy

# 设置后台管理令牌（按提示输入一个自定义的强令牌，不要写进仓库）
cd worker
npx wrangler secret put ADMIN_TOKEN
cd ..
```

![Wrangler 部署 Worker 成功](/images/deploy-guide/step-04-worker-deploy.png)

*图 4：看到 `/api/*` 和 `/go/*` 两条 Route 即部署成功*

## 第 4 步：在 Cloudflare 配置 DNS

进入 Cloudflare 控制台，选择你的主域名 `example.com`，打开 **DNS → Records**，点击 **Add record** 添加一条记录：

- 类型：`CNAME`
- 名称：`blog`
- 目标：`<your-github-username>.github.io`
- 代理状态：**Proxied / 橙色云**
- TTL：`Auto`

![Cloudflare DNS 添加 CNAME 记录](/images/deploy-guide/step-05-dns.png)

*图 5：CNAME 指向 `<your-github-username>.github.io`，并保持橙色云代理*

Worker Routes 只在域名处于 Proxied（橙色云）状态时生效。静态页面由 Cloudflare 正常回源 GitHub Pages；Cloudflare 侧建议把 SSL/TLS 模式设为 **Full (strict)**。

## 第 5 步：push 上线并验证

提交改动并 push 到 `main`：

```bash
git add -A
git commit -m "Configure my blog"
git push origin main
```

打开仓库的 **Actions** 页面，可以看到 `CI` 和 `Deploy Pages` 两个工作流。等它们都变成绿色对勾，静态站点就部署完成了。

![GitHub Actions 中 CI 与 Deploy Pages 都成功](/images/deploy-guide/step-06-actions.png)

*图 6：CI 与 Deploy Pages 均为 success*

现在打开 `https://blog.example.com`，应该能看到和下图类似的首页：

![部署完成后的博客首页](/images/deploy-guide/step-07-live.png)

*图 7：部署完成后访问自己的域名*

再检查一下同源 API 和映射链接：

```bash
curl https://blog.example.com/api/v1/health
# {"ok":true,"service":"futurvo-blog-views","version":"1"}

curl -I https://blog.example.com/go/example-link
# HTTP/2 200
```

首页和文章页能看到阅读量、热点排行在加载，就说明同源 API 已经接通了。

## 第 6 步：初始化站点信息（后台管理）

部署完成后访问 `https://blog.example.com/admin.html`（GitHub Pages 上的独立后台页面），输入刚才设置的 `ADMIN_TOKEN` 登录。登录成功后 Worker 会签发一个 8 小时有效的会话 token，后续操作都使用这个 token；填写站点标题、描述、作者和站点地址并保存。保存后这些信息写入 Worker KV，`GET /api/v1/site` 会返回它们，前台页面加载时会自动读取并渲染。

登录成功/失败、退出登录和每次修改站点信息都会写入 D1 的 `admin_logs` 审计日志，记录 IP、Cloudflare 地域信息、User-Agent 和操作详情；在后台左侧点击「操作日志」即可查看。

后台左侧的「热度管理」可以手动修改每篇文章的展示阅读量和每个标签的展示热度（真实阅读量/真实热度只读，每次阅读两列同时 +1；首页热点永远按展示列排序），支持搜索、按标签筛选、分页，以及「随机填充假数据」用于测试推荐展示。

后台左侧的「访客统计」会显示独立游客数、总访问次数，以及按指纹去重后的访客列表（IP、地域、访问次数、最近访问路径等）；列表同样按服务端分页。

也可以直接用接口写入：

```bash
# 1. 登录换取会话 token
curl -X POST https://blog.example.com/api/v1/admin/login \
  -H "Content-Type: application/json" \
  -d '{"password":"<ADMIN_TOKEN>"}'
# 返回 {"token":"...","expiresAt":"..."}

# 2. 用会话 token 写入站点信息
curl -X PUT https://blog.example.com/api/v1/admin/site \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{"title":"<站点标题>","description":"<站点描述>","author":"<作者>","url":"https://blog.example.com"}'
```

静态 HTML、RSS、sitemap 会在 GitHub Actions 构建时自动从 `/api/v1/site` 读取并烘焙进去；运行时页面也会再从接口读取一次，所以后台改完信息刷新页面即可看到。

## 本地开发

在推送之前，可以完全在本地调试。在项目根目录执行一条命令：

```bash
npm run dev
```

脚本会先应用本地 D1 迁移，然后同时启动本地 Worker（`http://127.0.0.1:8787`）和 Astro dev（`http://localhost:4321`），并把 `/api`、`/go` 代理到 Worker —— 开发时和线上一样走同源请求，不需要设置 `PUBLIC_API_BASE`，按 Ctrl+C 会同时退出两个进程。

首次运行前需要先按第 3 步在 `worker/wrangler.jsonc` 填好 `database_id`（本地开发也可以用任意 UUID 占位）。本地调试也可以直接运行 `npm test` 和 `npm run build`。

## 常见问题

| 现象 | 排查方向 |
| --- | --- |
| `/api/...` 返回 404 或 HTML | 确认 Worker 已部署、Routes 绑定到 `blog.example.com/api/*` 和 `/go/*`，`zone_name` 正确，且 Cloudflare DNS 为 Proxied（橙色云）；确认没有给站点域名设置 Worker 自定义域 |
| API 返回 403 `ORIGIN_NOT_ALLOWED` | 检查 `ALLOWED_ORIGINS` 是否完整包含当前页面来源（协议 + 域名 + 端口） |
| 站点标题/描述为空或还是旧值 | 访问 `/admin.html` 检查站点信息是否已保存；首次推送后需要等 Worker 部署并完成一次新的构建 |
| 映射链接返回 404 | 检查 key 是否存在 `worker/src/links.json`、是否符合 slug 规则，修改后重新 `npm run worker:deploy` |
| 线上首页不是最新内容 | 打开 Actions 看 `Deploy Pages` 是否成功；不确定时等一两分钟重新触发一次 |

## 图片放在哪里

每篇文章的图片建议放在 `content/images/<文章 slug>/` 下，例如本文的图片都在 `content/images/deploy-guide/`，文章里用 `/images/deploy-guide/step-01-fork.png` 引用，不同文章的图片不会混在一起。
