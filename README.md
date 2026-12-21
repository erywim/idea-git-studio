<div align="center">

<img src="media/demo/logo.png" alt="IDEA Git Logo" width="92" height="92" />

# IDEA Git Studio

**把 JetBrains 全系列 IDE 经典的 Git 工作流带入 VS Code**

*源自 IntelliJ IDEA、WebStorm、PyCharm、GoLand、CLion、PhpStorm、Rider、DataGrip、Android Studio 的通用 JetBrains 风格 Git 体验*

[![VS Code Marketplace Version](https://img.shields.io/visual-studio-marketplace/v/erywim.idea-git-for-vscode?style=flat-square&logo=visual-studio-code&label=VS%20Code%20Marketplace&color=3574F0)](https://marketplace.visualstudio.com/items?itemName=erywim.idea-git-for-vscode)
[![VS Code Marketplace Installs](https://img.shields.io/visual-studio-marketplace/i/erywim.idea-git-for-vscode?style=flat-square&color=57965C)](https://marketplace.visualstudio.com/items?itemName=erywim.idea-git-for-vscode)
[![VS Code Marketplace Rating](https://img.shields.io/visual-studio-marketplace/r/erywim.idea-git-for-vscode?style=flat-square&color=E0861F)](https://marketplace.visualstudio.com/items?itemName=erywim.idea-git-for-vscode)
[![GitHub Stars](https://img.shields.io/github/stars/erywim/ideaGitForVSCode?style=flat-square&logo=github)](https://github.com/erywim/ideaGitForVSCode)
[![License](https://img.shields.io/github/license/erywim/ideaGitForVSCode?style=flat-square)](./LICENSE)
[![VS Code Engine](https://img.shields.io/badge/VS%20Code-%3E%3D1.85.0-007ACC?style=flat-square&logo=visual-studio-code)](https://code.visualstudio.com/)

**简体中文** | [English](./README.en.md)

[快速上手](#quick-start) · [核心功能与动图演示](#features) · [快捷键](#shortcuts) · [配置项](#settings) · [常见问题](#faq)

</div>

---

<p align="center">
  <img src="media/demo/git-log.gif" alt="IDEA Git 底部 Git 工具窗口演示：多泳道彩色提交图、分支面板、即时过滤与内嵌 Diff 预览" width="100%" />
</p>

## ✨ 为什么选择 IDEA Git？

如果你习惯了 **IntelliJ IDEA、WebStorm、PyCharm、GoLand、CLion、PhpStorm、Rider 或 Android Studio** 里行云流水的 Git 操作体验，切换到 VS Code 时往往会想念这些核心能力：

- **熟悉的 JetBrains 布局与肌肉记忆**：底部 Git 日志面板（`Cmd+9` / `Alt+9`）、左侧提交窗口（`Cmd+0` / `Alt+0`）、状态栏分支弹窗（`Ctrl+Shift+\``），上手零门槛。
- **丝滑的差异与冲突解决体验**：标志性中央**贝塞尔曲线连接器 Diff**、词级行内高亮，以及真正好用的**三栏合并编辑器（Yours | Result | Theirs）**。
- **贴心的防踩坑保护**：拉取 / 变基自动 `--autostash`，切分支遇冲突或未跟踪文件覆盖时智能提示备份 / 暂存并自动重试，不丢代码。
- **无需切换语言或工具链**：虽然沿用大家最熟悉的 **IDEA Git** 名称，但完全面向 **JetBrains 全家桶风格**打造，前端、后端、Python、Go、Rust、C++、Java 项目开箱即用。
- **原生融入你的 VS Code 主题**：深色、浅色、高对比度主题以及编辑器字体、字号与语法配色实时自动同步，且与 VS Code 内置 Git 完美共存。

---

<a id="quick-start"></a>

## 🚀 30 秒快速上手

### 1. 安装插件

- **扩展市场安装（推荐）**：在 VS Code 扩展面板搜索 **`IDEA Git Studio`**（或 `erywim.idea-git-for-vscode`）点击安装。
- **命令行安装**：
  ```bash
  code --install-extension erywim.idea-git-for-vscode
  ```
- **离线安装**：从 [GitHub Releases](https://github.com/erywim/ideaGitForVSCode/releases) 下载 `.vsix` 安装包，在扩展面板右上角 `...` 中选择「从 VSIX 安装...」。

### 2. 三步开始使用

| 步骤 | 操作方式 | 立即获得 |
| :--- | :--- | :--- |
| **① 打开 Git 工具窗口** | 按 `Cmd+9`（macOS）或 `Alt+9`（Win/Linux） | 查看彩色拓扑提交图、分支目录树、文件改动与提交详情 |
| **② 打开提交工具窗口** | 按 `Cmd+0`（macOS）或 `Alt+0`（Win/Linux），或点击左侧活动栏 **提交 (IDEA Git)** 图标 | 按更改列表 / 暂存区勾选文件、单击实时对比 Diff、`Cmd+Enter` 一键提交 |
| **③ 快速管理分支** | 按 `Ctrl+Shift+\`` 或点击左下角状态栏当前分支 | 秒速搜索、签出、新建、比较、更新分支或切换多仓库 |

> **小提示**：默认情况下，点击左侧活动栏的 **提交 (IDEA Git)** 图标时会自动联动展开底部 Git 工具窗口，模拟 JetBrains IDE 的联动习惯（可在设置中通过 `ideaGit.autoOpenGitPanel` 关闭）。

---

<a id="features"></a>

## 🎯 核心功能与动图演示

### 1. 底部 Git 工具窗口：分支树、提交图与多维检索

在统一操作台中完成几乎所有日常分支与历史管理，支持万级提交虚拟滚动流畅浏览。

- **左侧分支面板 + 竖向工具栏**：支持分支搜索、HEAD、收藏、最近、本地/远程按 `/` 自动分组与标签列表；支持**不切换 HEAD 直接更新所选分支（Update Selected Branch）**、签出（含未跟踪文件自动备份 & 冲突自动 Stash 重试）、从此新建分支、签出并变基、比较、合并、重命名与安全/强制删除。
- **多泳道彩色提交图**：拓扑多泳道 SVG 提交图、紧凑合并本地/远程引用徽章、全高隐形列宽拖拽调节、支持多选提交合并查看改动。
- **多维过滤与即时搜索**：文本/哈希搜索内置 `.*` 正则与 `Cc` 大小写开关，叠加**分支 / 用户 / 日期 / 路径**四重过滤及图排序选项（拓扑排序 / 日期顺序 / 仅第一父级 / 高亮我的提交）。
- **提交右键全套操作**：批量 Cherry-Pick、签出修订、与本地比较、两提交对比、Soft/Mixed/Hard/Keep 重置、Revert、Undo Commit（自动回填提交消息）、Amend 编辑消息、**可视化交互式变基（Interactive Rebase）**、创建补丁与在远程仓库打开。
- **多标签工作区 + 内嵌预览**：支持新建独立筛选的日志页签、实时记录每一条命令与输出的「控制台」页签、文件历史页签、分支比较页签，以及一键开启第四栏**内嵌 Diff 预览**。

---

### 2. JetBrains 风格差异查看器（IDEA Diff Viewer）

<p align="center">
  <img src="media/demo/diff-viewer.gif" alt="IDEA 风格差异查看器演示：中央贝塞尔曲线连接器、词级行内高亮、折叠未更改区域与并排统一布局切换" width="100%" />
</p>

- **双布局自由切换**：支持**并排（Side-by-Side）**与**统一（Unified）**视图一键切换；新增文件自动采用单栏铺满视图，阅读更高效。
- **标志性贝塞尔曲线连接器**：中央 SVG 贝塞尔彩带自然连接左右对应的增删改代码块，上下文关系一目了然。
- **词级行内高亮 + 主题语法同步**：精确标出单行内变更的词元与标识符，并实时读取当前 VS Code 主题的 Token 配色与编辑器字体。
- **聚焦核心改动**：支持一键**折叠未更改片段**（保留上下文行）、四档空白忽略模式（不忽略 / 修剪首尾 / 忽略所有 / 忽略空白和空行）、拖拽调节左右比例与行号吸顶横向同步滚动。
- **高频快捷操作**：支持 `F7` / `Shift+F7` 逐块跳转、多文件快速切换、工作区单块撤销/暂存，并保留一键跳转到 **VS Code 原生 Diff** 或源文件入口。

---

### 3. 三栏合并编辑器（Three-Pane Merge Editor）

<p align="center">
  <img src="media/demo/three-pane-merge.gif" alt="三栏合并编辑器演示：一键应用无冲突更改、双向与追加采纳冲突、全部解决后的完成横幅" width="100%" />
</p>

遇到 Merge、Rebase 或 Cherry-Pick 冲突时，无需面对杂乱的 `<<<<<<<` 冲突标记，直接享受 JetBrains 标志性的可视化三栏合并体验：

- **清晰三栏结构**：**本地（Yours）｜ 合并结果（Result，支持直接手动编辑）｜ 传入（Theirs）** 并排展示，三栏宽度可自由拖拽调节。
- **一键处理无冲突更改**：先一键应用所有无冲突改动，立刻把注意力集中在真正需要人工决策的冲突块上。
- **动态方向箭头，轻松保留双方修改**：点击 `»` / `«` 采纳单侧，或通过动态方向箭头 `↗` / `↘` / `↖` / `↙` 将另一侧修改**插入上方或追加下方**；误删结果栏内容时箭头自动恢复，不怕点错。
- **丝滑连续解决工作流**：顶部和行内支持一键跳往下一处冲突；当前文件所有冲突清零后，底部弹出**完成横幅**，一键保存并 `git add` 标记已解决，自动跳转下一个冲突文件或继续变基/合并。

---

### 4. 提交工具窗口：更改列表、暂存区、储藏与搁置

<p align="center">
  <img src="media/demo/commit-panel.gif" alt="提交工具窗口演示：Changelists 与暂存区切换、实时 Diff 联动、提交消息编写以及 Stash 储藏与 Shelf 搁置页签" width="100%" />
</p>

- **双提交工作流自由切换**：支持 JetBrains 经典的 **更改列表（Changelists）模式**（多更改列表分组、勾选文件即提交）与标准 **Git 暂存区（Staging）模式**，随心切换。
- **高效提交编写器**：支持 **修订（Amend）**、**Sign-off**、历史提交消息快速回填、`Cmd+Enter` / `Ctrl+Enter` 快捷提交，以及「提交并推送」一站式弹窗预览。
- **实时联动 Diff**：单击文件树中的任意改动文件，编辑器区域即时打开 IDEA 风格差异对比。
- **内置储藏（Git Stash）与搁置（Shelf）**：无需命令行，直接在侧边栏浏览 Stash / Patch-Based Shelf 内部的改动文件与差异，支持一键应用、弹出、从储藏新建分支、取消搁置以及 `.patch` 补丁导入导出。

---

### 5. 编辑器集成、Git Blame 与状态栏弹窗

- **Git Blame 注解（热力图着色）**：点击编辑器右上角按钮或右键启用，行首按提交时间呈现 8 阶冷暖热力色块；鼠标悬停卡片可一键**在 Git 日志中定位该提交**、**查看提交差异**或**复制哈希**。
- **文件历史与选中行历史**：在资源管理器或代码编辑器右键一键查看单文件完整演进历史（`--follow` 追踪重命名），或在选中一段代码后查看**所选代码行的变更历史**（`git log -L`）。
- **状态栏分支弹窗 & 多仓库切换**：左下角状态栏常驻显示当前仓库名、分支名、领先/落后计数（`↙` / `↗`）以及正在进行的 Rebase/Merge 状态；点击或按 `Ctrl+Shift+\`` 即可快速操作分支或切换多仓库。
- **更新项目弹窗（Update Project）**：支持选择**拉取并合并（Merge）**或**变基拉取（Rebase）**，自动记住你上次选用的策略并内置 `--autostash` 保护本地未提交更改。

---

<a id="shortcuts"></a>

## ⌨️ 快捷键速查

所有快捷键参考 JetBrains IDE 习惯设计，并可在 VS Code「键盘快捷方式」（`Cmd+K Cmd+S` / `Ctrl+K Ctrl+S`）中自由修改：

| 功能 | macOS | Windows / Linux | 对应命令 ID |
| :--- | :---: | :---: | :--- |
| 打开底部 Git 工具窗口 | `Cmd + 9` | `Alt + 9` | `ideaGit.openGitLog` |
| 打开 / 切换提交工具窗口 | `Cmd + 0` | `Alt + 0` | `ideaGit.openCommitPanel` |
| 打开状态栏分支弹窗 | `Ctrl + Shift + \`` | `Ctrl + Shift + \`` | `ideaGit.branchesPopup` |
| 拉取 / 更新项目（Pull / Update） | `Cmd + Alt + T` | `Ctrl + Alt + T` | `ideaGit.pull` |
| 打开推送预览窗口（Push） | `Cmd + Shift + K` | `Ctrl + Shift + K` | `ideaGit.push` |
| 新建分支 | `Cmd + Alt + N` | `Ctrl + Alt + N` | `ideaGit.newBranch` |
| Diff / 冲突块逐块导航 | `F7` / `Shift + F7` | `F7` / `Shift + F7` | *视图内快捷操作* |
| 提交当前勾选更改 | `Cmd + Enter` | `Ctrl + Enter` | *提交面板内快捷操作* |

---

## 🧭 全部命令与菜单入口

<details>
<summary>点击展开查看全部命令面板命令与右键菜单入口（共 20 项）</summary>

### 命令面板（`Cmd+Shift+P` / `Ctrl+Shift+P`，输入 `IDEA Git`）

| 分类 | 命令标题 | 命令 ID |
| :--- | :--- | :--- |
| **工具窗口** | 打开 Git 日志 | `ideaGit.openGitLog` |
| | 打开提交面板 | `ideaGit.openCommitPanel` |
| | 刷新 Git 状态与日志 | `ideaGit.refresh` |
| **分支与远程** | 分支弹窗... | `ideaGit.branchesPopup` |
| | 新建分支... | `ideaGit.newBranch` |
| | 提取所有远程 | `ideaGit.fetchAll` |
| | 拉取 / 更新项目 | `ideaGit.pull` |
| | 推送... | `ideaGit.push` |
| | 管理远程仓库... | `ideaGit.manageRemotes` |
| | 在远程仓库中打开 | `ideaGit.openOnRemote` |
| **差异与合并** | 与 HEAD 比较差异 (IDEA Diff) | `ideaGit.showWorkingDiff` |
| | 与分支进行比较... | `ideaGit.compareWithBranch` |
| | 在三栏合并编辑器中解决冲突 | `ideaGit.openMergeEditor` |
| | 应用补丁... | `ideaGit.applyPatch` |
| **历史与追溯** | 显示文件历史 | `ideaGit.showFileHistory` |
| | 显示所选内容的历史 | `ideaGit.showSelectionHistory` |
| | 使用 Git Blame 注解 | `ideaGit.toggleBlame` |
| | 在 Git 日志中查看提交 | `ideaGit.showCommitInLog` |
| | 查看提交文件差异 | `ideaGit.openDiffForCommitFile` |
| | 复制提交哈希 | `ideaGit.copyCommitHash` |

### 快捷菜单入口

- **编辑器右上角工具栏**：一键切换 Git Blame 注解、与 HEAD 比较差异（IDEA Diff）、显示文件历史。
- **编辑器右键菜单 → `IDEA Git`**：Git Blame 注解、文件历史、所选内容历史（选中代码时显示）、与 HEAD 比较、与分支比较、在三栏合并编辑器中解决冲突、在远程仓库中打开。
- **资源管理器右键菜单 → `IDEA Git`**：文件历史、与 HEAD 比较、与分支比较、在远程仓库中打开。

</details>

---

<a id="settings"></a>

## ⚙️ 配置项

在 VS Code 设置中搜索 `ideaGit` 即可按需自定义：

| 配置项 | 类型 / 可选值 | 默认值 | 说明 |
| :--- | :--- | :---: | :--- |
| `ideaGit.language` | `"zh-CN"` \| `"en"` \| `"auto"` | `"zh-CN"` | 插件界面语言设置 |
| `ideaGit.maxLogCount` | `number` (`100` ~ `10000`) | `500` | 单次加载的最大提交条数（滚动底部可继续加载更多） |
| `ideaGit.diffLayout` | `"side-by-side"` \| `"unified"` | `"side-by-side"` | 默认差异查看布局（并排或统一视图） |
| `ideaGit.refBadgePosition` | `"right"` \| `"left"` | `"right"` | 提交日志中分支与标签徽章的对齐位置 |
| `ideaGit.compactRefs` | `boolean` | `true` | 合并指向同一提交的本地与远程分支标签显示 |
| `ideaGit.groupBranchesByDirectory` | `boolean` | `true` | 在分支面板中按 `/` 目录层级分组显示 |
| `ideaGit.groupFilesByDirectory` | `boolean` | `true` | 在文件更改列表中按目录树分组显示 |
| `ideaGit.showDiffPreview` | `boolean` | `false` | 默认在 Git 日志面板右侧开启内嵌差异预览窗格 |
| `ideaGit.autoOpenGitPanel` | `boolean` | `true` | 点击左侧活动栏 IDEA Git 图标时自动弹出底部 Git 操作台 |

---

## 📋 环境要求

- **VS Code**：`1.85.0` 或更高版本
- **Git CLI**：本地已安装 `git` 并已加入系统 `PATH`（推荐 Git `2.23+`）

---

<a id="faq"></a>

## ❓ 常见问题

<details>
<summary><strong>1. 我平时用的是 WebStorm / PyCharm / GoLand / CLion，这款插件适合我吗？</strong></summary>

非常适合。所有 JetBrains 系列 IDE（IntelliJ IDEA、WebStorm、PyCharm、GoLand、CLion、PhpStorm、Rider、DataGrip、RustRover、Android Studio）共享同一套经典 Git 交互设计。插件命名采用大家最熟悉的 `IDEA Git`，但在交互逻辑、文件图标与多语言语法高亮上完全通用，不绑定任何语言或特定 IDE 版本。

</details>

<details>
<summary><strong>2. 会和 VS Code 自带的 Git 或 GitLens 产生冲突吗？</strong></summary>

不会。IDEA Git 通过独立的活动栏「提交」视图和底部「Git」面板工作，底层直接调用标准 Git CLI 并与 `.git` 状态实时同步。你可以同时保留 VS Code 原生 Git 或 GitLens，也可以按习惯只使用 IDEA Git；Diff 查看器和三栏合并编辑器均提供一键跳转到 VS Code 原生视图的按钮。

</details>

<details>
<summary><strong>3. 快捷键（如 Cmd+9 / Alt+9）和现有习惯冲突怎么办？</strong></summary>

打开 VS Code「键盘快捷方式」（`Cmd+K Cmd+S` / `Ctrl+K Ctrl+S`），搜索 `IDEA Git` 即可为任意命令重新绑定或移除快捷键。

</details>

<details>
<summary><strong>4. 支持浅色主题或第三方配色主题吗？</strong></summary>

完全支持。插件会自动监听 VS Code 的颜色主题切换（深色 / 浅色 / 高对比度）以及编辑器的字体、字号、缩进、连字和 `tokenColorCustomizations`，Diff 查看器与三栏合并编辑器的语法高亮也会同步生效。

</details>

<details>
<summary><strong>5. 拉取代码或切换分支时，本地未提交的更改会丢失吗？</strong></summary>

不会。执行 Pull / Rebase 时默认启用 `--autostash` 自动暂存并在完成后恢复；切换分支若遇到本地修改冲突或未跟踪文件覆盖风险，会主动弹窗询问是否自动 Stash 或备份到 `.git/idea-git-backups` 后安全重试。

</details>

---

## 🛠️ 本地开发与构建

欢迎提交 Issue 或 Pull Request 一起完善体验！

```bash
# 1. 克隆仓库并安装依赖
git clone https://github.com/erywim/ideaGitForVSCode.git
cd ideaGitForVSCode
npm install

# 2. 类型检查与测试
npm run typecheck
npm test

# 3. 编译构建 / 监听开发
npm run build
# 或 npm run watch（在 VS Code 中按 F5 启动扩展调试宿主）

# 4. 打包 .vsix 安装包
npm run package
```

---

## 📄 开源协议与支持

- 开源协议：[MIT License](./LICENSE)
- 问题反馈与功能建议：[GitHub Issues](https://github.com/erywim/ideaGitForVSCode/issues)
- 版本更新记录：[CHANGELOG.md](./CHANGELOG.md)

如果 **IDEA Git** 让你的 VS Code 开发体验更顺手，欢迎在 [GitHub](https://github.com/erywim/ideaGitForVSCode) 点一颗 ⭐ Star，或在 [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=erywim.idea-git-for-vscode&ssr=false#review-details) 留下五星好评！
