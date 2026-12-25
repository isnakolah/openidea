# 45 git-in-place

Git works in the folder the title bar shows. **Nothing was built, type-checked, tested, linted, formatted or opened.** Everything below was only read against the code on disk. `reports/46-migration.md` did not exist when this was finished.

## What is built

- **Host.** A window tells the host which worktree it shows (`vcs_show_place`). The folder must pass the check of package 12 (`crate::ops::run::worktree_of`). While it is shown, status, watcher, Commit, Log and branches know it; afterwards they do not. The full status (`vcs_status`) stays the project's; the worktree is asked for by path.
- **One selection.** `useVcs` holds the shown place (`place`), and `repo`, `roots`, `status`, `branch`, `branches`, `stashes` are its alone. The project's are kept in `elsewhere` and come back at once, with the repository that was selected. Without a factory no place is ever set and the host is told nothing.
- **Where it says so.** "In {folder}", in the words of the branch menu: above the Commit window and the Git window (Log, Stashes, Worktrees), under the title of every Git dialog that acts on a repository, in Git's confirmations, and in Create Pull Request. New: `src/features/vcs/PlaceLine.{tsx,module.css}`. A dialog for another repository than the shown one names that one.
- **Agents at work.** `src/workbench/agentsAtWork.ts` asks "An Agent Works in This Folder" with agent, task and folder. Cancel has the focus. `src/features/factory/place/atWork.ts` tells it who works where, also paused or waiting members. It guards: checkout, create and checkout, merge, rebase, pull/update with reset, reset, cherry-pick, revert, undo commit, reword, rollback, stash, unstash, shelve, Get from Revision, conflicts reverted, removing or moving a worktree, deleting a branch with its worktree, and checking out a pull request. Commit, Push, Update and Log ask nothing.
- **Push of a task's branch with a secret** (addendum 10): `src/features/vcs/pushHold.ts` asks "Push a Secret?" with file and line, "Push Anyway" and Cancel (focused). The value is never shown. Also asked when the check itself fails. Other branches: no question.
- **Addendum 35:** `whereWrong()` no longer refuses a shown worktree.

## Package 36's list, now

"Place" is the shown worktree, or the project when that is shown.

| Entry | Now |
| --- | --- |
| Update (Cmd T), Fetch, Pull LFS, submodules | the place only |
| Commit (Cmd K), Commit and Push (Opt Cmd K) | the files and branch of the place |
| Push (Shift Cmd K) | the place only; a task's branch with a secret asks first |
| New Branch (Opt Cmd N), New Tag, Reset HEAD | start on the place |
| VCS Operations (Ctrl V) | as each entry |
| Rollback (Opt Cmd Z) | the chosen files; asks when an agent works there |
| Pull, Merge, Rebase, Fetch Full History, Copy Branch Name | the file's repository when it belongs to the place, or was chosen in the Project view; else the place |
| New Worktree | from the place's repository; also possible when Git can't work in the place |
| Abort, Continue, Skip, Resolve Conflicts (menu and title bar) | the place |
| Branches, Checkout Tag or Revision, Incoming/Outgoing | the place |
| Worktrees | the worktrees of the place's repository |
| Show Git Log | the place's HEAD and branch; filters are kept per place |
| Stash, Unstash, Show Stash | the place (Git shares stashes between worktrees of one repository) |
| Create Patch, Apply Patch, Manage Remotes, Define Remote | the place where no file decides |
| Commit window: files, target, merge message, "Merging", counts | the place; the typed message is kept per place |
| Log: repositories, HEAD, new tab, commit actions | the place |
| GitHub, Azure DevOps | the place's branch, through the project's connection |
| Window title | the place's branch, as `orders (fix/CRT-733)`; in the project as before (round 2) |

**Still off, with the reason:** all but New Worktree when Git can't work in the folder. The reason is the host's own sentence, else "Git can't work in this folder.". Commit and Log then have Retry, which asks the host again.

## Contract additions, for the bindings run

