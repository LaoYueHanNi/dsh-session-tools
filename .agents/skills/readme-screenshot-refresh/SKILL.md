---
name: readme-screenshot-refresh
description: >-
  当 dsh-session-tools 新增界面功能或 UI 改版后，协同更新中英文 README、docs/DETAIL.md 与 docs/DETAIL.zh.md、screenshots.json 及决策记录，并按双语脱敏与逐张视觉验收规范刷新截图。
  触发: 更新README, 刷新截图, 重拍截图, 文档截图同步, README图片
---

# README 说明与双语脱敏截图刷新流程

面向 `dsh-session-tools` 维护者的文档与截图刷新流程：与同系列插件（`dsh-token-usage`、`dsh-git-worktree`）保持一致的双语对齐、隐私脱敏与逐张视觉验收标准。

核心原则：**真实 `dsh web` 渲染 + 隔离演示会话（不碰真实 `~/.dsh`）+ 双语严格对齐 + 零隐私泄露 + 逐张视觉验收**。

---

## 一、梳理增量变更（严禁凭记忆写文案）

1. 查询上次刷新文档或截图至今的变更范围：
   ```sh
   git log <上次commit>..HEAD --stat
   ```
2. 核对一手来源：`docs/releases/*.md`、`docs/decisions/implemented/*.md`、`locale/`、`src/client/` 改版组件与工具定义。
3. 规划本轮需要呈现或刷新的截图范围（建议按功能模块命名，中英文配对为 `<shot>.png` 与 `<shot>_zh.png`，统一放在 `docs/images/`）：
   - `hero`（可选主视觉图，用于 README 顶部 Hero 与插件市场首图）
   - `slash-menu`（输入框 `/` 菜单「会话消息」：按工作区分组、搜索与「运行中」角标）
   - `handoff-cards`（发送/创建回执卡片、收件预览卡片展开与气泡内联会话 Chip）
   - `session-panel`（右侧 Session 面板「跨会话交接」追踪列表）
   - `quick-actions`（侧边栏右键「向此会话发消息」或划选文字「发给其他会话」）

---

## 二、采集双语脱敏截图

### 前置条件
- 本机已安装 `dsh`（复用 `web` profile，脚本会在临时 `DSH_HOME` 中以 `link:` 自动挂入当前插件，不碰真实 `~/.dsh`）；
- 本机浏览器已连接 Kimi WebBridge 扩展（`http://127.0.0.1:10086`）；
- **Windows 保活注意**：在 Windows 下运行 `kimi-webbridge.exe start` 时，普通短命命令退出后 Job Object 会随带关闭刚启动的守护进程。自动化场景需先用常驻守护任务拉起扩展服务保持 `127.0.0.1:10086` 在线，全部采图完成后再结束守护任务。

### 执行采集脚本

```sh
# 全量刷新：构建插件 + 准备虚构工作区 acme-web + 隔离 DSH_HOME 启动 dsh web + 采集双语高清截图
node scripts/capture-readme-shots.mjs

# 跳过构建，仅重拍指定镜头与语言
node scripts/capture-readme-shots.mjs --no-build --only slash-menu --lang zh

# 复用已启动的 dsh web 实例（避免写入仓库任何文件）
node scripts/capture-readme-shots.mjs --url "http://127.0.0.1:3192/?token=<TOKEN>"
```

### 采集保障清单
- **消除扩展视觉干扰**：每次 CDP `Page.captureScreenshot` 前自动隐藏 `#kimi-webbridge-agent-visuals`，截完立即恢复。
- **清晰度与 1:1 裁切**：锁定统一视口与 DPR（`1560x1180`、`DPR 2`），从侧边栏右缘起算裁切，避免左侧无关内容露出或右缘截断。
- **双语同态**：中文图（`<shot>_zh.png`）与英文图（`<shot>.png`）对应同一工作区、同一交互步骤与同一状态。
- **回退方案**：若当前环境未运行 Kimi WebBridge，也可通过内置浏览器子代理在隔离 `DSH_HOME` 中按相同脱敏标准采集，并保持与脚本镜头命名一致。

---

## 三、逐张视觉验收（1 轮并行读图）

用 `read_file` **一次性并行读取** 本轮新增或更新的全部 PNG，逐项核对：
- **零隐私泄露**：无真实项目名、无真实会话标题、无本机盘符/用户名绝对路径、无带 `?token=` 的地址栏。
- **视觉与构图完整**：文字锐利无模糊、无顶部或右缘截断、无扩展发光边框、无 `undefined` / 原始 i18n key 残留。
- **双语严格对称**：中文图与英文图对应同一状态、同一气泡与同一菜单分组。

如某张图构图或文案异常，修正后单独重拍并复验。

---

## 四、同步双语文档、清单与决策记录

1. **双语对齐**：同步更新 `README.zh.md` 与 `README.md`（Hero、核心亮点表格、功能正文、配图路径与 `alt`）；如涉及用户可见功能变化，同步更新插件详情页 `docs/DETAIL.zh.md` 与 `docs/DETAIL.md`。
2. **市场截图清单**：一旦引入 `docs/images/` 核心 showcase 图，同步在根目录维护 `screenshots.json`（按展示顺序记录路径数组）。
3. **决策记录与校验**：非平凡文档、工具链或截图机制变更，须在 `docs/decisions/implemented/` 新增或更新决策记录并执行：
   ```sh
   pnpm run check:decisions
   git diff --check
   git status -s
   ```
4. **红线约束**：
   - 除非用户主动声明，**禁止修改 `package.json` 版本号**；
   - **严禁将带 `?token=` 的 URL 或本机真实路径写入仓库文件或提交信息**；
   - 是否自动提交及提交风格遵循仓库 `AGENTS.md` 与用户个人提交规范；未获明确批准前先总结变更等待确认。
