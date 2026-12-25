# 35 own-commit

Nothing was built, tested, linted, formatted or opened. Everything was only read against the code on disk, also `committer/own.rs` and report 10.

## Files

- Changed: `src/features/vcs/{CommitView.tsx, index.ts, diff-editor-tab.tsx}`
- New: `src/features/vcs/{SortCommit.tsx, SortCommit.module.css, LeftOutLine.tsx, sortCommitStore.ts, secretText.ts, sortCommit.test.tsx}`, `e2e/sortCommit.spec.ts`
- Not changed: `CommitView.module.css` (nothing was needed there)
- **Name that differs:** the brief's `sortCommit.ts` is `sortCommitStore.ts`. On a disk that ignores case, `./SortCommit` would find `sortCommit.ts` before `SortCommit.tsx`.
- Texts: `text/35.{en,zh,rename,remove}.json`

## Where it works

- It sorts and commits in **the one repository of the chosen files**, and only while that is the repository the branch widget names (`activeRepository()`). Checked for the button, for the action, and again right before the commits are made.
- **Project shown:** the project's repository.
- **A worktree shown:** where `activeRepository()` says Git works, which package 45 changes now. Files of another repository than that: off, with the reason.
- The host finds the repository by branch and commit of the plan, so another one is refused there too.

## The four corrections

1. **Line above the diff:** `LeftOutLine.tsx`. Icon, why, Include or Not a Secret, and Discard. After an answer the file stays shown, the list has the keyboard, and a notice has Undo. It is in the diff tab and in the Git window's preview.
2. **One commit because nobody sorted:** one line on top of the plan, from the typed `fallback`. `notInstalled`: edit by hand. `notSignedIn`: sign in and read again, or by hand. `noAnswer`: read again, or by hand. The last two have Read Again.
3. **Secrets:** the canvas shows "Not a Secret" above the masked diff, also for the person's own file, so that is built. Space, the row and the menu never put such a file in. The value stays hidden afterwards. The host takes it (10, follow-up 7).
4. **Author, date, hooks off:** sent as `author`, `authorDate`, `runHooks`; the two "off" cases are gone.

## The closers

1. **Diff tab:** `diff-editor-tab.tsx` shows the line above the diff.
2. **Counter:** "Commit, 1/5 files" and "Left out, 1/3 files", through 34's `counterText`. As on the canvas the arrows now go through all files of the plan, so also from the commits to the left-out ones. The popup of the counter lists all of them without the two headings of the canvas: it can only group by change lists.
3. **Discard keeps the edits.** The files are read again, and the plan keeps the person's commits, messages, moves, order and left-out files. Only the discarded file goes. "Some of your edits to the plan could not be kept." comes when a file now has a secret nobody answered for, or an edited commit has no file left. Cancelled or failed: the old plan is back, with Read Again. If the question is cancelled, nothing is read.
   - **Read Again after the files changed** keeps edits in the same way, if there are any.
4. **"Not a Secret" is for one file.** The same value in another file keeps its own line and button. If the host refuses a file, the page says that it holds a secret without an answer, and to read again and leave it out or mark it too, with a Read Again button. A file changed since the plan: "The files changed since they were read." with Read Again.

## After the closers

1. **Why the commits were refused** comes from the typed `data` (`commitRefused`), no longer from a sentence. The bindings need `CommitRefusal` and the new `ErrorData` variant.

   | `why` | What the page says to do | Read Again |
   | --- | --- | --- |
   | `secretUnanswered` | read again, then leave the file out or mark it too | yes |
   | `secretAdded` | take it out of the file or the hook, then read again | yes |
   | `secretInMessage` | edit the message | no |
   | `secretInAuthor` | change it in the commit options | no |
   | `changedSincePlan` | the line "The files changed since they were read." | yes |
   | `nothingToCommit` | include at least one file | no |
   | `twoRepositories` | use the Commit button | no |

   With `data: null` the message of Git or the hook shows with its output, as it is.
2. **Read Again on a plan nobody sorted** keeps edits too: files the person moved or left out, and commits they named with all their files. Only the rest is sorted anew; else the new sorting would have no effect. So if they renamed the one commit, all its files stay in it.
3. When reading again is cancelled or fails, the plan comes back as it was. It says that files changed only if they did.
4. **Package 45** has changed `whereWrong()` since. My test `never works for another folder than the one the title bar names` now only asks for "The title bar shows another ...": with that change the button says "another repository" there. I did not touch the function. The text "The title bar shows another place..." had no use any more and is out of fragment 35.

## Checks that do not run here

Read in `CommitOptions.tsx`, `commitChecks.tsx`, `changeOps.tsx` and `sortCommitStore.ts`:

| In the commit options | With the Commit button | With Sort and Commit… |
| --- | --- | --- |
| Author, date, Sign-off commit, Run Git hooks | apply | apply |
| Reformat code, Optimize imports, Cleanup, Fix Ruff safe lint issues | run | do not run |
| Analyze code, Check TODO, Run Tests, checks of plugins | run | do not run |

**Chosen: one line on the plan**, above Create Commits, that names the ones turned on: "Reformat code does not run here." It follows the options while the plan is open and is gone when none is on. It is the smaller and safer way: running the first group would write the person's files before they have seen a plan, and the second group cannot run without a copy of the Commit button's "Commit Anyway" steps.