- `commands.vcsShowPlace(root: string | null) -> IpcPath | null`
- `commands.factoryPushCheck(repo, branch, commit, tags) -> FactoryPushHold | null` (`tags` new in round 2)
- `FactoryPushTags = { kind: "one", name } | { kind: "all" }` (round 2)
- `FactoryPushHold = { kind: "secret", task, place } | { kind: "message", task } | { kind: "unknown", task, why }`
- `VcsRoot.place?: boolean`

`src/bindings.ts` was not edited, so the frontend does not type-check before `pnpm gen:bindings`.

## Narrow edits in files of others

- Host: `factory/committer.rs`, `committer/snapshot.rs`, `committer/own.rs` (10), `ops/factory.rs`, `factory/mod.rs`, `ops/github.rs`, `ops/azure_devops.rs`
- `src/ui/Dialog.{tsx,module.css}`: `DialogContextLine`, a line under the title. Nothing changes where it is not set.
- `src/features/vcs/sortCommitStore.ts` (35), `src/features/factory/index.ts`, `src/features/agents/AgentBranchPicker.tsx`
- `src/features/github/{data/repository.ts, data/local.ts, share/shareProject.tsx, create/CreatePanel.tsx}`, `src/features/azure-devops/{data/connection.ts, cards/actions.ts}`, `src/features/workflow-cards/commitActions.tsx`
- Settings: `GitSigningRow.tsx`, `vcs.tsx` leave out worktrees that are only shown

## For other packages

- **22:** no new host sentence. Reused: "The folder {} does not exist", "{} is not a worktree of this project".
- **Integrator, texts:** `text/45.{en,zh,rename,remove}.json`. The removed ones come from 35 and 36, so apply 45 after them.
- **Integrator, tests:** guarded actions now start one tick later. A test that expects the call at once needs `waitFor`.
- **Integrator:** run `oxfmt`; some lines are longer than it allows.

## Tests, never run

- Rust: `tests/integration/vcs_places.rs` (new), `trust_vcs_sweep.rs`
- New: `src/features/vcs/__tests__/shownPlace.test.ts`, `src/features/vcs/pushHold.test.ts`, `src/workbench/agentsAtWork.test.ts`, `src/features/factory/place/atWork.test.ts`
- Changed: `activeRepository.test.tsx`; `e2e/workPlace.spec.ts` (its case "off with the reason" became "nothing is off", and one new case for Commit and Reset HEAD). The e2e cases are in that spec, not in a new one.
- What round 1 left without a test is covered in round 2, below.

## Limits

- Worktrees of a bare repository and of a submodule are refused. Submodules inside a worktree are not separate repositories.
- Only the factory's members are known as agents at work. An ordinary agent session in a worktree does not cause the question.
- A push tried again after a rejection asks again.
- Plugins, MCP and agents reach what they reached before.

## Not checked

Everything on screen: both themes, narrow widths, where "In {folder}" lands in each dialog, long folder names, focus after the questions, and Git in a real worktree.

# Round 2: the closers

Again nothing was run.

## 1. Tests

- **The question where it is called:** `src/features/vcs/__tests__/agentGuard.test.tsx`. Reset, checkout of another branch, rollback, stash, deleting a branch with its worktree, deleting files in Changes. Each: names agent, task and folder; Cancel has the focus and changes nothing; "Continue Anyway" carries it out; no question where no agent works. Also rolling back lines in the editor.
- **Deleting in the project tree:** `src/features/project-tree/operations.test.ts`
- **Log filters per place:** `src/features/vcs/__tests__/logPlace.test.ts`
- **GitHub and Azure DevOps:** `src/features/github/data/shownPlace.test.ts`, `src/features/azure-devops/data/connection.test.ts`
- **Package 36's list:** `src/features/vcs/__tests__/placeActions.test.tsx`. A table starts each action and checks that its command names the worktree and that nothing names the project or its other repository. Update, Commit, Create Patch, Log, Copy Branch Name and Incoming/Outgoing are checked on the function that picks their repository; Unstash on the folder its dialog names. Not in it: VCS Operations and Branches (they only open menus).
- **Tags:** a Rust test in `factory/push_check.rs`, one in `pushHold.test.ts`. **Window title:** `shell.test.tsx`.

