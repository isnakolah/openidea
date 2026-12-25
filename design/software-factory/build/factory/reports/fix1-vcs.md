# fix1-vcs

## Done
- **Failing tests of the area** (86 at the start). One was a real bug: a remote operation that is no push waited for the push check first; it starts at once again (`ops.ts`, `pushHold.ts`). The rest were test setup.
- **C2 (page)**: a file with a secret has no Discard, in the bar and in the action, whatever the host sends (`mayDiscard` in `task/commit/sheet.ts`). Tested with `canDiscard` true and false.
- **T2, T4**: five entries in `text2/vcs.remove.json`.
- **T3**: `testSheet.ts` is in `task/commit/__tests__/`; both importers changed.
- **R1**: this round's new imports of `vcs` code are gone from azure-devops, github, workflow-cards, app/title, `ChangesPage.tsx` and `task/commit`. New: `src/workbench/contributions/repositories.ts` (repositories, status, `ShownPlaceLine`), `src/workbench/contributions/diffViewer.ts` (diff types, the viewer), `src/features/vcs/services.ts` (provides both, called in `activate()`), `src/features/vcs/ItemsDiff.tsx`. `shownPlace` moved to `contributions/workPlaces.ts`. Older imports stay; `task/changesView.ts` and `changesDiff.tsx` keep theirs. Tests still import `vcs`.
- **Bug found with R1**: while Git worked in a worktree, the task's Changes page did not know the project's repository and used the project folder as its top. Fixed and tested.
- **Hooks, page side**: `runHooks` is sent as `true` by default and `false` when unticked; that was right. The plan did not mention hooks. It now says "Git hooks run with each commit." or "Git hooks do not run." above Create, with a Commit Options button beside it. Escape in those options closes only them. Whether the host runs the hooks is `own.rs`, not checked here.

## Layout and keyboard fixes (from code and CSS, not seen on screen)
- Plan footer: wraps, so Create, Cancel and "Not pushed" fit the Commit window's default 240 px.
- Changes page: the reason bar's buttons go under its text when the diff is 640 px or narrower. Beside the list, three buttons left about 130 px for the text (estimated from the CSS).
- Rows of the plan and of the Changes list show their tooltip (full path and reason) on keyboard focus too.
- The file list of each commit is named by its subject for screen readers.

## Left as it is
- In Sort and Commit, a secret in the person's own changes still has Discard. It goes through Rollback or Delete, which ask first, and has tests. C2 names only the task's sheet.

## Tests
- Last run: vcs, `task/commit`, github, azure-devops, workflow-cards, app: 397 files, 4750 tests, all passed. `task/changes.test.tsx` and `task/pages.test.tsx` passed in the run before.
- `cloneOpen.test.tsx` failed to load once and passed in the two runs after. Cause not found; other coders were editing then.
- `textCatalog.test.ts`: 14 failed. The two new texts are among the causes until `text2/vcs.*` is merged; so are the removals.
- Failing outside my files: `task/historyLines`, `task/Activity`, `task/Details`, `workbench/notificationStore`, `workbench/toolwindows/areaMotion`.
- Not run (not allowed): typecheck, lint, format, e2e, the app. The type moves of R1 need the typecheck; no screenshot in either theme.

## For the integrator
- Merge `text2/vcs.en.json`, `vcs.zh.json` (2 texts), `vcs.remove.json` (5).

## For the translation table
- Nothing.

## For the docs
- Sort and Commit says above Create whether Git hooks run; Commit Options can be opened there.
- Ticket links need a Jira site: `[jira] base_url` in `.openidea/workflow.toml`, else the site a token is saved for in Settings › Version Control › Jira. Without one, ticket keys are plain text.
- Import from Keychain looks for another item name by default (see below).

## Decisions
- The page guards secrets itself, so an older host cannot bring Discard back.
- The hooks line is always there, not only when hooks are off: silence was the fault.
- Without `vcs`, the services answer for the project alone and the Changes page shows its spinner.
- No new sample scene: `CommitOwnPlan` shows the hooks line, `CommitLeft` the reason bar.

# Added: no built-in ticket site in shipped code

## Ticket links
- No Jira address is built in any more in `azure-devops/pr/PrTab.tsx` and `workflow-cards/links.tsx`.
- New `src/workbench/contributions/ticketSite.ts`: `useTicketSite()` (the project's site, else the signed-in one, else none) and `ticketAddress(site, key)`. The project's site comes from the existing `useProjectWorkflow`. The Jira feature provides the signed-in site from `jiraAuthStatus`; it is asked for only when a key is shown and the project names no site, and again after signing in or out or a change of project or workflow.
- With no site the key is plain text that can be selected and copied.
- Also used by the pull request draft (`PrDraftTab.tsx`, `DraftMarkdown.tsx`, `prDraftModel.ts`) and for the address in `jira/site.ts`. `agents/sessions/workflowModel.ts` has its own copy with no built-in address; left, it is not my file. The Jira ticket card and the agents' session details still use the project's site alone.
- Tests: `workflow-cards/links.test.tsx` (project's site, signed-in site, none or unreadable, signing out) and one in `PrTab.test.tsx` (project's site, none).

## Keychain item
- The default name of the keychain item for the Jira token is `openidea-jira-pat` (`crates/ide-jira/src/auth.rs`, a comment in `crates/ide-host/src/ops/jira.rs`, `src/features/jira/settings/JiraSettingsPage.tsx`).
- A token kept under another item name can't be imported with the button: rename the item or paste the token. Tokens already saved in the IDE are not affected.
- `src/bindings.ts` has a generated comment to refresh: run `pnpm gen:bindings`.

## Tests
- workflow-cards, azure-devops, jira, `vcs/services.test.tsx`: 23 files, 138 tests, all passed. The Rust change (a constant and a comment) is not compiled: no cargo allowed.
