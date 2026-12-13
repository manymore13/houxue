# SPEC-github-pages — Houxue GitHub Pages 官网与在线交互试玩

> **状态**：已确认规格（待执行）  
> **仓库**：`manymore13/houxue`（Apache-2.0，当前版本 `0.4.1`）  
> **目标地址**：`https://manymore13.github.io/houxue/`（`PAGES_BASE` 环境变量预留自定义域名扩展能力）

---

## 1. 目标与交付物

为开源项目 **Houxue** 打造高质感、工程旗舰级 GitHub Pages 官网，并打通自动化构建与部署：

1. **产品官网（`/`）**：位于 `site/` 独立目录的轻量级静态 / Vite 单页，零客户端冗余依赖、首屏秒开，聚焦产品叙事、视觉说服力与下载 / Star 转化。
2. **在线交互式试玩（`/demo/`）**：复用现有前端与 `mockBackend.ts`，以独立子路径构建至 `dist-pages/demo/`，让访客无需安装即可真实体验 CodeMirror 6、Git Diff、Markdown / Mermaid / KaTeX 与终端工作台，且对 Tauri 桌面端 `dist/` 零侵入。
3. **自动化部署流水线（`.github/workflows/pages.yml`）**：合并构建官网与 `/demo/` 为统一产物 `dist-pages/`，通过官方 `actions/deploy-pages` 发布至 `https://manymore13.github.io/houxue/`。
4. **仓库元信息同步**：在 `README.md`、`README.zh-CN.md` 与 `package.json`（`homepage`）补充官网与在线试玩入口。

---

## 2. 现有上下文与技术约束

- **现有素材（`docs/assets/`）**：`houxue-logo.png`、`demo.gif`、`screenshot-light.png`、`screenshot-darcula.png`（构建时同步拷贝至 Pages 产物中，避免硬编码外部图床）。
- **现有构建隔离**：`vite.config.ts` 当前面向 Tauri 桌面端输出至 `dist/`（含 `emptyOutDir: false` 与 `manualChunks`）；官网独立置于 `site/`、Pages 产物输出至独立 `dist-pages/`，完全不污染 Tauri 桌面端安装包与 `npm run build` 流程。
- **Release 产物命名契约**：
  - Windows：`Houxue-<ver>-windows-x64-setup.exe`
  - macOS：`Houxue-<ver>-macos-universal.dmg`
  - Linux：`Houxue-<ver>-linux-x64.AppImage`、`Houxue-<ver>-linux-x64.deb`
- **规格文件隔离**：根目录已有 [SPEC.md](../SPEC.md)（项目主规格），本需求规格独立保存于 `docs/SPEC-github-pages.md`。

---

## 3. 已敲定的关键决策

| 维度 | 已定方案 | 核心权衡 |
| :--- | :--- | :--- |
| **站点形态** | 单页旗舰官网（`/`）+ 独立路由在线交互试玩（`/demo/`） | 首页极速加载 + 真实工作台体验，比纯静态截图转化率高一个量级 |
| **视觉美学** | 暗色工程旗舰风（Zed / Linear / Ghostty 质感）+ 一键切换 Classic Light | 默认深色石墨底 + Logo 同源冰青色点缀与精致 1px 边框；双主题切换呼应 Houxue 双主题基因 |
| **语言策略** | 中英双语无刷新切换（默认英文，顶部一键切简体中文，持久化偏好 + `?lang=zh` URL 直达） | 兼顾 GitHub / HN 国际首屏与国内社区一键直达分享 |
| **域名与部署** | 默认 `https://manymore13.github.io/houxue/` + GitHub Actions 自动部署（`push main` + `release` + `workflow_dispatch`） | 零域名运维成本，同时通过 `PAGES_BASE` 环境变量预留未来切换自定义域名的扩展性 |

### 核心交互与内容模块

1. **Hero 交互式双主题对比 + 一键进入 `/demo/`**
   - 可拖拽 / 点击切换的 Darcula vs Classic Light 真机截图对比滑块。
   - 主 CTA：一键进入 `/demo/` 在线交互试玩 + 智能识别 OS 的主下载按钮。