**Found on the way and fixed:** with several Azure DevOps repositories, a shown worktree of the second one used the remote of the first. `connectedRoot()` and `currentOrg()` now take the remote of the worktree's own repository.

## 2. Two more actions that ask

- **Deleting in the project tree**, also to the Trash, also a folder that has an agent's folder in it. The question comes after the usual Delete dialog.
- **Rolling back lines** in the editor: the gutter popup and Opt Cmd Z. If the file changed while the question was open, nothing is rolled back.
- Added beyond the request, as they do the same: the arrows that put a change back in the diff editor, and Delete in the Commit window.
- **Still without the question:** renaming or moving a file out of an agent's folder, and replacing a file by paste or move.

## 3. Tags

They can matter: a tag takes its commits along. `factoryPushCheck` now also looks at tags.
- One tag, pushed alone: checked when it is on a task's branch, or pushed from the task's folder.
- "Push tags: All": the same for every tag that is not in the project's branch yet.
- "Current branch": needs no look, those commits are checked with the branch.

## 4. Window title

`src/features/app/title.ts` sets the OS window title. It now follows the shown place.

## Files of other packages, both rounds

By the reports that name them:
- **10, 11, 22, 08, 28:** `crates/ide-host/src/factory/{committer.rs, committer/own.rs, mod.rs}`, `ops/factory.rs`
- **12, 13:** `crates/ide-host/src/{project.rs, ops/vcs/commands.rs}`
- **35:** `src/features/vcs/{sortCommitStore.ts, CommitView.tsx, index.ts}`. Not `sortCommit.test.tsx`: its case on another folder was already changed when I came to it.
- **36:** `src/features/vcs/{activeRepository.ts, BranchWidget.tsx, __tests__/activeRepository.test.tsx}`, `e2e/workPlace.spec.ts`
- **14, 15, 31, 37, 39:** `src/features/factory/index.ts`

Named by no other report as theirs, or only mentioned:
- `crates/ide-host/src/{lib.rs, warm.rs, ops/vcs.rs, ops/github.rs, ops/azure_devops.rs, factory/committer/snapshot.rs}`, `crates/ide-vcs/src/roots.rs`, `crates/ide-host/tests/integration/{main.rs, trust_vcs_sweep.rs}`
- `src/ui/Dialog.{tsx,module.css}`
- `src/features/vcs/`: `store.ts, actions.tsx, backendChangelists.ts, branchOps.ts, branchRebase.ts, changelists.ts, changeOps.tsx, ChangesToPush.tsx, clone.tsx, commitStore.ts, confirmations.tsx, conflictsUi.tsx, copyRepositoryPath.ts, dialogs.tsx, DiffEditor.tsx, fileRevisions.ts, GitLog.tsx, gitMenuDialogs.tsx, gutter.ts, historyActions.tsx, ignoredFiles.ts, logChanges.ts, logStore.ts, openOnRemote.ts, operations.tsx, ops.ts, rebase.tsx, rebaseEditor.tsx, remoteUi.tsx, shelf.tsx, staging.ts, svnBrowser.tsx, UnavailableReposBanner.tsx, vcsArgContext.ts, WorktreesPanel.tsx`
- `src/features/agents/AgentBranchPicker.tsx`
- `src/features/github/{data/repository.ts, data/local.ts, share/shareProject.tsx, create/CreatePanel.tsx}`
- `src/features/azure-devops/{data/connection.ts, cards/actions.ts}`, `src/features/workflow-cards/commitActions.tsx`
- `src/features/settings/pages/{GitSigningRow.tsx, vcs.tsx}`
- Round 2 only: `src/features/project-tree/{operations.ts, operations.test.ts}`, `src/features/app/{title.ts, __tests__/shell.test.tsx}`

No new texts and no new host sentences in round 2.
