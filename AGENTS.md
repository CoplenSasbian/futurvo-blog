# AGENTS.md — 公开仓库开发约定

本仓库是公开的模板仓库，任何改动都不得泄漏私有信息。修改代码、文档、配置或提交前：

1. 先运行 `npm run check:public`，必须通过。
2. `worker/wrangler.jsonc` 只能保留占位符（`YOUR_D1_DATABASE_ID`、`example.com`、`blog.example.com`）；真实域名、D1/Cloudflare ID、账号信息、Token 等只能放在仓库外或被 `.gitignore` 忽略的 `worker/wrangler.prod.jsonc`。
3. README 只能用 `example.com` 等占位符，不要写入真实站点域名、真实链接、邮箱、本机路径或账号信息。
4. 不要提交 `.env`、`.dev.vars`、`.wrangler/`、私钥/证书或任何凭据。
5. `.github/workflows/ci.yml` 的 `Public repo safety check` 会强制执行同一检查，不要绕过或削弱它。
6. `content/` 下的文章和图片属于作者自己的内容，安全检查不扫描、也不限制其中的链接、邮箱或作者信息；不要为了“合规”去删改文章内容。

以上约定只针对上游模板仓库本身；Fork 出来的个人博客仓库需要把占位符换成自己的真实域名 / D1 配置，`check:public` 会自动跳过模板占位符检查。
