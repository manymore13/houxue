# AGENTS.md — Houxue 项目地图与协作记忆

> 供 AI 编程助手快速定位模块、遵守架构约束与验证标准的精简项目记忆。

## 1. 项目概览与技术栈
- **项目定位**：Houxue —— 高密度、轻量级 IntelliJ IDEA 2024.3 Classic 风格桌面文档与 Git 工作台（Windows 优先，目标运行时内存 150–250MB）。
- **前端（`src/`）**：React 19 + TypeScript + Vite 6 + Tailwind CSS + Zustand 5 + CodeMirror 6（`@codemirror/merge`）+ `markdown-it` / KaTeX / Mermaid + `xterm.js`。
- **后端（`src-tauri/`）**：Tauri 2 + Rust（`notify` 防抖监听、Git CLI 封装、Windows ConPTY、原子写回 `session.json`）。

## 2. 目录地图
- `src/components/chrome/`：`TitleMenuBar.tsx`（级联菜单）、`BreadcrumbToolbar.tsx`、`StatusBar.tsx`（可点击切换 EOL/缩进/只读/Power Save）、`BottomToolBar.tsx`、`BranchDropdown.tsx`、`ToastContainer.tsx`
- `src/components/editor/`：`CodeMirrorEditor.tsx`（CM6 + `Compartment` 动态排版/主题/只读）、`EditorWorkspace.tsx`、`MarkdownPreview.tsx`、`TabBar.tsx`
- `src/components/git/`：`GitPanel.tsx`、`LocalChangesView.tsx`、`LogView.tsx`、`LogBranchTree.tsx`、`DiffViewer.tsx`、`ImageDiffViewer.tsx`
- `src/components/modals/`：`SettingsModal.tsx`（主题/字体字号行高/可录制 Keymap）、`NewEntryModal.tsx`、`LocalHistoryModal.tsx`、`InvalidateCachesModal.tsx`、`QuickOpenModal.tsx`、`GlobalSearchModal.tsx`、`AboutModal.tsx`、`GitNewTagModal.tsx`、`GitDeleteTagModal.tsx`、`GitPushModal.tsx`
- `src/components/sidebar/`：`ProjectTree.tsx`、`OutlinePanel.tsx`、`ToolWindowRail.tsx`、`RightToolWindowRail.tsx`
- `src/stores/`：`uiStore.ts`（布局/弹窗/设置/Power Save）、`editorStore.ts`（标签页/保存/只读/EOL/格式化）、`workspaceStore.ts`（目录树/最近项目/关闭项目）、`gitStore.ts`、`localHistoryStore.ts`（内存版本快照）
- `src/services/`：`backend.ts`（统一适配器接口）、`tauriBackend.ts`（Tauri IPC）、`mockBackend.ts`（浏览器预览降级）、`sessionPersistence.ts`（即时落盘）
- `src/utils/`：`keymap.ts`（快捷键注册/录制/匹配）、`markdownRenderer.ts`、`exportHtml.ts`、`fileIcons.tsx`
- `src/styles/`：`tokens.css`（主题 CSS 变量）、`idea-classic.css`（Classic Light / Darcula / High Contrast 与打印样式）
- `src-tauri/src/`：`lib.rs`（命令注册）、`fs.rs`（文件 CRUD + `SelfWriteGuard`）、`watcher.rs`（300ms 防抖 + `unwatch_workspace`）、`git.rs`、`search.rs`、`pty.rs`、`session.rs`
- `src-tauri/tests/e2e_real_repo.rs`：真实临时仓库 E2E 集成测试