- **Most people will see the line**, because Analyze code and Check TODO are on by default: "Analyze code, Check TODO do not run here."
- Not named, because they are not in the commit options: the Git warnings from Settings about file names Windows cannot take, large files and CRLF. The Commit button gives them; Sort and Commit… does not show those dialogs or lines.
- Code: `NotRunHere` in `SortCommit.tsx`, `.notRun` in its CSS, the text `vcs.sort.notRun`. Three new tests under "checks that only the Commit button runs". Not run.

- Also corrected: `vcs.sort.commitAt` and `vcs.sort.leftOutAt` in fragment 35 had different parameters in English and Chinese, which `i18n.test.ts` ("use the same parameters across locales") refuses. What the page shows is the same. If an earlier fragment 35 was merged already, take these two again.
- Package 42: the plan scene shows this line, unless its settings turn both checks off.

## Checklist: what differs

- **Amend on turns the button off, with the reason.** The author in the options is then the one of the amended commit, and must not land on new commits.
- **Partly chosen files:** off. The reason says to choose the whole file, or use Commit for the part.
- **Discard** opens the window's own Rollback dialog, or Delete for a file Git does not know, so it asks first. The canvas does it at once. The plan is then read again by itself, see the closers.
- **Title of the line:** the canvas source would say "Not part of this task". There is no task here, so it says "Left out". The canvas has no picture of this line in the person's own checkout; the look is from `CommitLeft`.
- **Modal commit interface:** the plan stands in the Git window's Local Changes and its change in the preview beside it. It does not fade in there.
- **Reason of a disabled entry** is the button's tooltip. The branch menu and Search Everywhere only show it as off.
- After Undo, files that were staged before are unstaged (host).

## For the integrator

- Needs the regenerated `src/bindings.ts` (`factoryCommitPlan`, `factoryCommitCreate`, `factoryCommitUndo`, `OwnCommitPlan`, `LeftFile`, `SheetFile`, `SecretFound`, `CommitFallback`, `CommitRefusal`) and the merged texts. The tests read the English texts.
- Order: bindings, texts, `pnpm vitest run src/features/vcs`, then 42's scenes, then `e2e/sortCommit.spec.ts`.
- Without a factory: no button and no action. The root `div` of the Commit window is a `MotionGroup` now: the same `div` with two `data-mo-*` attributes.
- Look at first: the "hiding secrets" tests, `is really cancelled by Escape`, `makes them, says so, and Undo brings the plan back`.
- No existing test should need a change.

## For package 42 (the browser spec fails without this)

`vcs` calls `commands.*` directly, not the sample client. `scenes/commit.ts` has to, for `CommitOwn` and `CommitOwnPlan`:

- replace `commands.factoryCommitPlan`, `factoryCommitCreate`, `factoryCommitUndo`, `cancelRequest`, `vcsFileAt`, `fsReadText`, `vcsConfigGet` with answers of the scene (`{ status: "ok", data }`);
- set `useVcs`: `available`, `root`, `repo`, `roots`, `kinds`, `heads` (branch `main`, the plan's `head`), `status` with 6 changed files and the unversioned `.env.test` and `todo.txt`. All 8 files are in the plan, so tick the two unversioned ones in `useCommit.checks` or have the answer name them anyway;
- publish the project as the place with `factory: true`, open the Commit window;
- `CommitOwnPlan`: Islands Light, then `executeAction("vcs.sortAndCommit")`, and set the scene to open when the plan is there.

Plan: "Keep a note with a table booking" (`src/Tables/Booking.cs` +3, `src/Tables/BookingStore.cs` +1 −1, `tests/Tables/BookingShould.cs` +6) · "Show the note in the staff view" (`web/Staff/StaffView.razor` +1, `web/Staff/staff.css` +1) · left out in this order: `src/Orders/OrderService.cs` `onlySpaces`, `todo.txt` `yours` "Your notes", `.env.test` `secret` "Holds a key" with one finding; `fallback`, `author`, `authorDate`, `runHooks` are `null`. Its key is made up and built from two pieces.

## For package 44

In `docs/en/guide/vcs.mdx`, "Sort and commit", the last point of the list ("The author, date, ... The other commit checks do not run.") becomes:

> - The author, date, **Sign-off commit** and **Run Git hooks** from **Commit Options** apply. The other checks there, such as **Reformat code** and **Analyze code**, do not run. A line above **Create Commits** names those you have turned on. To run them, use **Commit** instead.

In `docs/zh/guide/vcs.mdx`, line 96 (same place):

> - **提交选项** 中的作者、日期、**签署提交** 和 **运行 Git 钩子** 会生效。其中的其他检查（例如 **重新格式化代码** 和 **分析代码**）不会运行，**创建提交** 按钮上方会列出你已开启的那些。如需运行这些检查，请改用 **提交**。

## Not checked

- Everything that needs running: the tests, both themes, widths 1440/1100/900 and 260 px, the motion, the keyboard in the desktop app.
- That the Commit window's focus after opening does not win over the button while it reads.
- A real hook, a real push, a real agent.

## New host sentences

None of mine. Those of `own.rs`, also the new one about author and date, are translated in fragment 35.
