# 36 title-bar

**Nothing was run**: no type check, tests, formatter, lint or browser. The new tests have never been executed.

## Files
- Changed: `src/workbench/{TitleBar.tsx,TitleBar.module.css,TitleBar.test.tsx,mainToolbar.ts,mainToolbar.test.ts,activate.ts}`, `src/ui/ToolbarGroup.{tsx,module.css}`, `src/features/vcs/{BranchWidget.tsx,activeRepository.ts}`, `e2e/{mainToolbarLayout,compactMode}.spec.ts`.
- New: `src/workbench/PlaceItem.{tsx,module.css,test.tsx}`, `e2e/workPlace.spec.ts`, `src/features/vcs/__tests__/activeRepository.test.tsx` (allowed afterwards).
- `e2e/toolbarHover.spec.ts`: read, no change needed.
- Text: `36.en.json`, `36.zh.json` (17 keys; "Sort and Commit…" is also 35's). Nothing to rename or remove.
- `activate.ts` also has the comment that 16 asked for.

## Not done as written
- **Update, Commit, Push and the rest are off for a task's worktree.** The host's Git changes only the window's own roots, and `<project>.worktrees/*` is none of them. The menu says "In orders.worktrees/CRT-733" and why ("This window's Git works in orders. Switch to this worktree below to use it here."); its Worktrees rows switch there. New Worktree… stays on. If a worktree is a root of the window, everything works in it. To have them on everywhere the host must accept worktrees of the project in `with_repo_at`.
- **The order `+N`, place, Build, Run needs 37 and 39** (below). Until then `+N` stands inside Run's item, after Build.
- The gear stays at the far right; the pictures leave it out.

## Decided here
- The place button is a toolbar entry only while there is a factory. A layout edited without one keeps its position (`withPlace`).
- In a layout saved before this version Build goes where Run is, because Run's group showed it whatever the layout said. If Run was hidden, so is Build. If Build itself was unticked, which had no effect until now, it is hidden now.
- "Branch first" and gap 6 apply only with a factory. The old test in `mainToolbarLayout.spec.ts` is unchanged; a new one covers the factory bar. 64 px is the whole button, as in the canvas (60 there). At 480 and below project and branch are icons.
- Shortcuts and main-menu Git actions still act on the project when a worktree outside the window's roots is shown. All places: "Git in a worktree" below.
- After a mouse click in WebKit, which does not focus buttons, focus returns to where it was before the menu, as with every other popup.

## For package 37
1. `src/features/run/index.ts`: register a second title item
   `registerTitleItem({ id: "run.lead", align: "right", priority: 0, group: "run.lead", component: RunLead })`,
   where `RunLead` renders the device choosers and `<RunningItem />`. Take both out of `RunWidget`. The title bar draws items of group `run.lead` first in the toolbar, before the place, and does not list them in Customize Main Toolbar.
2. Stop drawing items with `group === "run"` in `RunWidget`.
3. Keep `data-run-others`, `data-run-slot`, `data-run-control`: at 860 px and below with a factory `TitleBar.module.css` hides the first two, lets the control's width follow its content and caps the name at 84 px. Only the 40 px gap without a slot is yours to drop there.
4. `sample/scenes/run.ts`: publish the places with `branch`, and set `useVcs` to `available: true` with the project as root. Otherwise the bar says "Version Control" instead of the branch. `RunBoard`: tab on the project. `RunPlaces`: states "2 errors" (Waiting list), "building" (Zoom on phones), "1 running" (Photo menu).

## For package 39
- `src/features/build/index.ts`: drop `group: "run"` from `build.project`, keep priority -1. **With it, Build is not shown at all once 37 has done point 2.** Its group stands on its own also without a factory.

## For package 35
- The branch menu shows "Sort and Commit…" when `vcs.sortAndCommit` is registered, off when the action is off. `Action` has no field for a reason, so the menu gives none.

## For package 31
- The branch and the project's tooltip need `branch` on every published place, the project's too.

## For the integrator
- Order: 15, 31, then 37 and 39 together with this. `e2e/workPlace.spec.ts` needs the scenes of 37.
- **`e2e/compactMode.spec.ts`: `runButton` is now 28 (was 24), compact 24 (was 20).** From the CSS the old 24/20 was already out of date since commit 56c602d34 (`.group button { height: 100% }`). Not measured: check it first.
- `activeRepository.test.tsx` covers a worktree that is a root, one that is not, the project with a worktree selected before, no factory, and the branch read outside. Never run.
- Run `oxfmt` on the changed files.

## Git in a worktree
From reading the code, not from running it. Paths are under `src/features/vcs/` unless given in full. Lines are of the working tree while this was written; others edit it, so search for the name if a line moved.

**Shown**: `usePlaceRepository()` (`activeRepository.ts:60`), used by the title bar and the status bar (`BranchWidget.tsx:129`, `:123`; registered in `index.ts:151-162`) and the branch menu (`BranchWidget.tsx:502`).
**Acted on**: mostly `useVcs().repo`, the selected repository (`store.ts:140` `currentRepo`, `:208` `currentRepoRoot`). Nothing sets it when the place changes; only `selectRepo` / `focusRepo` (`store.ts:277`, `:285`) and a refresh do.

Three cases:
- **A** The worktree is none of the window's roots (the usual task worktree). Every action below works in the project, or on all roots, never in the worktree.
- **B** The worktree is a root, but another repository is selected. Actions on the selected repository miss it.
- **C** The project is shown, but a worktree root was selected before. The same actions hit the worktree. The branch menu causes this itself: `focusRepo(root)` in `BranchWidget.tsx:744` leaves the worktree selected.

### Shortcuts (`src/platform/keymaps/intellij-macos.ts`; `intellij-windows.ts` has the same actions)
| Key | Action | Works in | Differs |
| --- | --- | --- | --- |
| ⌘T `:428` | `vcs.update`, `actions.tsx:616-622` | all roots: `showUpdateDialog({})`, `remoteUi.tsx:78`, `:82`, `:99`, `allRepos` in `ops.ts:236`. The dialog reads the selected repository's branch: `remoteUi.tsx:155`, also `:96` | A; in B and C it updates more than the place |
| ⌘K `:422` | `vcs.commit`, `actions.tsx:490-495`, `commitUi.ts:52` | the ticked files of all roots; see Commit | A; B and C: more than the place |
| ⇧⌘K `:423` | `vcs.push`, `actions.tsx:605`, `remoteUi.tsx:368` | several roots: lists all (`remoteUi.tsx:634`), first tick from `activeRepository()` (`:649`), which is the project in A. One: `currentRepo()` (`:1262`) | A; B and C only in what is listed |
| ⌥⌘K `:424` | `vcs.commitAndPush`, `actions.tsx:510-521` | as Commit, then pushes what was committed (`commitUi.ts:127`) | as ⌘K |
| ⌥⌘N `:247` | `vcs.newBranch`, `actions.tsx:1208-1232` | `newBranch()` starts on `currentRepo()`: `branchOps.ts:368-377` | A, B, C |
| ⌃V `:421` | `vcs.operations`, `actions.tsx:435-468` | the actions here, without an argument | as each |

⌥⌘Z (`vcs.rollback`, `:429`) was not followed to its end.

The menu passes the place itself for Update, Commit and Push in B (`BranchWidget.tsx:261-263`). The shortcuts and the main menu pass nothing.

### Main menu, Git (`crates/ide-host/src/menu.rs:726-846`)
Commit, Push and Update (`:730-732`), New Branch (`:748`): as above. The rest:

| Item | Code | Works in | Differs |
| --- | --- | --- | --- |
| Pull `:733`, Merge `:739`, Rebase `:741` | `actions.tsx:630`, `:651`, `:659` | `operationRepo` (`actions.tsx:396-404`): the Project view's selection, the open file, then the selected one. The place is never asked | A, B, C |
| New Worktree `:752` | `actions.tsx:684` | same; in A the project is right | B, C |
| Fetch `:734` | `actions.tsx:712-724` | all Git roots (`ops.ts:242`) | A |
| Fetch Full History `:735` | `actions.tsx:734-736` | `operationRepo` | A, B, C |
| Pull LFS `:736`, submodules `:759-760` | `actions.tsx:748-750`, `:385-389` | all roots that have them | A |
| Abort / Continue / Skip `:740-744`, `:843-846` | `historyActions.tsx:322-375`; `controlOperation`, `operations.tsx:373-382` | `currentRepoRoot()`. Whether the item is there also follows it: `historyActions.tsx:291-297` | A, B, C |
| Resolve Conflicts `:745` | `conflictsUi.tsx:119` | `currentRepoRoot()` | A, B, C |
| New Tag `:749`, Reset HEAD `:750` | `operations.tsx:904`, `:730` | the dialog starts on `currentRepo()` | A, B, C |
| Branches `:747` | `branchesPopupState.ts:7`, `BranchWidget.tsx:502` | the shown place; off in A | no |
| Worktrees `:753` | `WorktreesPanel.tsx:58-59`, `worktrees.ts:131-139` | all roots, with the selected one | B, C |
| Show Git Log `:785` | `actions.tsx:1323-1336` | see Git Log | A |
| Stash `:801`, Unstash `:803` | `changeOps.tsx:992-996`, `:1143` | the selected repository | A, B, C |
| Show Stash `:802` | `StashesPanel.tsx:31-34` | all roots, with the selected one | A |
| Create Patch `:790`, Apply Patch `:791-792` | `patches.tsx:269`, `:285-288`, `:678` | `currentRepoRoot()` where no file decides | A, B, C |
| Manage Remotes `:838` | `gitMenuDialogs.tsx:1032` | starts on `currentRepo()` | A, B, C |

Not a difference: Annotate, Show Diff, Show History and the like follow the open file.

Not in this menu, in the branch menu and Find Action:
- Checkout Tag or Revision (`branchOps.ts:598-605`) and Incoming and Outgoing Commits (`SyncCommitsPopup.tsx:83`) ask `activeRepository()`: right in B and C, the project in A.
- Copy Branch Name (`copyBranchName.ts:12`) uses `operationRepo`: it can copy another branch than the one shown (A, B, C).
- Define Remote (`gitMenuDialogs.tsx:1008`): `currentRepo()`.

The Git submenu of files (`src/workbench/contributions/menus.ts:355-393`) has the same actions. With a file its repository decides, which is what the user pointed at; Push, Fetch, New Branch, New Tag, Reset HEAD, Stash and Unstash get no file and behave as above.

### Title bar
- Resolve / Continue / Abort beside the branch: shown and run for the selected repository, conflicts from all roots (`index.ts:121-126`, `MergeRebaseWidget.tsx:29-30`, `:45`, `:54`, `:63`). A, B, C.

### Commit tool window
- Files: `useVcs().status` of all roots (`CommitView.tsx:849-850`); groups and their branches from `roots` and `heads` (`:1067-1069`). In A the worktree's changes are not there at all.
- Where the commit goes: the roots of the ticked files; with none ticked (Amend, ending a merge) the **selected** repository (`commitSelection.ts:200`, `changes.ts:620-627`). A, B, C.
- Prefilled merge message: `commitStore.ts:680`. "Merging" state: `CommitView.tsx:1760`. Both the selected repository.
- Stash and Shelf counts: all roots (`CommitView.tsx:222-229`).
- Buttons elsewhere that open it without a place: `src/features/agents/session/SessionHeader.tsx:211`, `src/features/agents/session/WorkingRow.tsx:113`, `src/features/factory/manage/Edits.tsx:307`. A session in a worktree outside the roots opens the project's changes.

### Git Log
- Which repositories: `logRepositoryScope`, `logStore.ts:1070-1100`: the tab's own, else all roots, else the selected one. It never asks for the place, so in A the worktree's checkout is missing. Its commits do show, as branches are shared.
- Current branch and HEAD mark: `log/CommitList.tsx:183-189`, `:254`, `:62`; branch tree `log/BranchesPanel.tsx:198-213`. The selected repository's. A, B, C.
- New log tab for a branch: `logStore.ts:618`. Go to a commit: `:1839`. Branch filter: `log/FilterBar.tsx:248`. The selected repository.
- Actions on a commit take the commit's repository, else the selected one: `historyActions.tsx:288` (checkout), `:612` (push up to here), `:662` (new branch), `rebase.tsx:96`, `:181`, `:288`. In A checking out a commit changes the **project**, while the title bar shows the worktree.
- They also select that repository (`historyActions.tsx:197`, `:222`, `:239`, `:258`, `logPaneActions.ts:101`), which can cause B or C.

### Other features that show or use a branch
- GitHub: review and the current branch's pull request follow the selected repository (`src/features/github/data/repository.ts:152-160`, `reviewMode/state.ts:55-62`, `details/DetailsPanel.tsx:91`). Create Pull Request uses the connection's (`create/store.ts:141`, `:164`); so do Actions runs (`actions/store.ts:54`), but they reload when the selected branch changes (`actions/ActionsToolWindow.tsx:82`).
- Azure DevOps: the connection's root (`src/features/azure-devops/data/branchPr.ts:50-52`).
- Window title: the project root's branch (`src/features/app/title.ts:43`).

### For the package that changes it
1. **B and C in the UI**: one function for "the place's repository" that `operationRepo`, `newBranch`, the dialogs' first repository, `controlOperation`, stash and the log's HEAD use instead of `currentRepo()`. `activeRepository()` is that function for B and C. In A it returns the project: check `usePlaceRepository().outside` (the non-hook `shownPlace()` is not exported) before anything that writes.
2. Selecting the place's repository whenever the place changes would fix many of these at once, but then the Log, Stash and GitHub follow each tab. That is a decision, not a detail.
3. **A needs the host**: `with_repo_at` (`crates/ide-host/src/project.rs:2730-2744`) refuses what is not a root of the window. Only the log's reads go outside (`with_log_repo_at`, `:2760`), with a repository where running anything is off (`open_external_log`, `:2746-2750`). `vcsStatus` and the watcher must know the worktree too, or Commit has no files to show.
4. Until then, in A, ⌘K, ⌘T, ⇧⌘K and the menu should at least say that they work in the project, or be off as in the branch menu.

## Host sentences
None new.

## Not checked
Everything on screen: both themes, 1440 to 400 px, the fades of place and branch, `:has()` for the empty item at 860, the label sharing with the merged Windows menu, and reading a worktree's branch with `vcsOpenExternalLog` on a real project.
