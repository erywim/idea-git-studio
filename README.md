<div align="center">

<img src="media/demo/logo.png" alt="IDEA Git Studio Logo" width="92" height="92" />

# IDEA Git Studio

**把 JetBrains 全系列 IDE 经典的 Git 工作流带入 VS Code**

*源自 IntelliJ IDEA、WebStorm、PyCharm、GoLand、CLion、PhpStorm、Rider、DataGrip、Android Studio 的通用 JetBrains 风格 Git 体验*

[![VS Code Marketplace Version](https://img.shields.io/visual-studio-marketplace/v/erywim.idea-git-for-vscode?style=flat-square&logo=visual-studio-code&label=VS%20Code%20Marketplace&color=3574F0)](https://marketplace.visualstudio.com/items?itemName=erywim.idea-git-for-vscode)
[![VS Code Marketplace Installs](https://img.shields.io/visual-studio-marketplace/i/erywim.idea-git-for-vscode?style=flat-square&color=57965C)](https://marketplace.visualstudio.com/items?itemName=erywim.idea-git-for-vscode)
[![VS Code Marketplace Rating](https://img.shields.io/visual-studio-marketplace/r/erywim.idea-git-for-vscode?style=flat-square&color=E0861F)](https://marketplace.visualstudio.com/items?itemName=erywim.idea-git-for-vscode)
[![GitHub Stars](https://img.shields.io/github/stars/erywim/idea-git-studio?style=flat-square&logo=github)](https://github.com/erywim/idea-git-studio)
[![License](https://img.shields.io/github/license/erywim/idea-git-studio?style=flat-square)](./LICENSE)
[![VS Code Engine](https://img.shields.io/badge/VS%20Code-%3E%3D1.85.0-007ACC?style=flat-square&logo=visual-studio-code)](https://code.visualstudio.com/)

**简体中文** | [English](./README.en.md)

[快速上手](#quick-start) · [核心功能与动图演示](#features) · [快捷键](#shortcuts) · [配置项](#settings) · [常见问题](#faq)

</div>

---

<p align="center">
  <img src="media/demo/git-log.gif" alt="IDEA Git Studio 底部 Git 工具窗口演示：点击分支自动过滤、展开本地与远程所在分支、工作树管理页、实时流式控制台与内嵌 Diff 预览" width="100%" />
</p>

## ✨ 为什么选择 IDEA Git Studio？

如果你习惯了 **IntelliJ IDEA、WebStorm、PyCharm、GoLand、CLion、PhpStorm、Rider 或 Android Studio** 里行云流水的 Git 操作体验，切换到 VS Code 时往往会想念这些核心能力：

- **熟悉的 JetBrains 新 UI 与肌肉记忆**：底部 Git 日志面板（`Cmd+9` / `Alt+9`）、胶囊页签提交侧边栏（`Cmd+0` / `Alt+0`）、独立推送窗口（`Cmd+Shift+K` / `Ctrl+Shift+K`）、状态栏分支弹窗（`Ctrl+Shift+\``），上手零门槛。
- **代码永不丢失的安全保护（`GitPreservingProcess` 模型）**：拉取、变基、继续/中止变基、智能切换分支、Reset `--hard` 全程自动保护本地未提交更改（最多进入可见储藏），中止变基保证零冲突恢复现场。
- **丝滑的差异对比与冲突解决**：标志性中央**贝塞尔曲线连接器 Diff**、词级行内高亮、**三栏合并编辑器（Yours | Result | Theirs）**，并原生接入 VS Code 源代码管理（SCM）冲突列表。
- **开箱即用的 Worktree、流式控制台与方法作者追溯**：内置专属 **工作树（Worktrees）** 管理页（支持 macOS 合并窗口标签打开）、实时输出 `git` 与 `pre-push` Hook 日志并支持强制中止进程树、方法级 **Code Author** 作者声明与零偏移 **IDEA Blame** 注解栏直达完整提交日志。
- **原生融入你的 VS Code 主题**：深色、浅色、高对比度主题以及编辑器字体、字号与语法配色实时自动同步，且与 VS Code 内置 Git 完美共存，支持全语言项目。

---

<a id="quick-start"></a>

## 🚀 30 秒快速上手

### 1. 安装插件

- **扩展市场安装（推荐）**：在 VS Code 扩展面板搜索 **`IDEA Git Studio`**（或 `erywim.idea-git-for-vscode`）点击安装。
- **命令行安装**：
  ```bash
  code --install-extension erywim.idea-git-for-vscode
  ```
- **离线安装**：从 [GitHub Releases](https://github.com/erywim/idea-git-studio/releases) 下载 `.vsix` 安装包，在扩展面板右上角 `...` 中选择「从 VSIX 安装...」。

### 2. 三步开始使用

| 步骤 | 操作方式 | 立即获得 |
| :--- | :--- | :--- |
| **① 打开 Git 工具窗口** | 按 `Cmd+9`（macOS）或 `Alt+9`（Win/Linux） | 浏览多泳道提交图、分支目录树、工作树管理页、实时控制台与提交详情 |
| **② 打开提交工具窗口** | 按 `Cmd+0`（macOS）或 `Alt+0`（Win/Linux），或点击左侧活动栏 **提交 (IDEA Git)** 图标 | 按更改列表 / 暂存区勾选文件、单击实时对比 Diff、管理 `.idea/shelf` 搁置与储藏 |
| **③ 快速推送与分支管理** | 按 `Cmd+Shift+K` / `Ctrl+Shift+K` 推送，或按 `Ctrl+Shift+\`` 打开分支弹窗 | 多远程预览并流式推送、秒速切换分支 / 多仓库 / Worktree |

> **小提示**：默认情况下，点击左侧活动栏的 **提交 (IDEA Git)** 图标时会自动联动展开底部 Git 工具窗口，模拟 JetBrains IDE 的联动习惯（可在设置中通过 `ideaGit.autoOpenGitPanel` 关闭）。

---

<a id="features"></a>

## 🎯 核心功能与动图演示

### 1. 底部 Git 工具窗口：分支树、提交图、工作树与实时控制台

在统一操作台中完成日常分支、历史、Worktree 与命令诊断，支持最高 **25,000 条** 提交虚拟滚动流畅浏览。

- **分支面板联动过滤**：点击任意分支**自动过滤日志**并双向高亮同步，顶部筛选标签自带一键清除 `×`；当前分支始终置顶首位（变基分离头指针期间依然置顶）；支持删除本地分支时勾选**一并删除同名远程分支**，远程引用已失效时自动优雅清理；支持**不切换 HEAD 直接更新所选分支**与后台定时自动 `git fetch --all --prune`（支持断网离线查看与恢复）。
- **多泳道彩色提交图 & 可展开所在分支**：支持 IDEA 风格折线/曲线多泳道提交图、顶部进度条、作者/日期/哈希列显隐切换与 `.mailmap` 映射；右侧提交详情精确区分本地与 `origin/*` 远程**包含于**分支，折叠态均衡预览，点击 `+N` 一键展开全部完整分支名。
- **多维检索与全套提交右键操作**：文本/哈希搜索内置 `.*` 正则与 `Cc` 大小写开关，叠加**分支 / 用户（支持即时搜索）/ 日期 / 路径**过滤；右键支持批量 Cherry-Pick、签出修订、**丢弃提交（Drop Commit，可选丢弃或保留修改到工作区）**、Undo Commit（自动回填消息）、Amend、**可视化交互式变基（Interactive Rebase）**、Reset、创建补丁与在远程仓库打开。
- **专属工作树（Worktrees）管理页**：严格识别活跃 Git Worktree，展示当前窗口/主仓库/未提交脏状态徽章与最新提交摘要，支持搜索、创建、移除、清理（Prune）以及**一键在新窗口或 macOS 合并标签页打开**（`ideaGit.worktreeOpenMode`）。
- **实时流式控制台 + 多标签工作区**：完整记录每一次 Git 操作与 Hook 的实时流式输出（自动清理 ANSI 码与进度覆写），支持新建多日志页签、文件历史（含 **History Up to Here** 与 **Show in Git Log**）、分支比较以及第四栏**内嵌 Diff 预览**。

---

### 2. 独立推送面板（Push Panel）与 Hook 实时流式输出

<p align="center">
  <img src="media/demo/push-panel.gif" alt="独立推送面板演示：多远程切换、按提交查看改动文件树、pre-push Hook 实时流式输出与强制中止" width="100%" />
</p>

按下 `Cmd+Shift+K` / `Ctrl+Shift+K` 或点击工具栏推送按钮，打开全局宽屏 **Push** 编辑器面板：

- **多远程切换与动态 Ahead 预览**：自由切换 `origin` / `upstream` 或自定义远程目标分支，实时重算待推送提交列表与改动文件总数。
- **按提交下钻改动文件**：点击左侧任意待推送提交，右侧实时切换该提交涉及的目录树与 `+增/-删` 统计，双击即刻打开 IDEA 风格差异对比。
- **Hook 实时流式日志 + 强制中止进程树**：点击推送后，下方实时流式展示 `pre-push` Hook 与 `git push` 完整输出；点击**强制中止推送**（或按 `Esc`）立即终止整个进程组（含正在运行的 Hook 子进程），推送成功后右下角气泡自动关闭。
- **安全推送选项**：内置 `--force-with-lease` 安全强推与「推送标签」勾选，支持 `⌘↵` / `Ctrl+Enter` 快捷发起推送。

---

### 3. 提交工具窗口（JetBrains 新 UI）、回滚确认、搁置与储藏

<p align="center">
  <img src="media/demo/commit-panel.gif" alt="提交工具窗口演示：JetBrains 新 UI 胶囊页签、实时 Diff 联动、回滚确认弹窗与原生 .idea/shelf 搁置" width="100%" />
</p>

- **全新 JetBrains 新 UI 视觉**：顶部胶囊边框页签（`提交 | 搁置 | 储藏`）、紧凑的 Rebase / Merge 状态条（实时显示步数与一键继续/中止）、语义配色 Pull / Push 快捷栏、圆角复选框、语言类型文件图标与右对齐状态徽章。
- **双模式提交 + 实时联动 Diff**：在 **更改列表（Changelists）** 与标准 **Git 暂存区（Staging）** 间自由切换，单击任意改动文件右侧立即打开并排 Diff；支持 Amend、Sign-off、历史提交消息回填与 `Cmd+Enter` / `Ctrl+Enter` 快捷提交。
- **IDEA 风格回滚确认弹窗（Rollback）**：支持目录级与文件级精细勾选回滚，安全处理已暂存新文件（可选是否删除磁盘本地副本），杜绝误操作丢代码。
- **原生互通 IntelliJ IDEA `.idea/shelf/` 与 Git Stash**：搁置页签直接兼容并读写 IDEA 原生 `.idea/shelf/` 补丁目录（不污染 `git status`），支持一键取消搁置、复制/导出/导入 `.patch`；同时内置 Git Stash 浏览、应用、弹出与从储藏新建分支。

---

### 4. JetBrains 风格差异查看器（IDEA Diff Viewer）

<p align="center">
  <img src="media/demo/diff-viewer.gif" alt="IDEA 风格差异查看器演示：中央贝塞尔曲线连接器、词级行内高亮、折叠未更改区域与并排统一布局切换" width="100%" />
</p>

- **双布局自由切换**：支持**并排（Side-by-Side）**与**统一（Unified）**视图一键切换；新增文件自动采用单栏铺满视图，阅读更高效。
- **标志性贝塞尔曲线连接器**：中央 SVG 贝塞尔彩带自然连接左右对应的增删改代码块，上下文关系一目了然。
- **词级行内高亮 + 主题语法同步**：精确标出单行内变更的词元与标识符，并实时读取当前 VS Code 主题的 Token 配色、字体与字号。
- **聚焦核心改动**：支持一键**折叠未更改片段**、四档空白忽略模式（不忽略 / 修剪首尾 / 忽略所有 / 忽略空白和空行）、拖拽调节左右比例与行号吸顶横向同步滚动。
- **高频快捷操作**：支持 `F7` / `Shift+F7` 逐块跳转、多文件快速切换、工作区单块撤销/暂存，并保留一键跳转到 **VS Code 原生 Diff** 或源文件入口。

---

### 5. 三栏合并编辑器与 SCM 冲突集成

<p align="center">
  <img src="media/demo/three-pane-merge.gif" alt="三栏合并编辑器演示：一键应用无冲突更改、双向与追加采纳冲突、全部解决后的完成横幅" width="100%" />
</p>

遇到 Merge、Rebase 或 Cherry-Pick 冲突时，无需手动处理杂乱的 `<<<<<<<` 冲突标记：

- **清晰三栏结构**：**本地（Yours）｜ 合并结果（Result，支持直接手动编辑）｜ 传入（Theirs）** 并排展示，三栏宽度可自由拖拽调节。
- **一键处理无冲突更改**：先一键应用所有无冲突改动，立刻把注意力集中在真正需要人工决策的冲突块上。
- **动态方向箭头，轻松保留双方修改**：点击 `»` / `«` 采纳单侧，或通过动态方向箭头 `↗` / `↘` / `↖` / `↙` 将另一侧修改**插入上方或追加下方**；误删结果栏内容时箭头自动恢复，不怕点错。
- **原生 SCM 冲突入口 + 冲突列表弹窗**：在 VS Code 自带的源代码管理（SCM）合并列表中直接提供一键用 IDEA 三栏合并打开的按钮，并配有「合并冲突列表」弹窗支持一键 `Accept Yours` / `Accept Theirs` / `Three-Pane Merge`。
- **丝滑连续解决工作流**：全部冲突清零后底部弹出**完成横幅**，一键保存并 `git add` 标记已解决，自动跳转下一个冲突文件或继续变基/合并（未暂存改动自动 `--keep-index` 保护，空提交自动跳过）。

---

### 6. 方法作者声明（Code Author）与 IDEA Git Blame 直达日志

<p align="center">
  <img src="media/demo/blame-author.gif" alt="方法作者声明与 IDEA Git Blame 演示：展开零偏移左侧 Blame 栏、柔和绿色整行悬停高亮、点击直达完整 Git 日志上下文" width="100%" />
</p>

- **方法级 Code Author 声明**：自动在每个方法、函数、类、结构体声明上方展示 IntelliJ IDEA 风格的作者声明（如 `👤 Alice Chen +1`），点击即可展开或收起左侧 Git Blame 注解栏（可通过 `ideaGit.codeAuthorLens` 开关）。
- **常驻当前行行尾 Blame**：默认始终在当前光标所在行行尾柔和显示提交作者、时间与摘要（`ideaGit.inlineCurrentLineBlame`），并在底部状态栏提供一键跳转入口。
- **零偏移 IDEA 风格左侧 Blame 栏**：按提交时间呈现 8 阶柔和冷暖热力背景，根据中文/英文作者名动态贴合宽度，开启后代码行**零像素下沉**；鼠标划过自动呈现 IDEA 风格柔和绿色整行高亮，无遮挡代码的烦人悬浮弹窗。
- **点击直达完整提交日志上下文**：点击左侧任意行的 `YYYY/MM/DD 作者`，底部 Git 日志自动定位并滚动到该提交在**完整提交图中的准确位置**（保留前后上下文与分支图，不往搜索框填入哈希），并同步高亮右侧对应的改动文件。
- **文件历史与选中行历史**：在资源管理器或代码编辑器右键一键查看单文件完整演进历史（`--follow` 追踪重命名，支持 `History Up to Here` 与 `Show in Git Log`）或选中代码行的变更历史（`git log -L`）。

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
| 打开独立推送面板（Push） | `Cmd + Shift + K` | `Ctrl + Shift + K` | `ideaGit.push` |
| 新建分支 | `Cmd + Alt + N` | `Ctrl + Alt + N` | `ideaGit.newBranch` |
| Diff / 冲突块逐块导航 | `F7` / `Shift + F7` | `F7` / `Shift + F7` | *视图内快捷操作* |
| 提交当前勾选更改 / 发起推送 | `Cmd + Enter` | `Ctrl + Enter` | *提交与推送面板内快捷操作* |

---

## 🧭 全部命令与菜单入口

<details>
<summary>点击展开查看全部命令面板命令与右键菜单入口（共 22 项）</summary>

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
| | 合并冲突列表 (Accept Yours / Theirs / Merge) | `ideaGit.openConflicts` |
| | 在 IDEA Git 三栏合并编辑器中打开 | `ideaGit.openMergeEditorFromSCM` |
| | 应用补丁... | `ideaGit.applyPatch` |
| **历史与追溯** | 显示文件历史 | `ideaGit.showFileHistory` |
| | 显示所选内容的历史 | `ideaGit.showSelectionHistory` |
| | 使用 Git Blame 注解 | `ideaGit.toggleBlame` |
| | 在 Git 日志中查看提交 | `ideaGit.showCommitInLog` |
| | 查看提交文件差异 | `ideaGit.openDiffForCommitFile` |
| | 复制提交哈希 | `ideaGit.copyCommitHash` |

### 快捷菜单入口

- **编辑器右上角工具栏**：一键切换 Git Blame 注解、与 HEAD 比较差异（IDEA Diff）、显示文件历史。
- **源代码管理（SCM）视图**：标题栏一键打开「合并冲突列表」，合并冲突文件行内/右键一键在 IDEA 三栏合并编辑器中打开。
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
| `ideaGit.worktreeOpenMode` | `"auto"` \| `"nativeTab"` \| `"newWindow"` | `"auto"` | 打开 Worktree 的窗口方式：`auto` 在 macOS 开启 `window.nativeTabs` 时自动追加为合并窗口标签页 |
| `ideaGit.autoFetch` | `boolean` | `true` | 定时在后台执行 `git fetch --all --prune`，提前拉取远端更新并支持离线恢复 |
| `ideaGit.autoFetchIntervalSeconds` | `number` (`30` ~ `3600`) | `180` | 后台自动提取远程的间隔秒数 |
| `ideaGit.codeAuthorLens` | `boolean` | `true` | 在每个方法、函数、类、结构体声明上方显示 IDEA 风格作者声明 |
| `ideaGit.inlineCurrentLineBlame` | `boolean` | `true` | 始终在当前光标所在行行尾显示 Git Blame 提交摘要 |

---

## 📋 环境要求

- **VS Code**：`1.85.0` 或更高版本
- **Git CLI**：本地已安装 `git` 并已加入系统 `PATH`（推荐 Git `2.23+`）

---

<a id="faq"></a>

## ❓ 常见问题

<details>
<summary><strong>1. 我平时用的是 WebStorm / PyCharm / GoLand / CLion，这款插件适合我吗？</strong></summary>

非常适合。所有 JetBrains 系列 IDE（IntelliJ IDEA、WebStorm、PyCharm、GoLand、CLion、PhpStorm、Rider、DataGrip、RustRover、Android Studio）共享同一套经典 Git 交互设计。插件在交互逻辑、语言文件图标、方法作者声明与多语言语法高亮上完全通用，不绑定任何语言或特定 IDE 版本。

</details>

<details>
<summary><strong>2. 会和 VS Code 自带的 Git 或 GitLens 产生冲突吗？</strong></summary>

不会。IDEA Git Studio 通过独立的活动栏「提交」视图和底部「Git」面板工作，底层直接调用标准 Git CLI 并实时监听仓库与 Worktree 的 `.git` 目录变化。你可以同时保留 VS Code 原生 Git 或 GitLens，也可以按习惯只使用 IDEA Git Studio；Diff 查看器和三栏合并编辑器均提供一键跳转到 VS Code 原生视图的按钮。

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
<summary><strong>5. 拉取代码、变基、中止变基或切换分支时，本地未提交的更改会丢失吗？</strong></summary>

不会。所有会改动工作区的 Git 操作（Pull、Rebase、Continue、Abort、Interactive Rebase、Merge、Cherry-Pick、Smart Checkout、Reset `--hard`）均遵循 IntelliJ IDEA 的 `GitPreservingProcess` 模型：操作前自动将本地已跟踪更改存入可见储藏（Stash），中止变基时自动无冲突恢复原状，切分支遇未跟踪文件覆盖时自动备份到 `.git/idea-git-backups`，确保代码永不静默丢失。

</details>

---

## 🛠️ 本地开发与构建

欢迎提交 Issue 或 Pull Request 一起完善体验！

```bash
# 1. 克隆仓库并安装依赖
git clone https://github.com/erywim/idea-git-studio.git
cd idea-git-studio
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
- 问题反馈与功能建议：[GitHub Issues](https://github.com/erywim/idea-git-studio/issues)
- 版本更新记录：[CHANGELOG.md](./CHANGELOG.md)

如果 **IDEA Git Studio** 让你的 VS Code 开发体验更顺手，欢迎在 [GitHub](https://github.com/erywim/idea-git-studio) 点一颗 ⭐ Star，或在 [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=erywim.idea-git-for-vscode&ssr=false#review-details) 留下五星好评！
