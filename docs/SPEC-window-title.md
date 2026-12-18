# SPEC: 动态系统窗口标题（项目区分标识）

## 1. 目标与交付物

- **背景与目标**：多开 Houxue 窗口时，Windows 任务栏悬停预览与 `Alt+Tab` 切换界面均显示静态标题 `Houxue`，无法区分对应项目。通过动态同步系统窗口标题，让多窗口在任务栏悬停预览、任务切换器和浏览器标签页中一目了然。
- **交付物**：
  1. 窗口标题格式化纯函数（如 `formatWindowTitle(rootPath, projectName)`）及其单元测试。
  2. 前后端联动的窗口标题同步机制（桌面端更新原生 OS 窗口标题，浏览器模式同步 `document.title`）。
  3. Rust 启动期预置标题：当进程通过 `--workspace <dir>` 拉起时，在 `main_window.show()` 之前即设置 `<项目名> - Houxue`，避免窗口弹出瞬间闪烁旧标题 `Houxue`。

## 2. 现有上下文与影响范围

- `src-tauri/tauri.conf.json`：`main` 窗口默认静态标题为 `"Houxue"`（`decorations: false`）。
- `src-tauri/capabilities/default.json`：需新增 `"core:window:allow-set-title"`，允许前端调用 `getCurrentWindow().setTitle(...)`。
- `src-tauri/src/lib.rs`：在 `setup` 回调中读取已解析的 `StartupWorkspace`（或抽复用的路径 basename 辅助函数），若存在则在 `main_window.show()` 前调用 `main_window.set_title(...)`。
- `src/services/backend.ts` / `src/services/tauriBackend.ts` / `src/services/mockBackend.ts`：遵循双后端同步约束，新增 `windowSetTitle(title: string): Promise<void>`：
  - `tauriBackend.ts`：桌面端调用 `getCurrentWindow().setTitle(title)` 并同步 `document.title = title`（移动端安全忽略不报错）。
  - `mockBackend.ts`：设置 `document.title = title`。
- `src/App.tsx`：监听 `rootPath` 与 `projectName` 变化，通过 `backend.windowSetTitle(...)` 实时同步。
- `src/components/chrome/TitleMenuBar.tsx`：窗口内自定义标题栏已显示 `{projectName} - {activeTab.name}`，本次不改动。

## 3. 已敲定的关键决策

- **标题格式**：`<项目名> - Houxue`（例如 `IDER - Houxue`）。项目名置于最前，确保 Windows 任务栏窄缩略图下优先展示项目名而不被应用名前缀挤掉。
- **信息密度与视觉策略**：保持极简纯文本，不追加未保存圆点、Git 分支名、当前文件名或上一级目录路径，也不做动态 Win32 图标着色。

## 4. 边界条件与明确不做项（Non-Goals）

### 边界条件
- **无打开项目（`rootPath === null`）**：启动欢迎页或执行 `Close Project` 后，标题回退为 `Houxue`（禁止出现 `Houxue - Houxue`）。
- **根盘符 / 空目录名**：例如 `D:\` 或 `/` 等 `extractBaseName` 结果为空或仅空白字符时，做安全回退，避免出现 `- Houxue`。
- **工作区生命周期**：启动恢复上次项目、`--workspace` 新开窗口、`Open...`、`Recent Projects` 切换、`Close Project` 关闭项目时均实时同步。

### 明确不做项（Non-Goals）
- 不修改窗口内自定义标题栏 `TitleMenuBar` 的文案或布局。
- 不支持用户自定义项目别名或窗口标题持久化配置。
- 不修改 Windows 任务栏图标（`HICON`）或添加彩色徽章。

## 5. 默认假设与待控风险

- **默认假设**：
  - 浏览器预览模式（`npm run dev`）与桌面端采用完全一致的标题格式，同步更新 `document.title`。
  - 项目名沿用 `workspaceStore` 的 `extractBaseName(rootPath)` 规则。
  - 桌面端跨平台（Windows / macOS / Linux）统一走 `setTitle`；Android/iOS 等无原生窗口标题栏的平台静默忽略。
- **待控风险**：
  - 必须同步更新 `src-tauri/capabilities/default.json` 中的 `core:window:allow-set-title`，否则 Tauri v2 运行期调用 `setTitle` 会因权限不足被拒绝。

## 6. 客观验收标准

1. **单元测试**：覆盖窗口标题格式化纯函数（正常项目名、无项目 `null`、空字符串/纯空白、带末尾斜杠路径、根盘符等场景），`npm run test:unit` 全部通过。
2. **构建与 Rust 测试**：`npm run build` 与 `cargo test --manifest-path src-tauri/Cargo.toml` 零错误通过。
3. **浏览器真实交互验证**：启动 `npm run dev` 打开 `http://localhost:5173/`，验证加载项目、切换项目、执行 `Close Project` 时 `document.title` 准确在 `<项目名> - Houxue` 与 `Houxue` 间切换，Console 零报错。
4. **桌面端实机验证项**（需在交付说明中标注）：打包/运行桌面端多开 2–3 个不同项目窗口，悬停 Windows 任务栏图标与按 `Alt+Tab`，确认各窗口均显示 `<项目名> - Houxue` 且新开窗口无明显 `Houxue` 标题闪烁。