2. **智能 OS 识别下载区**
   - 自动识别访客操作系统（Windows / macOS / Linux），突出推荐对应安装包，同时提供全平台矩阵下载。
   - 客户端请求 GitHub Releases / Repo API 获取最新版本号、直链与 Star 数，配合 `sessionStorage` 缓存与构建期注入版本（`package.json`）兜底降级。
   - 透明展示 Windows Defender SmartScreen 提示说明（公网开源构建、未购置 EV 签名证书时的 *More info → Run anyway* 指引）。
3. **AI Coding Agent 协同专章**
   - 聚焦 **Claude Code / Codex / OpenCode** 终端 Agent 工作流：内置 PTY 终端 + Rust `notify` 防抖文件监听与自愈扫描 + Word-Level / Side-by-Side Diff 与 Image Before/After Slider Diff 审阅叙事。
4. **性能与竞品可视化对比**
   - 横向可视化对比条展示核心量化指标（典型内存 `~150–250 MB` vs 传统 IDE `1.5–4 GB+`，冷启动 `< 1s`）。
   - 结构化竞品对比矩阵（Houxue vs IntelliJ IDEA vs Fork / GitKraken vs VS Code）。

---

## 4. 边界条件与明确不做项（Non-Goals）

- **不做**多页文档中心（如 VitePress / Starlight 使用指南、API 文档、独立 Changelog 页面）。
- **不做**单页内嵌快捷键速查或冗长源码构建手册（保留在 GitHub README，避免稀释官网聚焦度）。
- **不做**重型 3D / WebGL 场景或第三方统计追踪脚本（无 Cookie Banner 负担，保持极速首屏与开源纯粹感）。
- **不做**服务端渲染或后端代理；GitHub API 请求全部在浏览器端直连并具备完整降级策略。
- **不改动**现有 Tauri 桌面端行为与 `dist/` 输出结构。

---

## 5. 默认假设与待控风险

- **Demo 模式沙盒提示条（默认假设）**：在以 `VITE_WEB_DEMO=true` 构建 `/demo/` 时，工作台顶部展示一条极轻量、可关闭的 Web 沙盒提示条（含「返回官网」与「下载桌面版」链接）；普通 Tauri 桌面端构建完全不渲染，零侵入。
- **GitHub API 限流降级**：未认证客户端存在 60 次/小时限额；采用 `sessionStorage` 短期缓存（约 10 分钟），请求失败、超时或超限时无缝回退到构建期注入的 `package.json` 版本号与 Releases 页面直链，绝不出现坏链或报错 UI。
- **SEO 与社交分享卡片**：内置完整 Open Graph / Twitter Card Meta 标签与高质量分享预览图，确保分享至 X / GitHub / 微信 / Discord 时展示专业预览卡片。
- **仓库侧一次性前置确认**：首次推送 `.github/workflows/pages.yml` 后，需确认 GitHub 仓库 `Settings → Pages → Source` 已设置为 **GitHub Actions**（无法由仓库代码自动开启）。

---

## 6. 客观验收标准

1. **构建隔离与零破坏**：
   - `npm run build`、`npm run test:unit`、`npm run check:versions` 全部通过。
   - 新增 `npm run build:pages` 可一键生成完整 `dist-pages/`（含 `/` 官网与 `/demo/` 在线试玩），且不破坏现有 `dist/` 与 Tauri 打包。
2. **真实浏览器全链路验证**（在模拟 `/houxue/` 子路径的本地静态预览服务下实测）：
   - 桌面端（`1440px`）与移动端（`375px`）无横向溢出、无错位遮挡、Browser Console 零报错。
   - Darcula ↔ Classic Light 全局主题切换与 Hero 双主题拖拽 / 点击对比顺滑且高对比度。
   - EN ↔ 简体中文无刷新切换及 `?lang=zh` URL 直达文案完整无遗漏。
   - OS 识别下载区及 GitHub API 正常与限流降级分支均展示正确链接与 SmartScreen 提示。
   - 点击「Try Live Demo」跳转 `/houxue/demo/` 后，CodeMirror 编辑器、Git Diff、Markdown 预览、资源加载全部正常，无任何 404 静态资源。
3. **CI 就绪**：
   - `.github/workflows/pages.yml` 权限（`pages: write`、`id-token: write`）与触发条件（`push main`、`release`、`workflow_dispatch`）配置完整。
