# Android 真机测试用例（移动端工作区与 Git 工作流）

本文件是 Android 版的可执行验收清单。每条用例都必须在真机上实际执行，
并留下可复核的证据（截图 / `uiautomator` 节点 / `logcat`），不接受"代码看起来对"的推断。

配套结果记录见 `docs/android-test-report.md`。

## 1. 测试环境

| 项 | 值 |
|---|---|
| 设备 | OPPO Pad `OPD2401`（第 1 轮，真机） |
| 系统 | Android 16 / API 36 / ColorOS |
| CPU | arm64-v8a |
| 屏幕 | 2120 × 3000 物理像素，density 420（约 808 × 1143 dp） |
| WebView | 138.x（Chromium） |
| 应用 | `com.houxue.app`，versionName `0.2.2`，debug 构建 |
| 分支 | `feat/mobile-platform` |
| 网络 | 主站 `github.com:443` 不可达；`gitee.com` / `codeload.github.com` / `gitclone.com` 可达 |

> **第 2 轮（凭据与粘贴回归）跑在 Android 模拟器上**：真机已不在手边。
> 模拟器为 AVD `houxue_api29`（API 29 / `x86` 32 位，WHPX 加速），
> 因此该轮 APK 必须用 `--target i686` 构建，安装包为 `app-x86-debug.apk`。
> x86_64 系统镜像本机未安装且网络受限无法下载，故不使用。

## 2. 判定规则

- **PASS**：预期结果全部出现，且截图中可指认关键 UI 元素。
- **FAIL**：任一预期未出现，或出现崩溃、错误弹窗、状态不一致。
- **BLOCKED**：受外部条件限制（缺凭据、缺可达仓库、需要人工授权）无法判定，须写明原因与已尝试的手段。
- 每个 FAIL 必须附带：复现步骤、`logcat` 关键行、修复提交号。

## 3. 用例清单

### A. 启动与会话

| 编号 | 优先级 | 场景 | 前置条件 | 操作步骤 | 预期结果 |
|---|---|---|---|---|---|
| TC-A01 | P0 | 冷启动可用性 | 应用已安装，进程未运行 | `am force-stop` 后 `am start`，计时至首屏 | ≤ 5 s 出现 IDEA Classic 四区布局（菜单栏 / Project / 编辑区 / Git 面板 / 状态栏）；无白屏、无 ANR、无 WebView 崩溃 |
| TC-A02 | P0 | 会话恢复 | 已打开过工作区 X 且打开过文件 | 杀进程后重新启动 | 自动恢复工作区 X 与已打开标签页，Project 树展开到上次状态 |
| TC-A03 | P1 | 稳定性与内存 | 应用在前台 | 连续执行 B/C 组用例约 5 分钟后采样 | `logcat` 无 `FATAL EXCEPTION` / Rust `panicked`；PSS < 300 MB；无进程重启 |

### B. 工作区浏览器（`WorkspacePickerModal`，本次改动重点）

| 编号 | 优先级 | 场景 | 前置条件 | 操作步骤 | 预期结果 |
|---|---|---|---|---|---|
| TC-B01 | P0 | 移动端 Open 入口改用工作区浏览器 | 已打开任一工作区 | 点击 `File → Open...` | 弹出标题 `Open Workspace` 的应用内弹窗（**不**出现系统文件选择器）；弹窗顶部显示 `managedWorkspacesDir` 绝对路径 |
| TC-B02 | P0 | 只列目录且有序 | 托管目录下存在 ≥ 2 个仓库与 ≥ 1 个普通文件 | 打开弹窗 | 仅列出目录项，按名称升序；普通文件不出现 |
| TC-B03 | P1 | 当前工作区标记 | 当前工作区为 `notes` | 打开弹窗 | `notes` 行有 `current` 标记并高亮；点击该行仅关闭弹窗，不触发重新加载、状态栏无 `Opened workspace` 提示 |
| TC-B04 | P0 | 切换工作区 | 存在 `notes` 与 `gin` 两个工作区 | 在弹窗中点 `gin` | 弹窗关闭；状态栏出现 `Opened workspace gin`；标题栏项目名与 Project 树根节点切换为 `gin`；Git 面板状态随之切换 |
| TC-B05 | P0 | 切换工作区不得残留旧标签页 | `notes` 中打开 `a.md` 并修改（不保存） | 通过弹窗切到 `gin` | 切换前先保存/提示脏文件；切换后编辑器标签页为空（不得出现 `notes/a.md` 仍可编辑）；再次切回 `notes` 时内容为已保存版本 |
| TC-B06 | P1 | 空目录态 | 卸载重装后未创建任何工作区 | 打开弹窗 | 显示 `No workspaces yet.` 与引导文案，无红色错误条 |
| TC-B07 | P1 | 弹窗内新建工作区 | 弹窗已打开 | 点击 `New Workspace…` | 弹窗关闭并打开新建工作区对话框；创建成功后自动打开新工作区 |
| TC-B08 | P1 | 弹窗关闭方式 | 弹窗已打开 | 分别点 `Cancel`、右上 `X`、遮罩空白区 | 三种方式均关闭弹窗且不改变当前工作区 |
| TC-B09 | P0 | 欢迎屏入口 | 关闭项目回到欢迎屏 | 点 `Open Workspace...` / `New Workspace...` / `Clone Repository...` | 三个入口分别打开工作区浏览器、新建工作区对话框、克隆对话框；欢迎屏在移动端不出现 `Open Folder...` 文案 |

