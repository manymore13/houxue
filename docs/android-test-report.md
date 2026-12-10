# Android 真机测试报告（2026-12-10）

配套用例：[`docs/android-test-cases.md`](android-test-cases.md)。本报告只记录**真机实测**结果，
每条判定均对应一次实际点击/触摸与截图或 DOM/日志证据。

## 1. 结论

- 用例 **37 条**（第 1 轮 33 条 + 第 2 轮凭据/粘贴 4 条）：**PASS 35**、**FAIL 1**（G01，移动端终端被能力开关关闭）、**BLOCKED 1**（G02，依赖 G01）。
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

## 5. 第 2 轮：模拟器回归（Git 凭据 + 设置粘贴）

真机已归还，本轮改在 Android 模拟器上验证「凭据配置/粘贴/私有仓库克隆」这一组改动。

| 项 | 值 |
|---|---|
| 设备 | AVD `houxue_x64_api35`，Android 15 / API 35，x86_64，2560×1600 |
| 加速 | WHPX（`emulator -accel-check` 通过） |
| 安装包 | `app-x86_64-debug.apk`（`--target x86_64`，189 MB） |
| 驱动方式 | `adb forward tcp:9222 localabstract:webview_devtools_remote_<pid>` + `scripts/android-cdp.mjs`（本轮新增 `key` 命令，可发 `ctrl+v` 这类组合键） |
| 基线 | `npm run build` → 0；`cargo test` → 66 + 6 + 1 passed，0 failed |

| 编号 | 判定 | 证据 |
|---|---|---|
| TC-D05 | PASS | `Settings → Git` 保存 gitee.com 与 `10.0.2.2:<port>` 两组凭据，表格显示 host / 用户名 / 掩码 `tok-…cret` / 时间；删除链路沿用上一轮结论 |
| TC-D06 | PASS | 剪贴板有内容时聚焦 Token 框，软键盘候选条直接给出剪贴板项（`••••••••••••`），点击后 `input.value` 变为 `HX_TOKEN_ABC123`（DOM 回读确认）。**注意**：Android WebView 对 JS 的 `navigator.clipboard.readText()` 返回 `Read permission denied`，因此移动端只能靠系统粘贴；已据此把应用内「Paste」失败文案改成「请长按输入框用系统粘贴」 |
| TC-D07 | PASS | 点 `Gitee` 后 Host 自动填 `gitee.com`、用户名提示变「个性地址（gitee.com/xxx 里的 xxx）」、出现「去 Gitee 生成令牌 ↗」与「权限：勾选 projects…」提示；把 `https://gitee.com/manymore13/houxue.git` 粘进 Host，下方实时显示「将保存为 gitee.com」 |
| TC-D08 | PASS | 无凭据克隆 `http://10.0.2.2:8125/repo.git`：**8 秒内失败**（无交互卡死），文案为「没有可用于该远端的凭据，请在 Settings > Git 中配置访问令牌」+「该主机还没有保存访问令牌：打开 设置 → Git → Git Credentials 填入后重试」，并附 `ca_file=… exists=true` 诊断 |
| TC-D09 | PASS | 保存凭据后重试同一主机：本地 Basic-Auth 服务侧日志出现 `GET /info/refs?service=git-upload-pack -> 401` 紧接 `-> 200`（第二次请求携带 `Authorization` 且校验通过），证明**保存的令牌确实被发送**；clone 最终因测试服务器（自行实现的 smart-HTTP，缺 `git-http-backend`）协议细节未完成，属夹具限制而非应用问题。换公网 `https://gitee.com/mirrors/gin.git` 克隆完整落地（`README.md`/`auth.go` 等文件存在于设备工作区） |

本轮附带结论：

- x86_64 emulator 是唯一可行路径：**i686 不可用**（Android NDK 的 `i386/libatomic.a` 是 150 字节空壳，
  `AtomicU64` 相关符号 `__atomic_fetch_add_8` 等在加载期解析失败，APK 直接 `UnsatisfiedLinkError`）。
- x86_64 的 OpenSSL 需要 `no-asm`（`aes-cfb-avx512.s` 的 `#alloc` 段注释被 clang 集成汇编器拒绝），
  该补丁与 perl shim 一样属于本机环境适配，未进仓库代码。
- **文件系统同步修复的设备级验证**（同一 AVD，外部进程写入 `workspaces/gin`）：
  正常路径新建目录 **~450–480ms** 出现在树里（watcher 300ms 防抖）；
  被 watcher 设计性忽略的 `dist/` 目录只能在 **6s 轮询**后出现（证明兜底层生效）；
  外部 `rm -rf` 一个**已展开**的目录后，该目录与其子项同时从树中消失（不再残留缓存子节点）。

## 6. 限制与后续

1. **真实成功推送未验证**：需要一枚有 `repo` 权限的 GitHub PAT。已用测试凭据验证了凭据的保存/脱敏/删除链路（D05），
   但 `Push` 的成功路径仍需真实 token 复测。SSH 目前仅回退 `ssh-agent`，Android 无 agent、也无密钥导入入口，
   因此移动端实际只有 PAT 一条路。
2. **移动端终端**：`workspace_shell` 已具备 `ls/cat/git …` 等命令，若产品决定开放，需要把
   `supports_local_pty` 拆成「PTY」与「内置 Shell」两个能力位，并补一轮真机回归。
3. **私有仓库端到端克隆**：本轮用自建 Basic-Auth 服务证明了令牌被发送，但完整 clone 受夹具协议限制；
   拿到真实私有库 + PAT 时应补一条 D09 的完整回归。
4. 证据截图与日志保留在 `.tmp-shots/android-tc/`（`.gitignore` 已忽略），文件名与本报告引用一致。
