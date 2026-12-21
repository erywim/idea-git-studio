# Changelog

## Unreleased

- **IDEA Code Author Lenses & Always-On Inline Blame**: Show IntelliJ IDEA-style author declarations above methods, functions, classes, and structs (`ideaGit.codeAuthorLens`) and always-on current-line end-of-line Blame summaries (`ideaGit.inlineCurrentLineBlame`).
- **Zero-Shift IDEA Blame Gutter & Direct Full-Log Jump**: Clicking a left `YYYY/MM/DD Author` row jumps directly to that commit in the continuous Git Log with complete surrounding commits and graph context (never polluting the search box) and highlights the modified file; fixes vertical code baseline alignment, adds soft-green full-row hover highlight, adjusts CJK-aware gutter width, and removes intrusive markdown hover cards.
- **Documentation & Demo GIFs**: Refresh `git-log.gif` and `commit-panel.gif` to match the latest UI, add new `push-panel.gif` and `blame-author.gif` demos, and bring both Chinese and English READMEs up to date.

## 1.0.8

- **Delete Matching Remote Branch**: Add an option when deleting a local branch to also delete its matching remote tracking branch in one step.
- **Background Auto-Fetch & Stale Ref Pruning**: Add periodic background auto-fetch with offline recovery and automatically prune stale remote-tracking refs when deleting branches.
- **Log Refresh & Linked Worktree Watching**: Reload commit details reliably on log refresh and watch linked worktree `.git` directories for live updates.

## 1.0.7

- **Standalone Push Panel**: Add a dedicated full-size Push editor panel (`PushPanelManager`) with multi-remote switching, commit list, changed files tree, Diff preview, and live push output.
- **Live Streaming Git Console & Instant Cancel**: Stream real-time `git` and `pre-push` hook output into the Console tab with ANSI sanitization and progress overwrite handling, and allow immediate cancellation that terminates both `git` and its hook subprocess tree.
- **macOS Native-Tab Worktree Opening**: Add `ideaGit.worktreeOpenMode` (`auto` / `nativeTab` / `newWindow`) to automatically open Worktrees as native merged tabs when `window.nativeTabs` is enabled on macOS while focusing already-open windows cleanly.
- **Repository Links**: Sync Marketplace repository, homepage, and issues URLs to `erywim/idea-git-studio`.

## 1.0.6

- Rename Marketplace display name to **IDEA Git Studio**.

## 1.0.5

- **Branches & Log Filtering**: Auto-filter the Git Log when selecting a branch in the Branches pane with bi-directional highlight sync, add one-click clear (`×`) buttons on active Branch/User/Date/Path filter chips, add live author search inside the User filter, and disambiguate branch names that collide with workspace directories via `--`.
- **Commit Details Containing Branches**: Accurately separate local (`refs/heads/*`, including slash-named branches) and remote (`origin/*`) branches with preserved color indicators, show balanced local + remote preview when collapsed, and make `+N` expandable/collapsible with full non-clipped names.
- **Worktrees Management**: Strictly detect active Git worktrees via `git worktree list --porcelain`, add a dedicated **Worktrees** tab in the Git tool window (search, status/dirty badges, latest commit preview, create/remove/prune, one-click open in new VS Code window), plus one-click open buttons and context menu actions in the Branches tree and Status Bar popup.
- **Commit Panel, Shelf & Conflicts**: Add an IDEA-style Rollback confirmation modal with file tree selection, folder-level rollback, and staged-new-file rollback fix; support native IntelliJ IDEA `.idea/shelf/` interoperability with patch copy/export/import; integrate conflict resolution directly into VS Code's built-in SCM view alongside a Conflicts modal (`Accept Yours` / `Accept Theirs` / `Three-Pane Merge`).
- **Push, History & Polish**: Upgrade Push Dialog with multi-remote switching, live ahead-commit calculation, and a draggable changed-file tree with Diff preview; add right-click **Drop Commit** (discard or preserve changes in working tree); add IDEA-style top indeterminate progress bar; add **History Up to Here** and **Show in Git Log** in File History; add **Overwrite existing branch** with inline validation in New Branch modal; add clickable URLs/`mailto:` links, `.mailmap` support, Author/Date/Hash column toggles, and IDEA-style angular Git Graph lines.

## 1.0.4

- Redesign the left Commit sidebar in JetBrains New UI style: pill-border top tabs (`Commit | Shelf | Stash`), compact Rebase/Merge banner with step progress & quick Continue/Abort buttons, streamlined toolbar with Pull/Push accents and View Options popover, custom rounded checkboxes, language file-type icons, and right-aligned status badges.
- Keep the rebasing local branch pinned at position 0 in the Branches pane during detached-HEAD rebase and display rebase branch status clearly.
- Align all mutating Git operations (`Pull`, `Rebase`, `Interactive Rebase`, `Merge`, `Cherry-Pick`, `Revert`, `Smart Checkout`, `Reset --hard`, `Abort`, `Stash Pop`) with IntelliJ IDEA's `GitPreservingProcess` / `GitStashChangesSaver` model: preserve tracked local changes in visible Stash anchored on `orig-head`, auto-stash unstaged WIP on `rebase --continue`, auto-skip empty rebased commits, split Staged/Unstaged/Untracked during active operations, and guarantee zero-conflict pre-rebase restoration on abort.

## 1.0.3

- Update Marketplace display name to **IDEA Git UI**.

## 1.0.2

- Sync Marketplace listing metadata, keywords, description, and README with universal JetBrains IDE branding (IntelliJ IDEA, WebStorm, PyCharm, GoLand, CLion, Android Studio).

## 1.0.1

- Fix extension Marketplace icon (`media/icon.png`) so it renders full-bleed at 256×256 without top-left offset.

## 1.0.0

- Complete JetBrains-style Git tool window (inspired by IntelliJ IDEA, WebStorm, PyCharm, GoLand, and CLion New UI): Branches pane, Vertical toolbar, Commit Graph & Log table, Multi-filter bar, Changed Files tree, Commit Details, Multi-log tabs, Console tab, File History tab, Branch Compare tab.
- IDEA-style Side-by-Side & Unified Diff Viewer with SVG Bezier hunk connectors, word-level intra-line diff, syntax highlighting, collapsible unchanged regions, whitespace modes, hunk actions, and 1-click VS Code native diff fallback.
- Three-Pane Merge Editor (Yours | Editable Result | Theirs) with one-click Apply All Non-Conflicting Changes.
- IDEA Commit tool window with Changelists & Staging modes, Amend, Sign-off, Commit Message History, Stash viewer, Patch-based Shelf, and Patch export/apply.
- Editor integrations: Git Blame with age heat-map & clickable hover actions, File History & Selection History, Status Bar Branches Popup, Multi-repo switcher.