### C. Git 本地操作（libgit2 引擎）

| 编号 | 优先级 | 场景 | 前置条件 | 操作步骤 | 预期结果 |
|---|---|---|---|---|---|
| TC-C01 | P0 | 新建文件进入变更列表 | 工作区为空仓库 | 新建 `a.md` 并写入内容 | Git 面板 `Changes` 计数为 1，文件状态为 `A`（未跟踪） |
| TC-C02 | P0 | Stage / Unstage | `a.md` 处于未跟踪 | 点击 Stage，再点 Unstage | Stage 后文件移入 `Staged` 分组；Unstage 后回到 `Changes`，状态仍为 `A` |
| TC-C03 | P0 | 提交 | `a.md` 已 Stage | 输入提交信息，点 `Commit` | 提交成功；`Changes` 归零；`Log` 中出现该提交（作者、信息、相对时间） |
| TC-C04 | P1 | 文本 Diff | 已提交过 `a.md` | 修改 `a.md` 后在变更列表点击该文件 | 右侧 Diff 显示删除行（红）与新增行（绿），行号正确 |
| TC-C05 | P1 | 分支创建与切换 | 已有 1 个提交 | 从分支下拉新建 `feature/t1` 并切换 | 分支名更新为 `feature/t1`；状态栏/分支下拉一致；`git status` 为空 |
| TC-C06 | P2 | 丢弃未跟踪文件 | 存在未跟踪文件 | 上下文菜单执行 Rollback/Discard | 文件从磁盘与变更列表同时消失，无残留条目 |

### D. Git 远程操作（HTTPS + 内置 CA bundle）

| 编号 | 优先级 | 场景 | 前置条件 | 操作步骤 | 预期结果 |
|---|---|---|---|---|---|
| TC-D01 | P0 | Clone HTTPS 仓库 | 无该工作区 | `File → Clone Repository...`，输入 `https://gitee.com/mirrors/gin.git`，点克隆 | 克隆成功并自动打开；Project 树出现 `.github/ binding/ ...`；Git 面板显示 `master` 与 `No modified tracked files`；无证书错误 |
| TC-D02 | P0 | Fetch | 已克隆 gin | 点击 Git 工具栏 Fetch | 成功提示；`.git/FETCH_HEAD` 存在且大小 > 0；无 `BIO lib` / `certificate is invalid` 报错 |
| TC-D03 | P1 | Pull（fast-forward） | 已克隆，远端有新提交 | 点击 Pull | 拉取成功并刷新状态；非 FF 时给出明确错误而非静默 merge |
| TC-D04 | P1 | 无凭据 Push 的错误可读性 | 仓库指向需鉴权的 HTTPS 远端 | 点击 Push | 返回可操作的鉴权错误（提示配置凭据），应用不崩溃、不卡死 |
| TC-D05 | P2 | 凭据管理 | 进入 `Settings → Git` | 新增 host/username/token，观察列表，再删除 | 列表显示 host、用户名、脱敏 `tokenPreview`、更新时间；删除后条目消失 |
| TC-D06 | P0 | 设置页粘贴 | 进入 `Settings → Git`，系统剪贴板已有文本 | 分别在 Host / Username / Token 三个输入框执行粘贴（系统粘贴手势或长按菜单） | 文本成功进入输入框，Token 框保持掩码显示；粘贴失败时给出可见提示而非静默无反应 |
| TC-D07 | P1 | 平台预设与 host 解析 | 同上 | 依次点击 `Gitee` / `GitHub` / `GitLab` 预设；再把 `https://gitee.com/xxx/yyy.git` 粘进 Host | 点预设即填入对应 host、用户名 hint 与「去生成令牌」链接；Host 下方实时显示「将保存为 xxx」，与 `normalize_host` 结果一致 |
| TC-D08 | P0 | 无令牌克隆私有库的错误可读性 | 未配置凭据，仓库指向私有 HTTPS 远端 | `File → Clone Repository...` 输入私有仓库地址并克隆 | 数秒内失败（不得卡在交互认证超过 10s）；错误文案指向 `设置 → Git → Git Credentials`；应用不崩溃 |
| TC-D09 | P1 | 已存令牌是否真的用于鉴权 | 已保存 gitee.com 的（无效）令牌 | 再次克隆同一私有仓库 | 错误与「无凭据」情形不同（应为鉴权被拒而非「无法提示」），证明令牌确实被发送；`.git/config` 中不含令牌明文 |

