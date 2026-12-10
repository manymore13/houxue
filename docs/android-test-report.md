# Android 真机测试报告（2026-12-10）

配套用例：[`docs/android-test-cases.md`](android-test-cases.md)。本报告只记录**真机实测**结果，
每条判定均对应一次实际点击/触摸与截图或 DOM/日志证据。

## 1. 结论

- 用例 **33 条**：**PASS 31**、**FAIL 1**（G01，移动端终端被能力开关关闭）、**BLOCKED 1**（G02，依赖 G01）。
- 实测发现 **8 个真实缺陷**，全部已修复并在同一台真机上回归通过（详见第 3 节）。
- 其中用户报告的「预览打不开」根因不在预览组件：**任何文件都打不开**（路径被强制转成反斜杠），
  文件无法进入编辑器，自然没有预览入口。修复后 Markdown 预览正常渲染。
- 交付基线：`npm run build` 退出码 `0`；`cargo test` 63 passed + 6 passed，0 failed；
  新增路径单测 `node --test` 15 passed。

## 2. 环境与构建

| 项 | 值 |
|---|---|
| 设备 | OPPO Pad `OPD2401`，Android 16 / API 36，arm64-v8a，2120×3000 @420dpi |
| WebView | 138.x |
| 分支 / HEAD | `feat/mobile-platform` @ `281e71a` + 本轮修复 |
| 安装包 | `com.houxue.app` debug，`app-arm64-debug.apk`（含本轮修复） |
| 连接方式 | 无线 ADB（USB 中途掉线后自动回连 `192.168.3.85`） |
| 屏幕 | 实测期间设置 `screen_off_timeout=2147483647` 保持常亮 |

```text
npm run build                      → 0
cargo test --manifest-path src-tauri/Cargo.toml
  houxue_lib                       63 passed; 0 failed
  e2e_real_repo                     6 passed; 0 failed
node --test src/utils/pathUtils.test.ts
  tests 15 / pass 15 / fail 0
```

## 3. 缺陷清单（发现 → 根因 → 修复）

| # | 现象 | 根因 | 修复 |
|---|---|---|---|
| 1 | 打开任意文件报 `读取文件信息失败: No such file or directory`，连带 Markdown 预览不可用（用户报障） | `editorStore.openFile` 用 `path.replace(/\//g,"\\")`，Android 的 `/data/...` 变成 `\data\...`，Rust `fs::metadata` 必然 ENOENT | 新增跨平台路径模块 `src/utils/pathUtils.ts`（`normalizePath`/`joinPath`/`dirname`/`basename`/`relativeTo`/`isPathInside`/`isSamePath`/`pathKey`），按路径自身形态判定 Windows/POSIX；16 个调用点全部改为调用模块，不再字符串拼路径 |
| 2 | 通过工作区浏览器切换后，旧工作区的标签页仍可编辑 | `WorkspacePickerModal` 只调 `openWorkspace`，未走桌面端的「保存 + 清空标签」流程 | 切换前 `saveAllDirty()` + `clearTabs()`，与 `File → Open...` 桌面路径一致 |
| 3 | 触控键条的 `Tab`/`Esc`/方向键与 `#` `-` 等 Markdown 片段点击无反应 | 按钮抢走焦点导致 `activeElement` 不是编辑器；合成的 `KeyboardEvent` 与 `execCommand("insertText")` 在 Android WebView 均不生效 | 按钮 `pointerdown/mousedown` 阻止默认行为保持焦点 + 记录最近可编辑元素兜底；控制键直接调 CodeMirror 命令（`indentMore`/`insertNewlineAndIndent`/光标移动），片段走 `view.dispatch(replaceSelection)` |
| 4 | 手指拖拽分隔条无法改变宽度（鼠标可以） | 分组器只绑定 `mousedown/mousemove`，且缺 `touch-action`，触摸被浏览器判为滚动并 `pointercancel` | App / 编辑器 / Git 变更列表 / Git Log 的分隔条统一改 Pointer Events，并给 `.houxue-splitter-v/h` 加 `touch-action: none` |
| 5 | 删除提示写「Move … to Recycle Bin?」，但 Android 实际是永久删除 | 文案沿用桌面语义 | 移动端改为 `Delete … permanently?`，状态栏改为 `Deleted: <name>` |
| 6 | 文件上下文菜单「Open In Explorer」在平板上点了没反应 | 后端 `reveal_in_explorer` 非 Windows 分支是静默空实现 | 移动端不渲染该项 |
| 7 | `Tools → Open Terminal...` 点了什么都不发生（面板被弹回 Git） | 无 PTY 平台仍显示为可点击；`App.tsx` 又把 terminal tab 强制切回 git | 与 `Run` 菜单一致：`disabled: !platform.supportsLocalPty` |
| 8 | Project 面板空态显示「Open Folder...」，点击调系统目录选择器（移动端返回 `content://`，必失效） | 空态复用了桌面入口 | 移动端改为「Open Workspace...」，打开应用内工作区浏览器 |

