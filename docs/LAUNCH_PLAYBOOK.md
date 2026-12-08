# Houxue (厚雪) — 10,000+ Star Open-Source Launch Playbook

这份行动手册聚焦「高转化首波冷启动 + 持续复利增长」，帮助 **Houxue（厚雪）** 冲击 GitHub 10,000+ Star，同时建立 **厚雪** 品牌与官方应用商店（Microsoft Store）渠道认知。

---

## 1. GitHub 仓库发布前必做配置（10 分钟）

1. **Repository Description**：
   > `Houxue (厚雪) — A lightweight, native desktop workbench for Markdown, Code, Git & Terminal — inspired by IntelliJ Classic UI.`
2. **GitHub Topics（务必全部填满，SEO 权重极高）**：
   `tauri` `rust` `markdown-editor` `git-client` `desktop-app` `codemirror` `intellij-classic` `workbench` `developer-tools` `react` `large-file-viewer` `houxue`
3. **Social Preview Image**：
   在仓库 `Settings → Social preview` 上传 `docs/assets/houxue-banner.svg` 导出的 1280×640 PNG，确保分享到 X / Reddit / 微信 / 掘金时卡片质感拉满。
4. **开启 GitHub Discussions**：用于承接功能投票（Roadmap）、主题分享和社区问答，保持 Issues 干净。
5. **发布 `v0.1.0` 正式 Release**：
   ```bash
   git tag -a v0.1.0 -m "Houxue v0.1.0"
   git push origin main --tags
   ```
   推送 Tag 后 `.github/workflows/release.yml` 会自动构建 Windows / macOS / Linux 安装包并挂载到 Releases。

---

## 2. 首波爆发传播节奏（7 天打穿海内外技术圈）

### Day 1–2：海外核心极客社区（冲 GitHub Trending）
- **Hacker News (`Show HN`)**：
  - 标题：`Show HN: Houxue – A lightweight Tauri/Rust desktop workbench for Markdown, Code, Git & Terminal`
  - 重点：客观分享内存对比（~150MB vs 2GB IDE）、Classic UI 情怀、Rust 大文件流式查看与本地优先理念（不要过度营销腔）。
- **Reddit**：
  - `r/rust`（强调 Tauri 2 + Rust `notify` + `portable-pty` + 流式大文件索引）
  - `r/programming` / `r/Markdown` / `r/SideProject`
- **X (Twitter)**：发布一段 **20 秒无声高清录屏 GIF/MP4**（展示：秒开软件 → 分屏写 Markdown + Mermaid → 底部查看图片卷帘 Diff + Git Log → 秒开 200MB 日志）。

### Day 3–5：中文技术圈与「厚雪」品牌破圈
- **阮一峰《科技爱好者周刊》**：到 `ruanyf/weekly` 提交自荐 Issue（附上实机对比截图 + 一句话定位 + 亮点），入选单次可带来 1,000–3,000+ Star。
- **V2EX (`/go/share` 或 `/go/create`)**：发帖《受够了重型 IDE 吃内存，我用 Tauri+Rust 做了个 IntelliJ Classic 风格的轻量工作台「厚雪」》。
- **掘金 / 知乎 / 少数派 / 小红书**：
  - 重点突出「厚雪」品牌故事 + Classic Light / Darcula 双主题高颜值截图 + 图片卷帘 Diff + 大文件查看器。

---

## 3. 持续涨星飞轮（从 1k → 10k+）

1. **包管理器一键安装（极大降低试用门槛）**：
   - Windows：**Microsoft Store（官方商店独家发布）** + `winget install Houxue.Houxue` + `scoop install houxue`
   - macOS：`brew install --cask houxue`
2. **每 2–3 周一个高感知小版本（Keep Release Cadence）**：
   - 例如 `v0.2.0`：多仓库标签页 / Git Stash & Rebase UI / 主题市场
   - 每次发版同步更新 `CHANGELOG.md` 并在 X / V2EX / Discussions 发 15 秒特性动图。
3. **Good First Issue 机制**：在 Issues 中维护 5–8 个清晰标注 `good first issue` 的小任务，把早期用户转化为贡献者与布道者。
