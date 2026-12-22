---
title: "欢迎来到蜉蝣"
date: 2026-12-22T19:30:00+08:00
summary: "蜉蝣的第一篇示例文章，介绍写作方式、站外链接提示与基础功能。"
tags: ["公告", "博客"]
cover: "/images/sample.svg"
draft: false
pinned: true
---

这是一个以 GitHub 仓库为唯一内容源的静态技术博客。文章写在 `content/posts/`，提交并推送到 main 后自动构建发布。

## 基本能力

- 最新文章与归档按日期展示
- 支持标签、RSS、sitemap 与文章置顶
- 首页与文章页均为静态输出，可直接阅读

## 链接示例

- [外部链接示例](https://example.com/)
- [站内绝对链接示例](https://blog.futurvo.cc/archive.html)
- [邮件联系示例](mailto:hello@example.com)

站外绝对链接点击时会先显示跳转提示，确认后才会离开本站。

## 图片示例

![本地示例图片](/images/sample.svg)

## 代码示例

```ts
export function greet(name: string): string {
  return `Hello, ${name}!`;
}
```

## 表格示例

| 能力 | 提供方 |
| --- | --- |
| 静态页面 | GitHub Pages |
| 内容管理 | Git 仓库 |
| 站点构建 | Astro |
