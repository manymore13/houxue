# SPEC: IntelliJ IDEA 风格分支创建、Merge / Rebase 与冲突闭环

> **状态**：已通过 `/grill-me` 需求访谈对齐  
> **目标范围**：桌面端（CLI 完整实现）+ 移动端（libgit2 同步建分支，Merge/Rebase 返回明确提示）+ 浏览器预览 Mock 适配

---

## 1. 目标与交付物

参考 IntelliJ IDEA 2024.3 Classic 的 Git 交互体验，为 Houxue 补齐以下核心能力：

1. **基于任意起点创建新分支**：
   - 支持基于当前 `HEAD`、任意本地分支、远程分支（如 `origin/main`）或某笔 Commit 创建新分支。
   - 弹窗提供 `Checkout branch` 开关（默认勾选）：勾选则创建并切换；取消勾选则仅创建分支指针，不切换工作区。
2. **代码合并与变基（Merge / Rebase）及冲突闭环**：
   - 快捷入口直接执行标准 Merge / Rebase；菜单栏弹窗提供高级选项。
   - 实时感知仓库 `MERGING` / `REBASING` 状态，提供顶部状态横幅（`Continue / Abort / Skip`）及冲突文件快捷处理（`Accept Ours` / `Accept Theirs` / 跳编辑器手动编辑后 Stage 标记已解决）。

---

## 2. 现有上下文与影响范围

### 2.1 后端（Rust / Tauri）
- `src-tauri/src/git.rs`（桌面端 CLI 引擎）：
  - 扩展 `GitStatusPayload`：新增仓库进行中状态字段（如 `operationState`: `"none" | "merging" | "rebasing"`）以及冲突状态识别（检测 `.git/MERGE_HEAD`、`.git/rebase-merge`、`.git/rebase-apply`）。
  - 扩展 `git_create_branch(root, name, start_point?, checkout?)`：支持从指定分支/提交创建并可选切换。
  - 新增命令：
    - `git_merge(root, source, no_ff?, squash?, no_commit?, ff_only?)`
    - `git_rebase(root, onto, autostash?)`
    - `git_merge_abort(root)` / `git_merge_continue(root)`（或统一合并/变基控制接口）
    - `git_rebase_action(root, action: "continue" | "abort" | "skip")`
    - `git_resolve_conflict(root, path, strategy: "ours" | "theirs")`
  - 非交互保护：执行 `rebase --continue` / `merge --continue` 时显式注入 `GIT_EDITOR=true` 与 `GIT_SEQUENCE_EDITOR=true`，防止 Windows 子进程拉起编辑器挂起。
- `src-tauri/src/git_libgit2.rs`（移动端 libgit2 引擎）：
  - 同步扩展 `git_create_branch` 支持 `start_point` 与 `checkout`。
  - 新增 Merge / Rebase / 冲突操作命令占位实现，保持与桌面端函数签名一致，返回明确提示「移动端暂不支持 Merge/Rebase 操作」，确保 Android/iOS 编译通过。
- `src-tauri/src/lib.rs`：注册全部新增 `git_engine::*` 命令。

### 2.2 前端适配层与状态管理
- `src/services/backend.ts`、`src/services/tauriBackend.ts`、`src/services/mockBackend.ts`：同步声明与实现新增接口，保证浏览器预览与桌面端一致可用。
- `src/types/models.ts`：补充 `GitOperationState`、Merge/Rebase 选项及返回值类型。
- `src/stores/gitStore.ts`、`src/stores/uiStore.ts`：
  - 新增 `operationState`、分支创建/合并/变基/冲突解决 action。
  - 操作完成后同步刷新 `refreshStatus`、`refreshBranches`、`loadLog`，并通知编辑器重载未脏标签页。
  - 严格遵守 Zustand v5 原子 selector 规范（禁止 selector 返回新对象字面量）。

### 2.3 前端 UI 入口与弹窗
- `src/components/git/LogBranchTree.tsx`：
  - 本地/远程分支右键菜单新增：
    - `New Branch from '<branch>'...`
    - `Merge '<branch>' into '<current>'`（当前分支自身不显示）
    - `Rebase '<current>' onto '<branch>'`（当前分支自身不显示）
- `src/components/git/LogView.tsx`：
  - Commit 行右键菜单新增：`New Branch...`（以该 Commit 哈希为起点，弹窗展示 `shortHash + message`）。
- `src/components/chrome/BranchDropdown.tsx`：
  - 升级为 IntelliJ IDEA 风格 Git Branches 弹窗：顶部 `+ New Branch...`，点击分支展开二级子菜单（`Checkout`、`New Branch from '<branch>'...`、`Merge '<branch>' into '<current>'`、`Rebase '<current>' onto '<branch>'`）。
- `src/components/chrome/TitleMenuBar.tsx`：
  - 顶部 `Git` 菜单新增：`New Branch...`、`Merge...`、`Rebase...`；处于冲突中时展示 `Continue Merge/Rebase`、`Abort Merge/Rebase`。
- 新增弹窗（`src/components/modals/`）：
  - `GitNewBranchModal.tsx`：分支名输入、起点展示、默认勾选 `Checkout branch`、分支名基础校验。
  - `GitMergeModal.tsx`：源分支选择 + 复选选项（`--no-ff`、`--squash`、`--no-commit`、`--ff-only`，处理互斥校验）。
  - `GitRebaseModal.tsx`：基底分支（`onto`）选择 + 可选 `--autostash`（默认不勾选）。
