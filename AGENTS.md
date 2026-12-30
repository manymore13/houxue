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
- `src/components/modals/`：`SettingsModal.tsx`（主题/字体字号行高/可录制 Keymap）、`NewEntryModal.tsx`、`LocalHistoryModal.tsx`、`InvalidateCachesModal.tsx`、`QuickOpenModal.tsx`、`GlobalSearchModal.tsx`、`AboutModal.tsx`、`GitNewTagModal.tsx`、`GitDeleteTagModal.tsx`、`GitNewBranchModal.tsx`、`GitDeleteBranchModal.tsx`、`GitMergeModal.tsx`、`GitRebaseModal.tsx`、`GitResetModal.tsx`、`GitStashModal.tsx`、`GitPushModal.tsx`、`GitCloneModal.tsx`
- `src/components/sidebar/`：`ProjectTree.tsx`、`OutlinePanel.tsx`、`ToolWindowRail.tsx`、`RightToolWindowRail.tsx`
- `src/stores/`：`uiStore.ts`（布局/弹窗/设置/Power Save）、`editorStore.ts`（标签页/保存/只读/EOL/格式化）、`workspaceStore.ts`（目录树/最近项目/关闭项目）、`gitStore.ts`、`localHistoryStore.ts`（内存版本快照）
- `src/services/`：`backend.ts`（统一适配器接口）、`tauriBackend.ts`（Tauri IPC）、`mockBackend.ts`（浏览器预览降级）、`sessionPersistence.ts`（即时落盘）
- `src/utils/`：`keymap.ts`（快捷键注册/录制/匹配）、`pathUtils.ts`（唯一路径权威）、`fsSync.ts`（目录指纹/受影响父目录等纯函数）、`markdownRenderer.ts`、`exportHtml.ts`、`fileIcons.tsx`
- `src/hooks/`：`useGlobalShortcuts.ts`、`useFsSync.ts`（watcher 订阅 + 聚焦刷新 + 时间戳轮询）
- `src/styles/`：`tokens.css`（主题 CSS 变量）、`idea-classic.css`（Classic Light / Darcula / High Contrast 与打印样式）
- `src-tauri/src/`：`lib.rs`（命令注册）、`fs.rs`（文件 CRUD + `SelfWriteGuard` + `dir_signatures`）、`watcher.rs`（300ms 防抖 + 错误即 rescan + `unwatch_workspace`）、`git.rs`、`search.rs`、`pty.rs`、`session.rs`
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
   - **Darcula 色值白名单**：Darcula 暗色主题依赖 `src/styles/idea-classic.css` 对固定 Tailwind 色值类的覆写（如 `bg-[#F2F7FC]` / `bg-[#EDF5FC]` / `bg-[#E3ECF7]` / `bg-[#FFF5F5]` / `bg-[#E2E2E2]` / `border-[#CFE0F0]` / `border-[#E8C4C4]` / `divide-[#F0F0F0]`）；新增弹窗或控件须优先复用已映射色值（或同步补 Darcula 覆写），并在浏览器验证时检查暗色对比度。
5. **快捷键单一数据源**：所有全局快捷键定义于 `src/utils/keymap.ts`，由 `useGlobalShortcuts.ts` 匹配并在 `TitleMenuBar.tsx` 与 `SettingsModal.tsx` 中复用；录制快捷键时需在捕获阶段阻止事件冒泡。
6. **文件系统同步三层（Project 树不刷新属高危回归）**：
   - 事件层：`watcher.rs` 300ms 防抖后 emit `fs:changed`（含 `rescan` 标志），前端 `useFsSync.ts` 只刷新**受影响父目录**（`applyFsEvents`）。
   - 自愈层：watcher 报错（Windows `ReadDirectoryChangesW` 缓冲溢出等）→ `rescan=true` → 全量 `refreshExpandedDirs` + 重载未脏标签；窗口 `focus`/`visibilitychange` 同样触发一次 rescan。
   - 兜底层：可见且非 Power Save 时每 6s 轮询 `dir_signatures`（目录 mtime），只刷新指纹变化的目录。
   - 展开语义：`toggleDir`/`expandDir` **必须重新 readDir**（缓存只用于即时显示），否则收起期间的新增文件永远不出现。
