# 蜉蝣

以 GitHub 仓库为唯一内容源的个人技术博客，使用 Astro 构建为静态站点，并通过 GitHub Actions 自动部署到 GitHub Pages。

- 生产站点：https://blog.futurvo.cc
- 内容入口：`content/posts/<slug>.md`
- 站点构建：Astro 纯静态输出到 `site/dist`
- 自动发布：push 到 `main` 后由 GitHub Actions 自动构建并部署到 GitHub Pages

## 目录结构

```text
.
├─ package.json                 npm workspaces 与统一脚本
├─ package-lock.json
├─ content/
│  ├─ posts/<slug>.md           文章 Markdown（唯一内容源）
│  └─ images/                   文章图片，构建时复制到发布根 /images/
├─ site/
│  ├─ astro.config.mjs          站点、Markdown 处理、图片复制、链接标记
│  ├─ public/                   CNAME、robots.txt、favicon 等静态文件
│  ├─ src/
│  │  ├─ config.ts              站点配置
│  │  ├─ content.config.ts      内容集合与 frontmatter 校验
│  │  ├─ lib/core.ts            校验、日期、排序、manifest 纯逻辑
│  │  ├─ lib/posts.ts           文章加载与本地图片/cover 校验
│  │  ├─ layouts/ components/   Astro 布局与组件
│  │  ├─ pages/                 首页、文章页、归档、标签、404、RSS、sitemap、posts.json
│  │  ├─ scripts/blog.ts        前端交互脚本
│  │  └─ styles/global.css      响应式样式与可访问性
│  └─ test/                     单元测试与构建集成测试
└─ .github/workflows/
   ├─ ci.yml
   └─ pages.yml
```

## 环境要求

- Node.js 22 LTS
- npm（使用 `package-lock.json`，不要提交 `node_modules`）

```bash
npm ci
```

## 常用命令

在仓库根目录执行：

```text
npm run dev             本地静态站点预览（Astro dev，默认 http://localhost:4321）
npm run build           构建 site/dist
npm run preview         预览构建结果
npm run typecheck       站点类型检查
npm run test            运行站点测试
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

未知 frontmatter 字段会被忽略。

### 3. 图片

- 图片放在 `content/images/`，可使用子目录；构建时原样复制到 `dist/images/`。
- Markdown 和 cover 使用根路径引用：`![描述](/images/foo.webp)`、`cover: "/images/cover.webp"`。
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

- 首页与归档的第一页静态生成，保证首屏可直接阅读；翻页由浏览器读取 `/data/posts.json` 后动态渲染，不再生成额外的分页 HTML 文件。
- 首页每页 `latestLimit` 篇（默认 10），第 2 页起地址为 `/?page=2`、`/?page=3`…
- 归档每页 `archivePageSize` 篇（默认 10），第 2 页起地址为 `/archive.html?page=2`、`/archive.html?page=3`…
- 首页与归档超过一页时显示“上一页 / 下一页”和页码状态，并更新 canonical / og:url。
- 可用环境变量覆盖每页数量：`PUBLIC_PAGE_SIZE`、`PUBLIC_ARCHIVE_PAGE_SIZE`。

推送 main 后由 GitHub Actions 构建并部署到 GitHub Pages。

## 外链提示

- 文章 Markdown 中 host 为 `blog.futurvo.cc` 的绝对链接视为站内链接；相对路径、根路径、`#` 锚点、`mailto:`、`tel:` 不触发外链提示。
- 其他绝对 http/https 链接由构建阶段标记 `data-external-link` 并加 `rel="noopener noreferrer"`。点击时前端先弹出跳转提示，显示完整目标 URL：取消/Esc 留在当前页，点击“继续访问”才导航到目标。
- 无 JS 时外链仍按原 href 直接打开；使用新标签/右键菜单打开可能绕过前端提示，属于静态站可接受的限制。

## GitHub Pages 与 DNS

1. 在 GitHub 创建公开仓库（例如 `futurvo-blog`）并推送 main。
2. 仓库 Settings → Pages → Source 选择 **GitHub Actions**；如页面提示，自定义域填写 `blog.futurvo.cc`。
3. 在 DNS 服务商处添加记录：
   - 类型：`CNAME`
   - 名称：`blog`
   - 目标：`<owner>.github.io`（例如 `coplensasbian.github.io`）
4. 等 GitHub Pages 检测域名并签发 HTTPS 证书后，在 Pages 设置开启 **Enforce HTTPS**。
5. 验证 `https://blog.futurvo.cc/` 返回首页且证书有效。

工作流：

- `.github/workflows/ci.yml`：pull_request 与 push main 时运行 `npm ci`、`npm run typecheck`、`npm test`、`npm run build`。
- `.github/workflows/pages.yml`：push main（或手动触发）构建并部署 `site/dist` 到 GitHub Pages。

## 测试

```bash
npm test
```

- 站点测试：`site/test/core.test.ts` 校验 frontmatter schema、日期与排序、manifest、图片引用解析；`site/test/build.test.ts` 使用临时 fixture 执行完整 `astro build`，验证输出文件、草稿排除、manifest、链接标记、外链提示占位、原始 HTML 处理、代码高亮、非法 slug 与缺失图片构建失败等。
- 测试不依赖真实网络或外部服务。

## 故障排查

- **构建失败提示 slug 不合法**：检查 `content/posts/` 文件名是否匹配 `^[a-z0-9]+(?:-[a-z0-9]+)*$` 且不超过 80 字符。
- **构建失败提示日期非法**：frontmatter 的 `date` 必须带时区，例如 `2026-12-22T19:30:00+08:00`；日期值必须真实存在（如 2 月 30 日不合法）。
- **构建失败提示图片或 cover 不存在**：检查文件是否在 `content/images/` 或 `site/public/`，Markdown 图片请使用 `/images/...` 根路径。
- **Posts 为空或页面未生成**：确认文章在 `content/posts/` 一级目录、`draft` 不是 `true`、frontmatter 合法。
