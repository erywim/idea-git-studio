# Changelog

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
