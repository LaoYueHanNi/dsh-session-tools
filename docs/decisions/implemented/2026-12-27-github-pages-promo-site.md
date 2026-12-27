# DR: 同仓独立构建 GitHub Pages 宣传站、实机展示页与自动同步更新日志

Status: implemented

## Problem

插件已具备完整的 60 秒 2K 宣传片痛点叙事、`docs/images/` 下的 4 组实机高清截图以及 Keep a Changelog 规范的 `CHANGELOG.md`，但缺少可直接对外展示的交互式宣传落地页、独立实机截图画廊与在线更新日志页。若将前端站点依赖接入根目录 `package.json` 或在网站目录重复拷贝截图与版本文案，既会污染插件本体依赖与 npm 发包结构，也会导致发版升号或刷新截图后站点与仓库脱节。

## Decision

在仓库内新增完全独立的 `website/` 子工程，并通过独立 GitHub Actions 工作流 `.github/workflows/pages.yml` 自动构建部署至 GitHub Pages：

1. **依赖与发包隔离**：`website/` 自带独立的 `package.json`、`pnpm-workspace.yaml` 与 `pnpm-lock.yaml`，不接入根目录依赖树，也不在根 `package.json` 的 `files` 白名单内，插件本体的类型检查、双版本兼容矩阵 CI、单测与 npm 发包均不受影响。
2. **三页静态多入口（MPA）**：Vite 配置 `index.html`（痛点与交互演示首页）、`showcase/index.html`（独立实机截图展示页）与 `changelog/index.html`（完整更新日志与检索页）三个入口，以 `SITE_BASE=/<repo>/` 输出纯静态产物，确保在 GitHub Pages 子路径下直接访问或刷新 `/showcase/`、`/changelog/` 不出现 404。
3. **构建期单源事实（SSOT）**：`website/vite.config.ts` 在构建期直接读取根目录 `package.json` 注入包名、版本号（`version`）、许可协议与 `engines.dsh` / `engines.node` 兼容声明，扫描 `src/index.ts` 得出已注册工具数量，并通过虚拟模块 `virtual:changelog` 解析根目录 `CHANGELOG.md`（支持版本导语、分组与子项，开发模式支持热更新）；同时通过 `repoAssetsPlugin` 直接回源根目录 `docs/images/*` 与 `icon.svg`，构建完成后同步复制到 `website/dist/`，仓库不存放第二份副本。
4. **痛点驱动演示与媒体收敛**：首页提供 3 个脱胎自宣传片的网页原生交互演示（人肉传话与 `/` 选会话、单会话膨胀与新建/分叉、Naive 轮询/互读陷阱与单向主动回报契约）；B 站宣传片链接统一收敛于 `website/src/config/site.ts` 的 `SITE_META.bilibiliVideoUrl`，采用纯外链卡片跳转；实机页对仅中文界面的细节截图在英文模式下标注 `ZH UI capture` 且隐藏无效语言切换按钮。
5. **仅在发版 tag 与手动触发时部署**：`.github/workflows/pages.yml` 与 `.github/workflows/publish.yml` 对齐，仅监听版本 tag 推送（`v*`、`[0-9]*`）与 `workflow_dispatch`，避免日常推送 `main` 频繁重建或在未发版前把半成品提前暴露到线上（且直接监听 `push.tags` 可规避 `GITHUB_TOKEN` 创建 Release 无法链式触发 `release` 事件的 GitHub Actions 限制）。

## Alternatives considered

- **在根目录直接安装 Vite 与前端站点依赖**：会扩大根 `pnpm-lock.yaml` 与 `verify.yml` 双宿主兼容矩阵的依赖解析风险，且与插件自身的 `tsdown` 客户端打包边界混杂，放弃。
- **在 `website/public/` 复制一份 `docs/images/` 截图和静态版本文案**：每次通过 `readme-screenshot-refresh` 刷新截图或发版升号都容易遗漏同步，违背单源事实原则，放弃。
- **采用文档框架（VitePress / Docusaurus）或独立仓库托管**：文档框架不适合承载三组高度定制的跨会话痛点交互状态机；独立仓库则无法在构建期直接消费根目录的 `package.json`、`CHANGELOG.md` 与 `docs/images/`，维护成本高，放弃。
- **使用 SPA 客户端路由配 `404.html` 重定向**：在 GitHub Pages 子路径下处理深链接与 SEO 元信息不如三入口 MPA 直接干净，放弃。

## Consequences

- **所得**：宣传站与插件本体同仓演进且依赖完全隔离；每次发版修改 `package.json` / `CHANGELOG.md` 或刷新 `docs/images/` 后，页面版本号、兼容要求、工具数量、最新动态、完整更新日志与实机截图自动同步，零人工替换成本。
- **代价**：仓库新增独立锁文件 `website/pnpm-lock.yaml` 需随网站依赖更新同步维护；首次启用前需在 GitHub 仓库 `Settings → Pages` 中将发布源设为 `GitHub Actions`。