- 冲突闭环 UI（`src/components/git/LocalChangesView.tsx` / `GitPanel.tsx`）：
  - 当 `operationState !== "none"` 时，顶部展示醒目状态横幅（如 `Merging` / `Rebasing`），提供 `Continue`、`Abort`（Rebase 额外提供 `Skip`）按钮。
  - 冲突文件分组/标识，支持单文件右键或行内快捷操作：`Accept Ours`、`Accept Theirs`、`Open in Editor`（手动解冲突后点击 Stage 标记已解决）。

---

## 3. 已敲定的关键决策

| 决策项 | 选定方案 | 取舍依据 |
| --- | --- | --- |
| 冲突处理深度 | **冲突闭环**（状态检测 + Continue/Abort/Skip 横幅 + Accept Ours/Theirs 或编辑器手动解冲突后 Stage） | 兼顾完整闭环与轻量工作台定位，避免重型 3-way Merge 编辑器复杂度 |
| UI 入口范围 | **全套 IDEA 核心入口**（Log 分支树右键 + Commit 右键 + BranchDropdown 二级菜单 + 顶部 Git 菜单栏） | 覆盖 IDEA 用户全部核心肌肉记忆入口，且底层复用同一套 Store 与 Modal |
| 操作粒度 | **右键/Dropdown 快捷直连 + 菜单栏弹窗高级选项** | 高频操作零多余弹窗；进阶参数（`--no-ff`、`--squash`、`--no-commit`、`--ff-only`、`--autostash`）收口到菜单弹窗 |
| 脏工作区策略 | **透明报错 + Rebase 弹窗可选 `--autostash`（默认不勾选）** | 避免静默自动 stash 引发二次 pop 冲突，保持行为透明可预期 |
| 移动端兼容 | **桌面端完整 + 移动端同步建分支**（Merge/Rebase 移动端返回不支持提示并保持编译通过） | 降低 libgit2 冲突落盘差异风险，保证多端构建不断裂 |
| 配套范围 | **聚焦核心，不扩范围** | 本次不夹带分支 Delete/Rename 或分离 HEAD 检出，确保核心链路扎实 |

---

## 4. 边界条件与明确不做项（Non-Goals）

- **不做** 交互式 Rebase（`git rebase -i` 图形化 pick/squash/reword/drop）。
- **不做** 内置三栏（3-way）可视化合并对比器。
- **不做** IDEA 式全自动 Smart Checkout / Smart Merge（静默 stash/unstash）。
- **不做** 分支 `Rename` / `Delete` 以及 Commit 右键 `Checkout Revision`（分离 HEAD 检出）。
- **不做** 移动端 `git_libgit2.rs` 的 Merge / Rebase 完整实现。

---

## 5. 默认假设与待控风险

### 默认假设
1. `GitNewBranchModal` 默认勾选 `Checkout branch`；目标分支名已存在时报错阻止，不提供静默覆盖。
2. 冲突中或处于分离 HEAD 状态时，禁用不适用的 Merge / Rebase 触发入口并给出清晰提示。
3. Merge 解决全部冲突后，既支持点击横幅 `Continue` 使用默认合并信息完成提交，也支持在 `Local Changes` 中编辑提交信息后提交。

### 待控风险与缓解
1. **子进程编辑器挂起风险**：Windows 下 `git rebase --continue` / `git merge --continue` 若未配置 `GIT_EDITOR` 会卡死。缓解：在 `git.rs` 显式注入 `GIT_EDITOR=true` 与 `GIT_SEQUENCE_EDITOR=true`。
2. **工作区与编辑器内容不同步风险**：Merge / Rebase / Checkout 会直接改写磁盘文件。缓解：操作完成后统一刷新 Git 状态/分支/日志，并触发编辑器重载未脏标签页。

---

## 6. 客观验收标准

1. **创建新分支**：在 Log 分支树右键任意本地/远程分支、在 Commit 列表右键任意提交、在 `BranchDropdown` 与顶部 `Git` 菜单均可创建新分支；勾选与取消 `Checkout branch` 均表现正确，新分支指向所选起点。
2. **Merge 与 Rebase**：在 Log 分支树右键与 `BranchDropdown` 可直接执行标准 `Merge '<branch>' into '<current>'` 与 `Rebase '<current>' onto '<branch>'`；在顶部 `Git` 菜单弹窗可使用 `--no-ff`、`--squash`、`--no-commit`、`--ff-only` 与 Rebase `--autostash`。
3. **冲突闭环**：构造真实冲突触发 Merge / Rebase 后，UI 正确识别 `MERGING` / `REBASING` 状态并显示横幅；可通过 `Accept Ours`、`Accept Theirs` 或编辑器手动编辑 + Stage 解决冲突并 `Continue` 完成，也可随时 `Abort` 完整恢复。
4. **自动化测试**：在 `src-tauri/tests/e2e_real_repo.rs` 补充真实临时仓库 E2E 测试，覆盖：基于分支/Commit 建分支（含不切换）、标准与带参 Merge、Rebase、冲突检测 + Accept Ours/Theirs + Continue/Abort。
5. **构建与回归**：`npm run build` 零错误，`cargo test --manifest-path src-tauri/Cargo.toml` 全部通过。