> 观察（未改）：底部 Git 面板默认高度下「Unversioned Files」列表会被提交区裁切，需要滚动才能看到第二项；
> 可拖拽放大，但默认值偏小。

## 4. 用例结果

| 编号 | 判定 | 实测要点 / 证据 |
|---|---|---|
| TC-A01 | PASS | `am start` 后 ≤5 s 出现完整 IDEA Classic 布局（菜单栏/Project/编辑区/Git/状态栏），无白屏；`tc-a01-01.png` |
| TC-A02 | PASS | 杀进程重启后自动恢复工作区 `houxue-test` 与 `mobile-note.md` 标签页 |
| TC-A03 | PASS | 连续操作约 50 分钟后 `TOTAL PSS 149875 KB ≈ 146 MB`；`logcat` 无 `FATAL EXCEPTION` / Rust `panicked` |
| TC-B01 | PASS | `File → Open...` 打开应用内 `Open Workspace` 弹窗，非系统选择器；顶部显示 `/data/user/0/com.houxue.app/workspaces`；`tc-b01-01.png` |
| TC-B02 | PASS | 仅列出目录 `demo2 / demo3 / notes`，名称升序；根目录下的 `zzz.txt` 未出现 |
| TC-B03 | PASS | 当前工作区高亮并带 `current`；点击仅关闭弹窗，状态栏仍为 `Ready`，未触发重载 |
| TC-B04 | PASS | 点击 `demo2` 后弹窗关闭、状态栏 `Opened workspace demo2`、Project 根与 Git 面板同步切换 |
| TC-B05 | PASS | 在 `notes/a.md` 输入 `DIRTY-TEST` 后切到 `demo2`：磁盘内容已含该文本，切换后编辑器标签为空；再次切回内容为已保存版本 |
| TC-B06 | PASS | 临时移走 workspaces 目录后打开弹窗显示 `No workspaces yet.` + 引导文案，无红色错误条；`tc-b06-01.png` |
| TC-B07 | PASS | 弹窗内 `New Workspace…` → 新建 `demo3` → 自动打开，弹窗关闭 |
| TC-B08 | PASS | `Cancel`、右上 `X`、遮罩空白区三种方式均关闭且不改变当前工作区 |
| TC-B09 | PASS | 欢迎屏与 Project 空态均为 `Open Workspace...`（无 `Open Folder...`）；`Open Workspace... / New Workspace... / Clone Repository...` 三个入口分别打开对应弹窗 |
| TC-C01 | PASS | 新建 `a.md` 后 `Changes 1 file`，状态 `A` |
| TC-C02 | PASS | `Stage All` → `Staged 1 file`；`Unstage All` → 回到 `Unversioned Files`；`tc-c02-01.png` |
| TC-C03 | PASS | 设置作者身份后提交成功 `954f541`；Log 显示提交信息、作者 `Lei Yanlian`、`in 2 branches: HEAD, master`；`tc-c03-03.png` |
| TC-C04 | PASS | 修改后点击变更文件，diff 出现红色删除块与绿色新增行（`3 differences`）；`tc-c04-02.png` |
| TC-C05 | PASS | 分支面板 `+ New` → `feature/t1`，提示 `Created and switched to feature/t1`，分支标签同步 |
| TC-C06 | PASS | 未跟踪文件 `Rollback` → 确认后从列表与磁盘同时消失；移动端提示 `Delete tmp2.txt permanently?` |
| TC-D01 | PASS | `https://gitee.com/mirrors/gin.git` 与 `https://github.com/manymore13/houxue-test.git` 均克隆成功，树/分支/`No modified tracked files` 正常；`tc-d01-01.png` |
| TC-D02 | PASS | `Git → Fetch` 提示 `Git Fetch completed`；`.git/FETCH_HEAD` 由 0 → 2531 字节 |
| TC-D03 | PASS | `Git → Pull...` 提示 `Git Pull completed`（up-to-date 场景） |
| TC-D04 | PASS | 无凭据推送返回可操作错误：`Git Push failed: 推送到 origin 失败: 没有可用于该远端的凭据，请在 Settings > Git 中配置访问令牌`，应用无崩溃、弹窗保留 |
| TC-D05 | PASS | 凭据表单保存后列表显示 `github.com / manymore13 / ghp_…0000 / 2026-12-10 10:50`（脱敏），删除后 JSON 为 `[]`；Git 作者身份保存后提交立即生效 |
| TC-E01 | PASS | 新建 `mobile-note.md` → 输入中文 → `Save All`：磁盘 46 字节且 UTF-8 正确 |
| TC-E02 | PASS | Markdown 预览渲染标题、列表、表格、代码块；窄视口下单栏；`preview-fixed-01.png` |
| TC-E03 | PASS | 长按文件行 500 ms 弹出上下文菜单：`Open / New / Rename… / Delete… / Copy Path/Reference / Reload from Disk`（移动端已无 `Open In Explorer`）；`tc-e03-02.png` |
| TC-E04 | PASS | 键条 `Tab` 产生缩进、`Enter` 换行、`#` 片段插入；点击后焦点仍在编辑器（`activeElement.isContentEditable = true`） |
| TC-F01 | PASS | 横竖屏下菜单栏不被状态栏遮挡、底部状态栏不被手势条覆盖，无 1px 溢出 |
| TC-F02 | PASS | 竖屏 807 px：侧栏收为图标栏（抽屉式），Markdown 单栏且隐藏 split 按钮，键条与 Git 面板仍可用；`tc-f02-01.png` |
| TC-F03 | PASS | 手指拖拽 Git 分隔条：left 507 → 447（修复前完全无响应，日志探针显示 0 个指针事件） |
| TC-F04 | PASS | 点击 `File/Git/Tools` 首次点击即展开子菜单，无“开了又关”；子项可点击 |
| TC-G01 | FAIL | 移动端终端不可达：`PlatformInfo.supportsLocalPty=false` 时 `TerminalPanel` 不挂载，`Tools → Open Terminal...` 被强制弹回 Git（现已置灰）。Rust 侧 `workspace_shell` 已实现命令解释器，但前端未开放入口。本轮修复：先把入口置灰消除「点了没反应」，开放终端需拆能力位后另行回归 |
| TC-G02 | BLOCKED | 依赖 G01；当前构建无法进入终端，无法验证 `cd ..`/`git status`/`clear` 行为 |

## 5. 限制与后续

1. **真实成功推送未验证**：需要一枚有 `repo` 权限的 GitHub PAT。已用测试凭据验证了凭据的保存/脱敏/删除链路（D05），
   但 `Push` 的成功路径仍需真实 token 复测。SSH 目前仅回退 `ssh-agent`，Android 无 agent、也无密钥导入入口，
   因此移动端实际只有 PAT 一条路。
2. **移动端终端**：`workspace_shell` 已具备 `ls/cat/git …` 等命令，若产品决定开放，需要把
   `supports_local_pty` 拆成「PTY」与「内置 Shell」两个能力位，并补一轮真机回归。
3. 证据截图与日志保留在 `.tmp-shots/android-tc/`（`.gitignore` 已忽略），文件名与本报告引用一致。
