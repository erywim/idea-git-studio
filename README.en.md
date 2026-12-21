<div align="center">

<img src="media/demo/logo.png" alt="IDEA Git Logo" width="92" height="92" />

# IDEA Git Studio

**Bring the Classic JetBrains IDE Git Workflow to VS Code**

*A universal JetBrains-style Git experience inspired by IntelliJ IDEA, WebStorm, PyCharm, GoLand, CLion, PhpStorm, Rider, DataGrip, and Android Studio.*

[![VS Code Marketplace Version](https://img.shields.io/visual-studio-marketplace/v/erywim.idea-git-for-vscode?style=flat-square&logo=visual-studio-code&label=VS%20Code%20Marketplace&color=3574F0)](https://marketplace.visualstudio.com/items?itemName=erywim.idea-git-for-vscode)
[![VS Code Marketplace Installs](https://img.shields.io/visual-studio-marketplace/i/erywim.idea-git-for-vscode?style=flat-square&color=57965C)](https://marketplace.visualstudio.com/items?itemName=erywim.idea-git-for-vscode)
[![VS Code Marketplace Rating](https://img.shields.io/visual-studio-marketplace/r/erywim.idea-git-for-vscode?style=flat-square&color=E0861F)](https://marketplace.visualstudio.com/items?itemName=erywim.idea-git-for-vscode)
[![GitHub Stars](https://img.shields.io/github/stars/erywim/ideaGitForVSCode?style=flat-square&logo=github)](https://github.com/erywim/ideaGitForVSCode)
[![License](https://img.shields.io/github/license/erywim/ideaGitForVSCode?style=flat-square)](./LICENSE)
[![VS Code Engine](https://img.shields.io/badge/VS%20Code-%3E%3D1.85.0-007ACC?style=flat-square&logo=visual-studio-code)](https://code.visualstudio.com/)

[简体中文](./README.md) | **English**

[Quick Start](#quick-start) · [Features & Demos](#features) · [Shortcuts](#shortcuts) · [Settings](#settings) · [FAQ](#faq)

</div>

---

<p align="center">
  <img src="media/demo/git-log.gif" alt="IDEA Git Tool Window Demo: Multi-lane Commit Graph, Branches Pane, Instant Filters, and Embedded Diff Preview" width="100%" />
</p>

## ✨ Why IDEA Git?

If you love the effortless Git workflow in **IntelliJ IDEA, WebStorm, PyCharm, GoLand, CLion, PhpStorm, Rider, or Android Studio**, IDEA Git brings that exact JetBrains muscle memory straight into VS Code:

- **Familiar JetBrains Layout & Shortcuts**: Bottom Git tool window (`Cmd+9` / `Alt+9`), sidebar Commit panel (`Cmd+0` / `Alt+0`), and status bar Branches popup (`Ctrl+Shift+\``) — zero learning curve.
- **Best-in-Class Diff & Conflict Resolution**: Signature central **SVG Bezier hunk connectors**, word-level intra-line highlights, and an interactive **Three-Pane Merge Editor (Yours | Result | Theirs)**.
- **Safe by Default**: Automatic `--autostash` on pull/rebase, plus smart untracked-file backup and stash-and-retry prompts when switching branches with dirty working trees.
- **Language-Agnostic & Universal**: Named **IDEA Git** for instant recognition, crafted for the **entire JetBrains IDE family** — works out of the box for TypeScript, Java, Python, Go, Rust, C/C++, PHP, C#, and more.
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
- **Offline VSIX**: Download a `.vsix` package from [GitHub Releases](https://github.com/erywim/ideaGitForVSCode/releases), then run **Install from VSIX...** from the Extensions view menu.

### 2. Get Productive in 3 Steps

| Step | Action | What You Get |
| :--- | :--- | :--- |
| **1. Open Git Tool Window** | Press `Cmd+9` (macOS) or `Alt+9` (Win/Linux) | Browse the multi-lane commit graph, branch tree, changed files, and commit metadata |
| **2. Open Commit Panel** | Press `Cmd+0` (macOS) or `Alt+0` (Win/Linux), or click **IDEA Git** in the Activity Bar | Group files with Changelists or Staging, inspect live diffs on click, commit with `Cmd+Enter` |
| **3. Switch & Manage Branches** | Press `Ctrl+Shift+\`` or click the branch badge in the Status Bar | Quickly search, checkout, create, compare, or update branches and switch repositories |

> **Tip**: Clicking the **IDEA Git** icon in the Activity Bar automatically reveals the bottom Git tool window by default (configurable via `ideaGit.autoOpenGitPanel`).

---

<a id="features"></a>

## 🎯 Features & Demos

### 1. Bottom Git Tool Window: Branches, Commit Graph & Multi-Filter Log

Manage branches, inspect history, and run advanced Git operations in one unified workspace with virtualized scrolling up to 10,000 commits.

- **Branches Pane & Vertical Action Bar**: Search branches, view HEAD, Favorites, Recent, directory-grouped Local/Remote branches (by `/`), and Tags. Supports **Update Selected Branch without switching HEAD**, smart Checkout (with auto-backup / auto-stash retry), New Branch From, Checkout and Rebase, Compare, Merge, Rename, and Safe/Force Delete.
- **Topological Multi-Lane Commit Graph**: Smooth colored SVG commit graph, compact local/remote ref chips, resizable full-height columns, and multi-commit selection to view combined diffs.
- **Instant Multi-Dimensional Filtering**: Full-text & hash search with inline `.*` Regex and `Cc` Match Case toggles, combined with **Branch / User / Date / Path** filters and graph options (Topo / Date order, First-parent only, Highlight My Commits).
- **Full Commit Context Menu**: Batch Cherry-Pick, Checkout Revision, Compare with Local, Compare Two Commits, Reset (`Soft` / `Mixed` / `Hard` / `Keep`), Revert, Undo Commit (prefills commit message), Edit Commit Message (Amend), **Visual Interactive Rebase**, Create Patch, and Open on Remote.
- **Multi-Tab Workspace & Embedded Diff**: Open multiple independently filtered Log tabs, inspect every executed Git command live in the **Console** tab, open File History & Branch Compare tabs, or toggle a 4th-column **Embedded Diff Preview**.

---

### 2. JetBrains-Style Diff Viewer

<p align="center">
  <img src="media/demo/diff-viewer.gif" alt="JetBrains-Style Diff Viewer Demo: Bezier Hunk Connectors, Word-Level Highlights, Collapsible Unchanged Code, Side-by-Side & Unified Views" width="100%" />
</p>

- **Side-by-Side & Unified Layouts**: Toggle seamlessly between dual-pane and unified diffs; newly added files automatically render in a clean full-width single pane.
- **Signature Central Bezier Connectors**: Crisp SVG Bezier ribbons link added, modified, and deleted hunks across both sides.
- **Word-Level Intra-Line Diff & Theme-Synced Syntax**: Highlights exact changed tokens within a line while dynamically syncing syntax colors and font metrics from your active VS Code theme.
- **Noise-Free Review Controls**: Collapse unchanged code blocks with context padding, choose from 4 whitespace-ignore modes, drag the center splitter, scroll wide lines horizontally with sticky line numbers.
- **Fast Navigation & Hunk Actions**: Jump between changes via `F7` / `Shift+F7`, switch across changed files, revert or stage individual hunks in working-tree diffs, or open the file in **VS Code Native Diff** in one click.

---

### 3. Three-Pane Merge Editor

<p align="center">
  <img src="media/demo/three-pane-merge.gif" alt="Three-Pane Merge Editor Demo: Apply Non-Conflicting Changes, Directional Append Arrows, and All-Resolved Completion Banner" width="100%" />
</p>

Resolve Merge, Rebase, and Cherry-Pick conflicts visually — no more manually wrestling with `<<<<<<<` conflict markers:

- **Clear Three-Pane Layout**: **Yours (Local) | Editable Result | Theirs (Incoming)** side-by-side with draggable column splitters.
- **Apply All Non-Conflicting Changes**: Resolve safe changes in one click and focus solely on real conflicts.
- **Dynamic Directional Arrows**: Accept either side (`»` / `«`) or use dynamic directional arrows (`↗` / `↘` / `↖` / `↙`) to **insert above or append below**, keeping changes from both sides cleanly. Deleting applied lines in the center pane automatically restores side arrows.
- **Smooth Multi-File Flow**: Jump to the next conflict inline or from the toolbar; once all conflicts in a file are resolved, a **bottom completion banner** lets you save, stage (`git add`), and move straight to the next conflicted file or continue rebase.

---

### 4. Commit Tool Window, Git Stash & Patch-Based Shelf

<p align="center">
  <img src="media/demo/commit-panel.gif" alt="Commit Tool Window Demo: Changelists & Staging Modes, Live Diff Sync, Composer, Stash & Shelf Tabs" width="100%" />
</p>

- **Changelists & Staging Modes**: Switch freely between JetBrains' **Changelists** workflow (multiple changelists + checkbox selection) and classic **Git Staging** (Staged / Unstaged).
- **Streamlined Commit Composer**: Includes **Amend**, **Sign-off**, **Commit Message History**, `Cmd+Enter` / `Ctrl+Enter` quick commit, and a **Commit & Push** preview flow.
- **Live Diff Integration**: Click any modified file in the Commit tree to immediately inspect its diff side-by-side.
- **Built-In Stash & Shelf Tabs**: Browse stashed or patch-shelved files and their diffs right inside the sidebar; Apply, Pop, Create Branch from Stash, Unshelve, or export/apply `.patch` files.

---

### 5. Editor Integration, Git Blame & Status Bar Popup

- **Heat-Map Git Blame Annotations**: Toggle inline annotations color-coded across an 8-step commit-age heat map; hover cards provide one-click **Show Commit in Log**, **View Commit Diff**, and **Copy Hash**.
- **File History & Selection History**: Right-click in the Explorer or Editor to trace a file's full history (`--follow` across renames) or inspect the evolution of specific selected lines (`git log -L`).
- **Status Bar Branches Popup & Multi-Repo Support**: Always see your current repo, branch, ahead/behind counts (`↙` / `↗`), and active Merge/Rebase state in the status bar; press `Ctrl+Shift+\`` to act on branches or switch repositories instantly.
- **Smart Update Project Dialog**: Choose between **Merge Pull** and **Rebase Pull**, with automatic memory of your last strategy and built-in `--autostash` safety.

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
| Push Preview Dialog | `Cmd + Shift + K` | `Ctrl + Shift + K` | `ideaGit.push` |
| Create New Branch | `Cmd + Alt + N` | `Ctrl + Alt + N` | `ideaGit.newBranch` |
| Next / Previous Diff or Conflict | `F7` / `Shift + F7` | `F7` / `Shift + F7` | *In-view shortcut* |
| Commit Selected Changes | `Cmd + Enter` | `Ctrl + Enter` | *In Commit panel* |

---

## 🧭 Commands & Menus

<details>
<summary>Expand full list of Command Palette commands and context menus (20 commands)</summary>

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
| | `ideaGit.push` | Open Push dialog |
| | `ideaGit.manageRemotes` | Add, edit, or remove Git remotes |
| | `ideaGit.openOnRemote` | Open current file/branch/commit on remote host |
| **Diff & Merge** | `ideaGit.showWorkingDiff` | Compare active file with HEAD in IDEA Diff |
| | `ideaGit.compareWithBranch` | Compare active file against another branch |
| | `ideaGit.openMergeEditor` | Resolve conflicts in Three-Pane Merge Editor |
| | `ideaGit.applyPatch` | Apply a `.patch` / `.diff` file |
| **History & Blame** | `ideaGit.showFileHistory` | Show File History (`--follow`) |
| | `ideaGit.showSelectionHistory` | Show History for Selected Lines (`git log -L`) |
| | `ideaGit.toggleBlame` | Toggle Git Blame heat-map annotations |
| | `ideaGit.showCommitInLog` | Jump to a specific commit in Git Log |
| | `ideaGit.openDiffForCommitFile` | Open diff for a file in a specific commit |
| | `ideaGit.copyCommitHash` | Copy commit SHA to clipboard |

### Context Menus & Editor Title Actions

- **Editor Title Bar**: Quick buttons for Toggle Git Blame, Compare with HEAD (IDEA Diff), and Show File History.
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

---

## 📋 Requirements

- **VS Code**: `1.85.0` or newer
- **Git CLI**: `git` installed and available in your system `PATH` (Git `2.23+` recommended)

---

<a id="faq"></a>

## ❓ FAQ

<details>
<summary><strong>1. I normally use WebStorm / PyCharm / GoLand / CLion — is this extension for me?</strong></summary>

Yes! All JetBrains IDEs (IntelliJ IDEA, WebStorm, PyCharm, GoLand, CLion, PhpStorm, Rider, DataGrip, RustRover, Android Studio) share the same core Git UI and workflow. We named the extension **IDEA Git** because it is widely recognizable, while designing it as a universal JetBrains-style Git toolkit for every language and framework.

</details>

<details>
<summary><strong>2. Does it conflict with VS Code's built-in Git or GitLens?</strong></summary>

Not at all. IDEA Git uses its own Activity Bar Commit view and bottom Git panel, talking directly to the Git CLI and staying synchronized with `.git` automatically. You can keep VS Code's built-in Git or GitLens enabled side-by-side, and jump to VS Code's native Diff or Merge Editor in one click whenever needed.

</details>

<details>
<summary><strong>3. What if default shortcuts (e.g. Cmd+9 / Alt+9) clash with my existing keybindings?</strong></summary>

Open VS Code **Keyboard Shortcuts** (`Cmd+K Cmd+S` / `Ctrl+K Ctrl+S`), search for `IDEA Git`, and rebind or remove any shortcut as you prefer.

</details>

<details>
<summary><strong>4. Does it support Light themes and custom color themes?</strong></summary>

Yes. IDEA Git listens to VS Code color theme changes (Dark, Light, High Contrast) as well as editor font family, font size, tab size, ligatures, and `editor.tokenColorCustomizations`, keeping Diff and Merge views seamlessly aligned with your editor.

</details>

<details>
<summary><strong>5. Will my uncommitted work be lost during Pull or Branch Checkout?</strong></summary>

No. Pull/Rebase automatically uses `--autostash` to stash and restore local edits safely. During branch checkout, if uncommitted changes or untracked files would be overwritten, IDEA Git prompts to stash-and-retry or back up untracked files to `.git/idea-git-backups` before proceeding.

</details>

---

## 🛠️ Development & Packaging

Contributions, bug reports, and feature requests are always welcome!

```bash
# 1. Clone and install dependencies
git clone https://github.com/erywim/ideaGitForVSCode.git
cd ideaGitForVSCode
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
- Issues & Feature Requests: [GitHub Issues](https://github.com/erywim/ideaGitForVSCode/issues)
- Release History: [CHANGELOG.md](./CHANGELOG.md)

If **IDEA Git** makes your VS Code workflow smoother, consider giving it a ⭐ on [GitHub](https://github.com/erywim/ideaGitForVSCode) or leaving a review on the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=erywim.idea-git-for-vscode&ssr=false#review-details)!