7. **Power Save Mode 语义**：开启后跳过自动保存定时器、失焦自动保存与后台 `fs:changed` / `git:dirty` 刷新，但手动 `Ctrl+S` 与 `Reload All from Disk` 保持可用。
8. **Git Tag 与 Push 语义**：
   - `GitPushModal`（`Ctrl+Shift+K` / 工具栏与菜单 Push / `Commit and Push...`）提供双栏待推送 Commits（含行内 Tag 徽章）+ 变更文件预览、未推送 Tag 预览（勾选 `Push tags` 时异步调用 `git_remote_tags` 与远端求差集，仅展示远端缺失的新 Tag，断网时降级提示）、`Push tags`（`Current Branch` / `All`，持久化上次偏好）与 `Force Push`（`--force-with-lease`）。
   - 后端 `git_push` 分步执行分支推送与 Tag 推送（避免 `git push --tags` 漏推分支），且 `Current Branch` 模式通过 `git tag --merged HEAD` 一并推送当前分支可达的轻量与附注 Tag（避免原生 `--follow-tags` 忽略轻量 Tag）。
   - `GitPanel` 通过 CSS `hidden` 保持 `LocalChangesView` 与 `LogView` 常驻挂载（避免切页重建 CodeMirror 与重复拉取 Log）；`Log` 历史 Diff 使用独立的 `commitDiff` / `commitDiffLoading`，禁止复用 `LocalChangesView` 的 `selectedDiff` 以免切页时工作区 Diff 被历史 Diff 覆盖。
9. **CI 发布约束与 AI 辅助发版流程**：
   - `.github/workflows/release.yml` 采用 `prepare` → `publish-tauri` 两阶段流水线：顶层 `concurrency` 按版本分组（`release-${{ inputs.version || github.ref }}`，`cancel-in-progress: true`），避免同版本重跑冲突；`prepare` 单 Job 解析 `v*` Tag（或 `workflow_dispatch` `version` 输入）、按版本号是否含 `-` 自动判定 `prerelease`、按 `CHANGELOG.md` 对应章节 → GitHub `generate-notes` API → `git log` 三级兜底生成 Release Notes，并预先创建/更新唯一的 Draft Release。
   - `publish-tauri` 仅构建 3 个主流 64 位安装包目标（不打绿色版/msi/rpm）：`windows-x64`（NSIS `.exe`）、`macos-universal`（Universal `.dmg`）、`linux-x64`（`.AppImage` + `.deb`）。构建前仍会幂等运行 `node scripts/release.mjs <version> --no-git` 作为兜底校验，确保 `package.json`、`package-lock.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock` 与 Tag 版本一致；构建后通过 `scripts/upload-release-assets.mjs` 重命名为带系统与架构名称的清晰文件名（`Houxue-<ver>-windows-x64-setup.exe` / `Houxue-<ver>-macos-universal.dmg` / `Houxue-<ver>-linux-x64.AppImage` / `Houxue-<ver>-linux-x64.deb`）并幂等上传到 Draft Release；前端 `AboutModal.tsx` 通过 `vite.config.ts` 注入的 `__APP_VERSION__` 自动读取 `package.json` 版本号。
   - **本地 AI 辅助发版规约**（当用户要求“帮我发个新版本”/“发版”时）：检查上一个 Tag 至 `HEAD` 的 `git log` 与改动摘要，按 SemVer 判断 `patch` / `minor` / `major`（`0.x` 阶段不擅自跳至 `1.0.0`），为新版本撰写 `CHANGELOG.md` 发布说明并向用户确认版本与内容。因 `main` 分支开启 PR 与 `CI Gate` 保护，须先从最新 `main` 切出 `chore/release-vX.Y.Z` 分支，运行 `node scripts/release.mjs <version> --no-git` 同步全部版本号文件并执行 `npm run check:versions` 校验一致，将 `CHANGELOG.md` 与版本号文件提交（`chore(release): prepare vX.Y.Z`）并提 PR；待 PR 合并进 `main` 后，切回 `main` 拉取最新提交再打 `vX.Y.Z` Tag 并推送触发 `release.yml`。
   - **CI 与 Stacked PR 协作规约**：`.github/workflows/ci.yml` 以聚合任务 **`CI Gate`** 作为 `main` 规则集唯一必填检查（PR 上必跑 `frontend` 与 `windows-latest` / `ubuntu-22.04` Rust 测试，去掉了冗余的 Node/`npm run build` 步骤）；`rust-macos`（`macos-15`）在 `push: main`、每周定时与 `workflow_dispatch` 上运行，PR 需验证 macOS 时可贴 **`run-macos`** 标签触发非阻塞检查。`pages.yml` 仅在 `push: main` 与 `workflow_dispatch` 触发（`site/src/github.ts` 在浏览器端运行时拉取 Latest Release）。若功能分支 B 依赖未合并的功能分支 A，使用 Stacked PR（PR base 先设成 A，切勿对中间 commit 点 Revert）；待 A（Squash）合入 `main` 后，执行 `git rebase --onto origin/main <A合并前的分支点> <分支B>` 并把 PR base 切回 `main`。