### E. 编辑器与预览

| 编号 | 优先级 | 场景 | 前置条件 | 操作步骤 | 预期结果 |
|---|---|---|---|---|---|
| TC-E01 | P0 | 编辑与保存 | 已打开工作区 | 新建文件、输入文本、`Ctrl+S`（或菜单 Save） | 内容写入磁盘；状态栏出现保存提示；Tab 脏标记 `●` 消失 |
| TC-E02 | P0 | Markdown 预览 | 存在含标题/列表/代码块/表格的 `README.md` | 切换到预览 | 标题层级、列表、代码块高亮、表格均正确渲染；移动端为单栏切换而非并排挤压 |
| TC-E03 | P1 | 长按上下文菜单 | 文件树中有文件 | 长按文件行 500 ms | 弹出上下文菜单（Open/Rename/Delete 等），位移超过阈值则取消 |
| TC-E04 | P1 | 软键盘与触控键条 | 编辑器聚焦 | 调出软键盘，点击键条 `Tab` / `Esc` / 方向键 | 键盘不遮挡光标行；`Tab` 产生缩进、`Esc` 生效；键条可折叠且折叠状态持久化 |

### F. 布局与触控

| 编号 | 优先级 | 场景 | 前置条件 | 操作步骤 | 预期结果 |
|---|---|---|---|---|---|
| TC-F01 | P0 | 安全区适配 | 横屏 | 观察顶部状态栏与底部手势条区域 | 菜单栏不被系统状态栏遮挡；底部状态栏不被手势条覆盖；无 1px 溢出滚动 |
| TC-F02 | P1 | 窄视口降级 | 应用处于分屏或竖屏（宽度 < 900 dp） | 观察侧栏与 Markdown | 侧栏变为带遮罩的覆盖式抽屉并可收起；Markdown 退化为单栏且隐藏 split 按钮 |
| TC-F03 | P1 | 分隔条拖拽 | 横屏 | 拖动 Project/编辑区之间的分隔条 | 拖拽跟手、无选中文本、松手后宽度保持 |
| TC-F04 | P1 | 触控菜单交互 | 横屏 | 点击 `Git` / `View` 菜单，再点子项 | 首次点击即展开子菜单（不出现"开了又关"）；子项可点击且菜单关闭 |

### G. 终端与 Shell

| 编号 | 优先级 | 场景 | 前置条件 | 操作步骤 | 预期结果 |
|---|---|---|---|---|---|
| TC-G01 | P1 | 移动端终端可用 | 已打开工作区 | 打开 Terminal 面板，执行 `pwd`、`ls` | 输出当前工作区路径与目录列表；提示符可用；无 PTY 相关报错 |
| TC-G02 | P2 | 无 PTY 时不崩溃 | 同上 | 连续执行 `cd ..`、`git status`、`clear` | 命令路由到工作区 Shell 或给出明确不支持提示；进程不崩溃 |

## 4. 证据要求

| 类型 | 采集方式 | 命名 |
|---|---|---|
| 截图 | `adb exec-out screencap -p` | `tc-<编号>-<序号>.png` |
| UI 节点 | `adb shell uiautomator dump` | `tc-<编号>.xml` |
| 日志 | `adb logcat -d`（过滤 `RustStdoutStderr` / `chromium` / `AndroidRuntime`） | `logcat-<编号>.txt` |
| 文件系统 | `adb shell run-as` 或应用内 Project 树 | 截图内可见 |

证据目录默认 `.tmp-shots/android-<date>/`（`.gitignore` 已忽略），
报告中以文件名引用并附关键观察文字。
