<div align="center">

<img src="media/demo/logo.png" alt="IDEA Git Studio Logo" width="92" height="92" />

# IDEA Git Studio

**Bring the Classic JetBrains IDE Git Workflow to VS Code**

*A universal JetBrains-style Git experience inspired by IntelliJ IDEA, WebStorm, PyCharm, GoLand, CLion, PhpStorm, Rider, DataGrip, and Android Studio.*

[![VS Code Marketplace Version](https://img.shields.io/visual-studio-marketplace/v/erywim.idea-git-for-vscode?style=flat-square&logo=visual-studio-code&label=VS%20Code%20Marketplace&color=3574F0)](https://marketplace.visualstudio.com/items?itemName=erywim.idea-git-for-vscode)
[![VS Code Marketplace Installs](https://img.shields.io/visual-studio-marketplace/i/erywim.idea-git-for-vscode?style=flat-square&color=57965C)](https://marketplace.visualstudio.com/items?itemName=erywim.idea-git-for-vscode)
[![VS Code Marketplace Rating](https://img.shields.io/visual-studio-marketplace/r/erywim.idea-git-for-vscode?style=flat-square&color=E0861F)](https://marketplace.visualstudio.com/items?itemName=erywim.idea-git-for-vscode)
[![GitHub Stars](https://img.shields.io/github/stars/erywim/idea-git-studio?style=flat-square&logo=github)](https://github.com/erywim/idea-git-studio)
[![License](https://img.shields.io/github/license/erywim/idea-git-studio?style=flat-square)](./LICENSE)
[![VS Code Engine](https://img.shields.io/badge/VS%20Code-%3E%3D1.85.0-007ACC?style=flat-square&logo=visual-studio-code)](https://code.visualstudio.com/)

[简体中文](./README.md) | **English**

[Quick Start](#quick-start) · [Features & Demos](#features) · [Shortcuts](#shortcuts) · [Settings](#settings) · [FAQ](#faq)

</div>

---

<p align="center">
  <img src="media/demo/git-log.gif" alt="IDEA Git Studio Tool Window Demo: Auto-filter on Branch Select, Expandable Local & Remote Branches, Worktrees Tab, Live Streaming Console, and Embedded Diff Preview" width="100%" />
</p>

## ✨ Why IDEA Git Studio?

If you love the effortless Git workflow in **IntelliJ IDEA, WebStorm, PyCharm, GoLand, CLion, PhpStorm, Rider, or Android Studio**, IDEA Git Studio brings that exact JetBrains muscle memory straight into VS Code:

- **Familiar JetBrains New UI & Shortcuts**: Bottom Git tool window (`Cmd+9` / `Alt+9`), pill-tab Commit sidebar (`Cmd+0` / `Alt+0`), standalone Push panel (`Cmd+Shift+K` / `Ctrl+Shift+K`), and status bar Branches popup (`Ctrl+Shift+\``) — zero learning curve.
- **Never Lose Code (`GitPreservingProcess` Safety)**: Pull, Rebase, Rebase Continue/Abort, Smart Checkout, and Reset `--hard` protect dirty local work in visible Stashes and guarantee zero-conflict restoration on abort.
- **Best-in-Class Diff & Conflict Resolution**: Signature central **SVG Bezier hunk connectors**, word-level intra-line highlights, interactive **Three-Pane Merge Editor (Yours | Result | Theirs)**, and direct VS Code SCM conflict integration.
- **Worktrees, Live Hook Streaming & Code Author Blame**: Dedicated **Worktrees** tab (with macOS native merged-tab opening), real-time `git` & `pre-push` hook output with instant process-tree cancellation, plus method-level **Code Author** lenses and zero-shift **IDEA Blame** jumping directly into full Git Log context.
- **Seamless VS Code Theme Sync**: Automatically inherits your active VS Code color theme (Dark, Light, High Contrast), editor font, size, ligatures, and syntax token colors — and coexists cleanly with VS Code's built-in Git.

---

<a id="quick-start"></a>

## 🚀 30-Second Quick Start

### 1. Install

- **VS Code Marketplace (Recommended)**: Search for **`IDEA Git Studio`** (or `erywim.idea-git-for-vscode`) in the Extensions view and click **Install**.
- **CLI**:
  ```bash
  code --install-extension erywim.idea-git-for-vscode
  ```
- **Offline VSIX**: Download a `.vsix` package from [GitHub Releases](https://github.com/erywim/idea-git-studio/releases), then run **Install from VSIX...** from the Extensions view menu.

### 2. Get Productive in 3 Steps

| Step | Action | What You Get |
| :--- | :--- | :--- |
| **1. Open Git Tool Window** | Press `Cmd+9` (macOS) or `Alt+9` (Win/Linux) | Browse the multi-lane commit graph, branch tree, Worktrees manager, live Console, and commit metadata |
| **2. Open Commit Panel** | Press `Cmd+0` (macOS) or `Alt+0` (Win/Linux), or click **IDEA Git** in the Activity Bar | Group files with Changelists or Staging, inspect live diffs on click, manage `.idea/shelf` & Stashes |
| **3. Push & Switch Branches** | Press `Cmd+Shift+K` / `Ctrl+Shift+K` to Push, or `Ctrl+Shift+\`` for Branches Popup | Preview multi-remote pushes with live hook logs, switch branches, repos, or Worktrees in a click |

> **Tip**: Clicking the **IDEA Git** icon in the Activity Bar automatically reveals the bottom Git tool window by default (configurable via `ideaGit.autoOpenGitPanel`).

---

<a id="features"></a>

## 🎯 Features & Demos

### 1. Bottom Git Tool Window: Branches, Commit Graph, Worktrees & Live Console

Manage branches, inspect history, switch Worktrees, and monitor live Git commands in one unified workspace with virtualized scrolling up to **25,000 commits**.

- **Smart Branches Pane & Auto-Filtering**: Selecting a branch automatically filters the Git Log with bi-directional highlight sync and one-click clear (`×`) chips. Current branch stays pinned at position 0 (even during detached-HEAD rebase). Deleting a local branch offers a checkbox to also delete its matching remote tracking branch, and stale remote refs are pruned gracefully. Periodic background `git fetch --all --prune` keeps remote branches up to date for offline inspection and recovery.
- **Multi-Lane Commit Graph & Expandable Containing Branches**: IDEA-style angular/curved SVG graph, top indeterminate progress bar, Author/Date/Hash column toggles, and `.mailmap` support. Commit Details separate local and `origin/*` remote **Contained in** branches with color indicators and an expandable `+N` toggle.
- **Multi-Dimensional Filtering & Commit Actions**: Full-text & hash search (`.*` Regex & `Cc` Match Case), combined with **Branch / User (with live author search) / Date / Path** filters. Full commit context menu including batch Cherry-Pick, **Drop Commit** (discard or preserve changes in working tree), Undo Commit (prefills message), Amend, **Visual Interactive Rebase**, Reset (`Soft`/`Mixed`/`Hard`/`Keep`), Create Patch, and Open on Remote.
- **Dedicated Worktrees Tab**: Strictly detects active Git worktrees with current/main/dirty status badges and latest commit preview; supports search, create, remove, prune, and **one-click open in a new window or macOS native merged tab** (`ideaGit.worktreeOpenMode`).
- **Live Streaming Git Console & Multi-Tab Workspace**: Streams every Git command and hook output live with ANSI sanitization, alongside multi-log tabs, File History (**Up to Here** & **Show in Git Log**), Branch Compare, and a 4th-column **Embedded Diff Preview**.

---

### 2. Standalone Push Panel & Live Pre-Push Hook Streaming

<p align="center">
  <img src="media/demo/push-panel.gif" alt="Standalone Push Panel Demo: Multi-Remote Switching, Per-Commit File Tree, Real-Time Pre-Push Hook Output & Force Cancel" width="100%" />
</p>

Press `Cmd+Shift+K` / `Ctrl+Shift+K` (or click Push in the Commit toolbar) to open the dedicated full-size **Push** editor panel:

- **Multi-Remote Switcher & Live Ahead Preview**: Switch target remote (`origin` / `upstream`) or remote branch name on the fly and recalculate ahead commits and changed files immediately.
- **Commit-Scoped File Tree & Diff Preview**: Select any outgoing commit on the left to inspect its exact changed files and `+add / -del` stats on the right; double-click any file for an instant IDEA Diff.
- **Live Streaming Hook Console & Instant Force Cancel**: Watch real-time `pre-push` hook and `git push` progress directly inside the Push panel. Clicking **Force Cancel** (or pressing `Esc`) immediately terminates both `git` and its hook subprocess tree. Push success notifications auto-dismiss cleanly.
- **Safe Push Options**: Includes `--force-with-lease`, Push Tags toggle, and `⌘↵` / `Ctrl+Enter` quick push.

---

### 3. Commit Tool Window (JetBrains New UI), Rollback, Shelf & Stash

<p align="center">
  <img src="media/demo/commit-panel.gif" alt="Commit Tool Window Demo: JetBrains New UI Pill Tabs, Live Diff Sync, Rollback Confirmation Modal, and Native .idea/shelf Interop" width="100%" />
</p>

- **Redesigned JetBrains New UI Sidebar**: Pill-border top tabs (`Commit | Shelf | Stash`), compact Rebase/Merge banner with step progress & quick Continue/Abort buttons, Pull/Push toolbar accents, custom rounded checkboxes, language file icons, and right-aligned status badges.
- **Changelists & Staging Modes + Live Diff**: Switch freely between JetBrains **Changelists** and standard **Git Staging**; click any modified file to open its side-by-side diff immediately. Includes Amend, Sign-off, Commit Message History, and `Cmd+Enter` / `Ctrl+Enter` commit.
- **IDEA Rollback Confirmation Modal**: Confirm directory- or file-level rollback with fine-grained checkboxes and safe handling of staged newly-added files (optionally keeping or deleting disk copies).
- **Native IntelliJ IDEA `.idea/shelf/` & Git Stash**: Read and write native `.idea/shelf/` patches without polluting `git status`, with one-click Unshelve and `.patch` copy/export/import — plus full Git Stash browsing, Apply, Pop, and Create Branch from Stash.

---

### 4. JetBrains-Style Diff Viewer

<p align="center">
  <img src="media/demo/diff-viewer.gif" alt="JetBrains-Style Diff Viewer Demo: Bezier Hunk Connectors, Word-Level Highlights, Collapsible Unchanged Code, Side-by-Side & Unified Views" width="100%" />
</p>

- **Side-by-Side & Unified Layouts**: Toggle seamlessly between dual-pane and unified diffs; newly added files automatically render in a clean full-width single pane.
- **Signature Central Bezier Connectors**: Crisp SVG Bezier ribbons link added, modified, and deleted hunks across both sides.
- **Word-Level Intra-Line Diff & Theme-Synced Syntax**: Highlights exact changed tokens within a line while dynamically syncing syntax colors and font metrics from your active VS Code theme.
- **Noise-Free Review Controls**: Collapse unchanged code blocks with context padding, choose from 4 whitespace-ignore modes, drag the center splitter, and scroll wide lines horizontally with sticky line numbers.
- **Fast Navigation & Hunk Actions**: Jump between changes via `F7` / `Shift+F7`, switch across changed files, revert or stage individual hunks in working-tree diffs, or open the file in **VS Code Native Diff** in one click.

---

### 5. Three-Pane Merge Editor & SCM Conflict Integration

<p align="center">
  <img src="media/demo/three-pane-merge.gif" alt="Three-Pane Merge Editor Demo: Apply Non-Conflicting Changes, Directional Append Arrows, and All-Resolved Completion Banner" width="100%" />
</p>

Resolve Merge, Rebase, and Cherry-Pick conflicts visually — no more wrestling with raw `<<<<<<<` conflict markers:

- **Clear Three-Pane Layout**: **Yours (Local) | Editable Result | Theirs (Incoming)** side-by-side with draggable column splitters.
- **Apply All Non-Conflicting Changes**: Resolve safe changes in one click and focus solely on true conflicts.
- **Dynamic Directional Arrows**: Accept either side (`»` / `«`) or use dynamic directional arrows (`↗` / `↘` / `↖` / `↙`) to **insert above or append below**, keeping both sides cleanly. Deleting applied lines in the center pane automatically restores side arrows.
- **VS Code SCM Integration & Conflicts Modal**: Open the Three-Pane Merge Editor directly from VS Code's built-in Source Control merge list, or use the IDEA **Conflicts Modal** (`Accept Yours` / `Accept Theirs` / `Three-Pane Merge`).
- **Smooth Multi-File Flow**: Once all conflicts in a file are resolved, a **bottom completion banner** saves, stages (`git add`), and advances straight to the next conflicted file or continues rebase cleanly (with `--keep-index` WIP protection and empty-commit auto-skip).

---

### 6. Code Author Lenses, Always-On Inline Blame & Direct Full-Log Locate

<p align="center">
  <img src="media/demo/blame-author.gif" alt="Code Author Lenses & IDEA Git Blame Demo: Zero-Shift Blame Gutter, Soft-Green Row Hover, and Direct Jump into Full Git Log Context" width="100%" />
</p>

- **Method / Struct Code Author Lenses**: Displays IntelliJ IDEA-style author declarations (`👤 Author +N`) above methods, functions, classes, and structs — click to expand or collapse the left Blame gutter (`ideaGit.codeAuthorLens`).
- **Always-On Current-Line Inline Blame**: Shows subtle end-of-line commit attribution (`Author, YYYY/MM/DD HH:mm • summary`) on the active cursor line (`ideaGit.inlineCurrentLineBlame`), paired with a clickable status bar shortcut.
- **Zero-Shift IDEA Blame Gutter**: 8-level subtle commit-age heat-map with dynamic CJK-aware width and exact vertical baseline alignment (zero downward text shift). Hovering highlights the full row in soft IDEA green without any intrusive tooltip card.
- **Direct Full-Log Commit Locate**: Clicking any left `YYYY/MM/DD Author` row opens the bottom Git Log and jumps directly to that commit inside the **continuous commit graph with full surrounding context** (never polluting the search box with a hash) while automatically highlighting the changed file.
- **File History & Selection History**: Right-click in Explorer or Editor to trace a file's full history (`--follow`, with **History Up to Here** & **Show in Git Log**) or inspect specific selected lines (`git log -L`).

---

<a id="shortcuts"></a>

## ⌨️ Keyboard Shortcuts

Modeled after JetBrains IDE defaults and fully customizable in VS Code **Keyboard Shortcuts** (`Cmd+K Cmd+S` / `Ctrl+K Ctrl+S`):

| Action | macOS | Windows / Linux | Command ID |
| :--- | :---: | :---: | :--- |
| Open Git Tool Window | `Cmd + 9` | `Alt + 9` | `ideaGit.openGitLog` |
| Open / Toggle Commit Panel | `Cmd + 0` | `Alt + 0` | `ideaGit.openCommitPanel` |
| Open Branches Popup | `Ctrl + Shift + \`` | `Ctrl + Shift + \`` | `ideaGit.branchesPopup` |
| Pull / Update Project | `Cmd + Alt + T` | `Ctrl + Alt + T` | `ideaGit.pull` |
| Open Standalone Push Panel | `Cmd + Shift + K` | `Ctrl + Shift + K` | `ideaGit.push` |
| Create New Branch | `Cmd + Alt + N` | `Ctrl + Alt + N` | `ideaGit.newBranch` |
| Next / Previous Diff or Conflict | `F7` / `Shift + F7` | `F7` / `Shift + F7` | *In-view shortcut* |
| Commit Selected Changes / Push | `Cmd + Enter` | `Ctrl + Enter` | *In Commit & Push panels* |

---

## 🧭 Commands & Menus

<details>
<summary>Expand full list of Command Palette commands and context menus (22 commands)</summary>

### Command Palette (`Cmd+Shift+P` / `Ctrl+Shift+P` → `IDEA Git`)

| Category | Command ID | Description |
| :--- | :--- | :--- |
| **Tool Windows** | `ideaGit.openGitLog` | Open bottom Git Log tool window |
| | `ideaGit.openCommitPanel` | Open Commit sidebar tool window |
| | `ideaGit.refresh` | Refresh Git status and log |
| **Branches & Remotes** | `ideaGit.branchesPopup` | Open Branches quick popup |
| | `ideaGit.newBranch` | Create a new branch |
| | `ideaGit.fetchAll` | Fetch all remotes |
| | `ideaGit.pull` | Pull / Update Project (Merge or Rebase) |
| | `ideaGit.push` | Open Standalone Push panel |
| | `ideaGit.manageRemotes` | Add, edit, or remove Git remotes |
| | `ideaGit.openOnRemote` | Open current file/branch/commit on remote host |
| **Diff & Merge** | `ideaGit.showWorkingDiff` | Compare active file with HEAD in IDEA Diff |
| | `ideaGit.compareWithBranch` | Compare active file against another branch |
| | `ideaGit.openMergeEditor` | Resolve conflicts in Three-Pane Merge Editor |
| | `ideaGit.openConflicts` | Open Conflicts modal (Accept Yours / Theirs / Merge) |
| | `ideaGit.openMergeEditorFromSCM` | Open conflicted SCM file in Three-Pane Merge Editor |
| | `ideaGit.applyPatch` | Apply a `.patch` / `.diff` file |
| **History & Blame** | `ideaGit.showFileHistory` | Show File History (`--follow`) |
| | `ideaGit.showSelectionHistory` | Show History for Selected Lines (`git log -L`) |
| | `ideaGit.toggleBlame` | Toggle Git Blame heat-map annotations |
| | `ideaGit.showCommitInLog` | Jump to a specific commit in Git Log |
| | `ideaGit.openDiffForCommitFile` | Open diff for a file in a specific commit |
| | `ideaGit.copyCommitHash` | Copy commit SHA to clipboard |

### Context Menus & Title Actions

- **Editor Title Bar**: Quick buttons for Toggle Git Blame, Compare with HEAD (IDEA Diff), and Show File History.
- **Source Control (SCM) View**: Toolbar button for **Conflicts Modal**, plus inline/context action on conflicted files to open directly in the Three-Pane Merge Editor.
- **Editor Context Menu → `IDEA Git`**: Blame, File History, Selection History (when text is selected), Compare with HEAD, Compare with Branch, Three-Pane Merge Editor, Open on Remote.
- **Explorer Context Menu → `IDEA Git`**: File History, Compare with HEAD, Compare with Branch, Open on Remote.

</details>

---

<a id="settings"></a>

## ⚙️ Extension Settings

Search `ideaGit` in VS Code Settings to customize:

| Setting | Type / Options | Default | Description |
| :--- | :--- | :---: | :--- |
| `ideaGit.language` | `"zh-CN"` \| `"en"` \| `"auto"` | `"zh-CN"` | Extension UI language preference |
| `ideaGit.maxLogCount` | `number` (`100` – `10000`) | `500` | Maximum commits fetched per batch (load more at bottom) |
| `ideaGit.diffLayout` | `"side-by-side"` \| `"unified"` | `"side-by-side"` | Default diff viewer layout |
| `ideaGit.refBadgePosition` | `"right"` \| `"left"` | `"right"` | Alignment of branch & tag badges in Git Log |
| `ideaGit.compactRefs` | `boolean` | `true` | Merge local and remote branch badges pointing to the same commit |
| `ideaGit.groupBranchesByDirectory` | `boolean` | `true` | Group branches hierarchically by `/` in the Branches pane |
| `ideaGit.groupFilesByDirectory` | `boolean` | `true` | Group changed files as a directory tree |
| `ideaGit.showDiffPreview` | `boolean` | `false` | Show embedded diff preview pane on the right of Git Log |
| `ideaGit.autoOpenGitPanel` | `boolean` | `true` | Automatically reveal bottom Git tool window when clicking Activity Bar icon |
| `ideaGit.worktreeOpenMode` | `"auto"` \| `"nativeTab"` \| `"newWindow"` | `"auto"` | How to open Worktrees (`auto` appends as a native tab on macOS when `window.nativeTabs` is enabled) |
| `ideaGit.autoFetch` | `boolean` | `true` | Periodically run `git fetch --all --prune` in the background for fresh remote state and offline recovery |
| `ideaGit.autoFetchIntervalSeconds` | `number` (`30` – `3600`) | `180` | Background auto-fetch interval in seconds |
| `ideaGit.codeAuthorLens` | `boolean` | `true` | Show IDEA-style Code Author lenses above methods, functions, classes, and structs |
| `ideaGit.inlineCurrentLineBlame` | `boolean` | `true` | Always show current-line end-of-line Git Blame summary |

---

## 📋 Requirements

- **VS Code**: `1.85.0` or newer
- **Git CLI**: `git` installed and available in your system `PATH` (Git `2.23+` recommended)

---

<a id="faq"></a>

## ❓ FAQ

<details>
<summary><strong>1. I normally use WebStorm / PyCharm / GoLand / CLion — is this extension for me?</strong></summary>

Yes! All JetBrains IDEs (IntelliJ IDEA, WebStorm, PyCharm, GoLand, CLion, PhpStorm, Rider, DataGrip, RustRover, Android Studio) share the same core Git UI and workflow. IDEA Git Studio is designed as a universal JetBrains-style Git toolkit for every language and framework.

</details>

<details>
<summary><strong>2. Does it conflict with VS Code's built-in Git or GitLens?</strong></summary>

Not at all. IDEA Git Studio uses its own Activity Bar Commit view and bottom Git panel, talking directly to the Git CLI and watching both main and linked-worktree `.git` directories automatically. You can keep VS Code's built-in Git or GitLens enabled side-by-side, and jump to VS Code's native Diff or Merge Editor in one click whenever needed.

</details>

<details>
<summary><strong>3. What if default shortcuts (e.g. Cmd+9 / Alt+9) clash with my existing keybindings?</strong></summary>

Open VS Code **Keyboard Shortcuts** (`Cmd+K Cmd+S` / `Ctrl+K Ctrl+S`), search for `IDEA Git`, and rebind or remove any shortcut as you prefer.

</details>

<details>
<summary><strong>4. Does it support Light themes and custom color themes?</strong></summary>

Yes. IDEA Git Studio listens to VS Code color theme changes (Dark, Light, High Contrast) as well as editor font family, font size, tab size, ligatures, and `editor.tokenColorCustomizations`, keeping Diff and Merge views seamlessly aligned with your editor.

</details>

<details>
<summary><strong>5. Will my uncommitted work be lost during Pull, Rebase, Abort, or Branch Checkout?</strong></summary>

No. Mutating operations (`Pull`, `Rebase`, `Continue`, `Abort`, `Interactive Rebase`, `Merge`, `Cherry-Pick`, `Smart Checkout`, `Reset --hard`) follow IntelliJ IDEA's `GitPreservingProcess` model: tracked local edits are safely preserved in visible Stashes, aborting a rebase guarantees zero-conflict restoration of pre-rebase work, and untracked files at risk of overwrite are backed up to `.git/idea-git-backups`.

</details>

---

## 🛠️ Development & Packaging

Contributions, bug reports, and feature requests are always welcome!

```bash
# 1. Clone and install dependencies
git clone https://github.com/erywim/idea-git-studio.git
cd idea-git-studio
npm install

# 2. Typecheck & run tests
npm run typecheck
npm test

# 3. Build / Watch
npm run build
# Or `npm run watch` and press F5 in VS Code to launch Extension Development Host

# 4. Package .vsix
npm run package
```

---

## 📄 License & Support

- License: [MIT License](./LICENSE)
- Issues & Feature Requests: [GitHub Issues](https://github.com/erywim/idea-git-studio/issues)
- Release History: [CHANGELOG.md](./CHANGELOG.md)

If **IDEA Git Studio** makes your VS Code workflow smoother, consider giving it a ⭐ on [GitHub](https://github.com/erywim/idea-git-studio) or leaving a review on the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=erywim.idea-git-for-vscode&ssr=false#review-details)!