10. **应用图标（exe 内嵌资源）更新陷阱**：
   - 图标是**编译期**写进 exe 的 Windows 资源（RT_GROUP_ICON），改 `src-tauri/icons/*` 不会影响已存在的二进制；已安装副本与正在运行的进程都保持旧图标。
   - `tauri-build` 自身只对 `tauri.conf.json` 与 `capabilities` 声明 `cargo:rerun-if-changed`，**不监听 `icons/`**。因此只换图标文件时构建脚本不会重跑，即使 `cargo build` 也仍嵌入旧 ICO。`src-tauri/build.rs` 已补 `println!("cargo:rerun-if-changed=icons")`，勿删。
   - 验证方法：用 `win32gui.ExtractIconEx` 从目标 exe 抽图标比对，不要凭文件 mtime 判断（cargo 硬链接会保留旧 mtime）。
   - 运行中的 exe 无法直接覆盖（LNK1104），可先 `mv` 改名再写入新文件；任务栏图标需重启应用才刷新，pinned 快捷方式若仍显示旧图标可执行 `ie4uinit.exe -show` 重建图标缓存。
   - **小尺寸必须扁平化**：母版 1024 是立体渲染（斜面 + 白晕 + 投影），等比缩到 16–64px 会塌成灰雾；且 Windows Shell 合成任务栏图标时还会再软掉约 1.5px（实测：48px 源帧锐度 42，任务栏实拍仅 16）。因此 `scripts/gen-icons.py` 对 ≤64px 生成「扁平简化版」（保留 H 轮廓与青色横梁位置，去掉渐变/光晕/投影），128px 以上仍用母版立体版。
   - 图标梯度固定为 10 档 `16/20/24/32/40/48/64/96/128/256`（200% DPI 下任务栏取 48）；ICO 内 ≤128 用 32bpp DIB、256 用 PNG。改母版后重跑 `python scripts/gen-icons.py` 即可全量重生成。

11. **Git 凭据传递路径**：令牌只能通过 `GIT_CONFIG_*` 环境变量（`http.<scope>.extraheader` + 置空 `credential.helper`）传给 `git`，**禁止**写进命令行参数（同机进程可读）或内嵌进 clone URL（会进 `.git/config`）。因此 `git_clone` 的 `origin` 天然是干净 URL，不要恢复 `remote set-url` 的补丁式写法。
12. **阻塞 IO 必须下沉**：`read_dir`、`write_file`、`create_entry`、`save_pasted_image`、`rename_entry`、`trash_entry`、`path_kind`、`dir_signatures`、`reveal_in_explorer` 均为 `async fn` + `tokio::task::spawn_blocking`；同步实现以 `*_sync` 保留给单元测试调用。新增同类命令必须照此办理，否则会阻塞 IPC 线程冻结窗口。
13. **Git 测试确定性与自举调试避坑**：
   - `git_log(..., None)` 默认遍历 `--branches` 按秒级时间戳排序，在高速 macOS/Ubuntu CI 上同秒提交顺序不确定；测试断言当前分支 `HEAD` 时必须显式传 `Some("HEAD")`。
   - `git branch -d` 只要分支与上游 `@{u}` 同步即允许删除，测试“未合并拒绝删除”须构造领先上游（或无上游）的提交。
   - Windows 上 `houxue.exe` 运行中会导致 `cargo test` 链接失败（`os error 5`），可用 `cargo test --manifest-path src-tauri/Cargo.toml --lib` 单独跑全量 Rust 单元测试；需在 Houxue 桌面端操作自身仓库时，用 `npm run tauri build -- --debug --no-bundle` 编译独立 exe，避免 `tauri dev` 监听 `src-tauri/` 变动强杀进程。

## 4. 常用命令与验证标准
- 前端浏览器预览：`npm run dev`（`http://localhost:5173/`）
- 桌面端开发联调：`npm run tauri dev`
- 交付前必跑验证：
  - `npm run build`（`tsc --noEmit` + 清理 `dist/` + `vite build`，零错误）
  - `npm run test:unit`（`node --test`，需要 Node ≥ 22.18 的类型剥离）
  - `cargo test --manifest-path src-tauri/Cargo.toml`（全部单元与 E2E 测试通过）
  - `npm run check:versions`（6 处版本号一致性；CI 已接入）
  - **UI / 交互改动必做真实点击验证**：凡修改前端组件、菜单、弹窗、样式或交互流程，交付前必须启动 `npm run dev`（`http://localhost:5173/`）并通过浏览器实际打开页面，点击并操作本次涉及的核心入口与状态分支，确认**界面布局无错位/遮挡、交互符合直觉、浏览器 Console 零报错**；若涉及原生 Tauri IPC 而浏览器 Mock 无法覆盖，须在交付说明中明确标注未覆盖的桌面端验证项。
- Git 提交规范：遵循 Conventional Commits（如 `feat(menu): ...`、`fix(git): ...`），按功能模块分笔提交；**提交说明（subject 与 body）一律用英文**，与既有历史保持一致，不要写中文。
