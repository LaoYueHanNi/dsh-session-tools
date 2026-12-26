# DR: 通过 npm 分发，tag 触发 GitHub Actions + OIDC Trusted Publishing

Status: implemented

## Problem

插件此前的唯一安装方式是把自己的本地目录指给 Desktop 的「添加插件」，等于没有分发：用户拿不到版本号、无法升级、无法验证产物来源，贡献者也没有可复现的安装路径。仓库里没有 `LICENSE`、没有 `.gitignore`、没有发布脚本，`package.json` 还带着 `private: true`，任何 `npm publish` 都会失败。

## Decision

包名 `@laoyuehanni/dsh-session-tools`，首个发布版本 `0.1.0`（已公开发布，`package.json` 不带 `private: true`）。

发布走两条路径，二者产物一致：

- 手动先跑通：`npm publish --access public`，由 `prepublishOnly` 串起 `typecheck → check:decisions → build:all → test`，任一步失败即拒绝发布。
- 自动化：推送 `v*` 或纯数字 tag 触发 `.github/workflows/publish.yml`。工作流先校验 tag 与 `package.json` 版本严格相等且提交位于 `origin/main` 分支上，再用 `pnpm install --frozen-lockfile` 重装、升级 npm CLI 到 11.5.1+，执行 `npm publish --provenance --access public`（`*-alpha.*` 自动挂 `--tag alpha`，其余含 `-` 的预发布版自动挂 `--tag next`）；npm 发布成功后通过 `scripts/release-notes.mjs` 从根目录 `CHANGELOG.md` 提取对应版本段落（含完整变更对比链接）自动创建或更新 GitHub Release（缺失时自动降级 `--generate-notes`，预发布自动标记 `--prerelease`）。
- 认证使用 npm Trusted Publishing（OIDC）：工作流声明 `id-token: write` 与 `contents: write`（用于创建/更新 GitHub Release），`NODE_AUTH_TOKEN` 显式置空，不存任何静态令牌。

`files` 白名单收 `lib`、`locale`、`docs/DETAIL.md`、`docs/DETAIL.zh.md`、`cordis.patch.yml`、`icon.svg`、`CHANGELOG.md` 与两份 README。`lib/` 不入库，由 `prepublishOnly` 现场构建。

## Alternatives considered

- **继续本地目录 / git 直装** —— 输在没有版本号、没有 provenance、升级只能靠手动替换目录；也谈不上「开源发版」。
- **用 Secrets 存 `NPM_TOKEN`** —— 输在一个长期有效、带发布权限的静态令牌必须被保管和轮换；OIDC 让 npm 在发布时按工作流身份换取短期凭证，令牌从未落地。
- **沿用 `actions/setup-node` 的 `registry-url`** —— 输在 setup-node 会写 `.npmrc` 并注入一个占位 `NODE_AUTH_TOKEN`，那个假令牌优先级高于 OIDC 认证，发布会直接 401；因此工作流刻意不配 `registry-url`。
- **只做 CI、不做本地发布** —— 输在首次配置（建仓库、配 trusted publisher）周期长，本地 `npm publish` 是更快的第一次反馈；两者保留，互相不阻塞。

## Consequences

- 代价：发版流程更严谨——打 tag 前须确保提交在 `main` 分支上、`package.json` 版本与 tag 一致、且已在 `CHANGELOG.md` 补全对应版本段落；`prepublishOnly` 每次发布都会完整执行类型检查、决策校验、构建与测试；`pnpm-lock.yaml` 必须入库以保证 CI `--frozen-lockfile` 成立。
- 换来：可审计的 provenance 记录、无需保管发布令牌、`alpha` / `next` / 稳定版自动分流、一条失败即阻断的发布闸门，以及从 `CHANGELOG.md` 一键同步 GitHub Release 的零手工发版体验。