## 3. 核心架构约束与避坑指南
1. **双后端同步**：新增 Tauri 命令时，必须同步更新 `src-tauri/src/lib.rs`、`src/services/backend.ts`、`src/services/tauriBackend.ts` 和 `src/services/mockBackend.ts`，保证浏览器与桌面端一致可用。
2. **Zustand v5 + React 19 选择器禁忌**：禁止 `useXxxStore((s) => ({ a: s.a, b: s.b }))` 返回新对象字面量（会触发 `Maximum update depth exceeded`）；应拆分为原子 selector 或在事件/Effect 内用 `getState()`。
3. **会话持久化与向后兼容**：
   - 本地配置与工作区会话统一保存在 `%APPDATA%\com.houxue.app\session.json`（浏览器模式降级到 `localStorage`）；若新目录尚无 `session.json`，`session.rs` 自动从旧目录 `com.ider.app\session.json` 迁移。
   - Rust `SessionState` 必须保留 `#[serde(rename_all = "camelCase", default)]`，新增字段须提供 `Default`，避免旧配置反序列化失败。
   - 前端仅在 `loadSession()` 成功返回后才开启自动持久化（`sessionReadyRef` / `markSessionHydrated`），防止读取异常时用空状态覆盖磁盘配置；关键变更（Settings OK/Apply、打开/清理项目、关闭窗口）调用 `persistSessionNow()` 立即落盘，避免 500ms 防抖未触发即关闭窗口。
4. **主题与编辑器动态配置**：
   - 通过 `document.documentElement.dataset.theme` 切换 `intellij-light` / `darcula` / `high-contrast-light`。
   - 编辑器字体、字号、行间距、缩进、换行、行号、只读、主题统一通过 `CodeMirrorEditor` 的 `Compartment` 热更新，不重建 `EditorView`。
5. **快捷键单一数据源**：所有全局快捷键定义于 `src/utils/keymap.ts`，由 `useGlobalShortcuts.ts` 匹配并在 `TitleMenuBar.tsx` 与 `SettingsModal.tsx` 中复用；录制快捷键时需在捕获阶段阻止事件冒泡。
6. **Power Save Mode 语义**：开启后跳过自动保存定时器、失焦自动保存与后台 `fs:changed` / `git:dirty` 刷新，但手动 `Ctrl+S` 与 `Reload All from Disk` 保持可用。
7. **Git Tag 与 Push 语义**：
   - `GitPushModal`（`Ctrl+Shift+K` / 工具栏与菜单 Push / `Commit and Push...`）提供双栏待推送 Commits + 变更文件预览、Tag 预览、`Push tags`（`Current Branch` / `All`，持久化上次偏好）与 `Force Push`（`--force-with-lease`）。
   - 后端 `git_push` 分步执行分支推送与 Tag 推送（避免 `git push --tags` 漏推分支），且 `Current Branch` 模式通过 `git tag --merged HEAD` 一并推送当前分支可达的轻量与附注 Tag（避免原生 `--follow-tags` 忽略轻量 Tag）。
8. **CI 发布约束**：`.github/workflows/release.yml` 会在构建前从推送的 `v*` Git Tag（或 `workflow_dispatch` 的 `version` 输入）自动解析版本号并运行 `node scripts/release.mjs <version> --no-git`，临时同步更新 `package.json`、`package-lock.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml` 和 `src-tauri/Cargo.lock`，因此只需打 Tag 并推送即可触发打包，无需提前在源码中手动修改版本号（本地同步工具 `npm run release` 仍保留可用）；前端 `AboutModal.tsx` 通过 `vite.config.ts` 注入的 `__APP_VERSION__` 自动读取 `package.json` 版本号；Windows 便携版 zip 上传前支持删除同名旧资产保证幂等。

## 4. 常用命令与验证标准
- 前端浏览器预览：`npm run dev`（`http://localhost:5173/`）
- 桌面端开发联调：`npm run tauri dev`
- 交付前必跑验证：
  - `npm run build`（`tsc --noEmit && vite build` 零错误）
  - `cargo test --manifest-path src-tauri/Cargo.toml`（全部单元与 E2E 测试通过）
- Git 提交规范：遵循 Conventional Commits（如 `feat(menu): ...`、`fix(git): ...`），按功能模块分笔提交。
