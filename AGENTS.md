# Agent notes for this repository

- **非平凡变更必须带决策记录**：在同一个提交里新增或更新 `docs/decisions/` 下的记录，规范见 [`docs/decisions/README.md`](./docs/decisions/README.md)。非平凡 = 改变行为、架构、跨文件契约、工具链、测试策略、磁盘或线上格式；纯机械局部编辑豁免。先搜索同主题，更新已有记录优先于新建。提交前跑 `pnpm run check:decisions`。
- **禁止自动打版本**：除非用户明确要求，不要 bump `package.json` 的 `version`，不要执行 `npm publish` 或推送 `v*` tag。版本与发布由用户决定；发版升号应作为独立 `chore` 提交，并同步在根目录 `CHANGELOG.md`（供 `publish.yml` 自动同步为 GitHub Release）及 `docs/releases/` 中补充对应版本说明。打 tag 推送前须在本地先跑完整验证链确认全绿。
- **包已公开发布**：`0.1.0` 已发布至 npm，`package.json` 不带 `private: true`（该字段实际从未设置，此前本文与发版记录声称带此字段系记载失实，已于 2026-11-21 勘误）。若要恢复私有闸门（加回 `private: true`），须由用户明确指示；`private` 字段不影响 `npm pack`、测试与 `dsh plugin add` 的本地安装。
- **改动后必须跑完整验证链**：`pnpm run typecheck && pnpm run build:all && pnpm test`。三者全绿才算完成，构建产物 `lib/` 不入库。
- **`lib/` 是构建产物**，已在 `.gitignore` 中；它通过 `files` 白名单进入 npm tarball，由 `prepublishOnly` 现场构建。
- **包名变更需要三处同步**：`package.json` 的 `name`、`cordis.patch.yml` 里 `insert[].name`、以及已安装 profile 的 `package.json`（dependencies 键名与 `dsh.profile.bundles` 数组）。
- **客户端产物契约**：`lib/client.js` 必须由 `tsdown.config.ts` 的 banner/footer 包成 `window.__ModuleLoader__.load` 工厂，且 `id` 等于包名。改动 `src/client` 后必须重新 `pnpm run build:client`，浏览器侧还需刷新页面才生效。
- **行为契约**：投递是单向的。任何改动都不得引入"发起方读取或轮询目标会话"的路径；回报只能由接收方主动 `session_send` 发回。`session_read` 仅用于用户明确要求查看某会话。
- **UI 克制与双语规范**：新增或调整弹窗/面板/设置 UI 时保持紧凑克制，避免堆砌常驻说明小字，文案与交互按中英文双语同步维护。
- **文档分工与同步**：`docs/DETAIL.md` / `docs/DETAIL.zh.md` 是插件详情页正文（面向用户），`CHANGELOG.md` 是 Keep a Changelog 规范的统一更新日志（发版时自动同步至 GitHub Release），`docs/releases/` 保留逐版本详述，`README.md` / `README.zh.md` 是仓库首页（双语，改动需同步两份，结构与 Hero/徽章/亮点表规范对齐同系列插件）。
- **自带工作流 Skills**：功能完成后的端到端浏览器验收见 [`.agents/skills/dsh-plugin-feature-test/SKILL.md`](./.agents/skills/dsh-plugin-feature-test/SKILL.md)；文档与双语脱敏截图刷新见 [`.agents/skills/readme-screenshot-refresh/SKILL.md`](./.agents/skills/readme-screenshot-refresh/SKILL.md)。
