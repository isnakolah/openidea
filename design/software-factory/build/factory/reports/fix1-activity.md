# Fix round 1: activity (the task and ticket page)

Paths are under `src/features/factory/` unless they start with `crates/`, `e2e/` or `src-tauri/`.

**Checked:** all unit test files of `task/`, plus `sample/client`, `sample/scenes`, `shared/ticketWork` and `shared/names` pass (657 tests); `ActivityBox.test.tsx` was changed after that and run again, passing.
**Not checked:** the Rust was never compiled or tested. No typecheck, lint, format, knip or e2e. Nobody has looked at a screen: spacing, both themes, 900 px and long languages come from code and CSS only.

## The person's points

| Point | State | Where | Test |
|---|---|---|---|
| 1 Tabs move everything | closed | `task/holdPlace.ts` (new), `Held` in `task/Activity.tsx` | `holdPlace.test.ts`, `Activity.test.tsx`, new e2e test (not run) |
| 2 History rows shout | closed | `task/historyLines.ts`, `HistoryWords.tsx` (new), `HistoryRow.tsx` | `historyLines.test.ts`, `HistoryWords.test.tsx` |
| 3 Events and comments look alike | closed | `task/stream.ts` `inRuns`, `Activity.tsx`, `Activity.module.css` | `stream.test.ts`, `Activity.test.tsx` |
| 4 The work itself, old tickets too | closed in the frontend; host **never compiled** | `crates/ide-host/src/factory/work_history.rs`, `task/workHistory.ts`, `task/ThreadRow.tsx` (all new) | `workHistory.test.ts`; Rust tests not run |
| 5 Where the work is | closed | `task/FoundWork.tsx`, `task/MiddleCut.tsx` (new), `Details.tsx` | `Details.test.tsx` |
| 6 Side History | closed | `Details.tsx` | `Details.test.tsx` |
| 7 Key and number together | closed in `task/` | `menu.ts`, `TaskHeader.tsx`, `ticket.ts`, `ActivityBox.tsx`, `Details.tsx` | `menu.test.ts`, `ActivityBox.test.tsx`, `pages.test.tsx` |
| 8 "You", e-mail logins | closed | `historyLines.ts` `nameOf`; `HistoryWords` never reads a name as a mention | `HistoryWords.test.tsx`, `historyLines.test.ts` |

**Why it jumped (1).** The activity is the last thing on the page. A shorter list made the page shorter, the browser scrolled it back, and everything moved. The page now keeps room at its end until the person scrolls away. The same fault was in, and is fixed for: filter, order, "Hide N earlier", every fold on the page and in the side panel, and the side panel's Show All. The filter's count and the order's words also keep their width.

## Rows of GAPS.md
- **D3, D4** closed: `task/menu.ts`, `menu.test.ts`.
- **G13** closed for `task/open.ts`, `checksActions.ts`, `flowActions.ts`. `setup/activate.ts:114` is not mine.
- **G5** closed: `task/open.ts`, a refusal goes through `worded` and `withNames`.
- **T3** closed: the icon name is the constant `DONE` in `Details.tsx`; no exception in the text test.
- **S4** closed in `e2e/factory.spec.ts`; not run.
- **D5, the activity's half** closed: both reasons go through `worded`; `Activity.test.tsx`.

## Asked for during the work
- `Attached.tsx` uses `writtenLine` for comments that are not Jira's (`Attached.test.tsx`).
- `people` and `files` reach `CommentThread`, `commentCards`, `threadCard` and the folded ticket. The maps are kept per reading; no second read (`ticketModel.test.ts`). The folded ticket has no test of its own for this.
- `useGrow` in `ReviewFindings.tsx` and the thread reply (`ReviewPage.test.tsx`, `Activity.test.tsx`).
- `ActivityBox.tsx`: what a question is about is now "CRT-733 title", not "#52 title". The agent still gets the task number separately.
- **Overlap with the board coder's naming: none.** I use `withoutName`, `nameOf` and `taskTitle` of `shared/names.ts` everywhere.
- Comments: the shared clamp is used as it is.

## The 13 failing tests
Twelve were faults of the tests: no agent source registered, the sample client and the page load late, the scene's time, two buttons of one name. One was a fault of the code: the header named a Jira issue by its number ("leads from the key of its ticket to Jira").

## How old work is found (4)
- **Read from Git:** `git log` over all local and remote branches, without a date limit, for messages that name the key; and the commits of up to 5 linked branches that are not in the main branch.
- **Read from Azure DevOps:** pull requests that are linked, on the board, named by "Merged PR N:" commits, or opened from a linked branch. For each: when it was opened, voted on, merged or abandoned, its threads, its commits.
- **Agent conversations:** from what the board already links to the ticket; dated by when they were last worked on.
- **Cost:** one Git search, and 3 requests for each pull request, at most 10. At most 200 commits. Settled pull requests are kept in memory. The page keeps an answer 5 minutes and reads only while it is seen; "read just now" reads Jira's history and the work again.
- **Read from GitHub:** the same events, through `gh`. See Closers.
- **Limits:** a repository on GitLab or elsewhere shows commits only. What the person took off the ticket stays off.

## Design decisions
**The list**
1. What people wrote is a block with a thin border; what happened is one 24 px line between the blocks.
2. More than 5 events of one day in a row become "6 changes", which opens in place. Not in History, and not for what is new or can be undone.
3. A line separates the days.
4. The header stays at the top while the list scrolls.
5. Signs stand under the faces; names and times each have their own place at the right.

**An event**
1. All words have normal weight.
2. "From → to": only the new state has a mark, in the colour of its board column.
3. A sprint change says what changed: "Added to", "Moved from … to …", "Taken out of".
4. Pull requests use the same marks: opened, approved, changes asked for, merged.
5. Who did it is never in the sentence, always in its own column.

**Where the work is**
1. One line for each kind, with the icon of the kind instead of a label.
2. One thing opens at once; several show a count and open a list, newest first.
3. A branch is cut in its middle; the whole name shows on hover and focus.
4. A pull request says its state with a quiet mark; votes and comments are in the tooltip.
5. "The team works on it. Open Task" no longer repeats the title.

**Side History**
1. The newest five, one line each.
2. Icon, words, date; the dates are aligned.
3. Who and the exact time are in the tooltip.
4. The count of "Show All N" is that of the History tab.
5. It scrolls smoothly only when the activity is not in view already.

**Removed:** the "Pull requests" section in the middle of a ticket's page. The side panel said the same, and its threads are in the activity now, where they can be answered.

## For the integrator
1. `cargo fmt`, then build and test `ide-factory`, `ide-azure-devops`, `ide-host`: new command `factory_ticket_work_history`; `src-tauri/tests/commands.snap` has its line, written by hand.
2. `pnpm gen:bindings`. Until then typecheck fails: `TicketWorkHistory`, `WorkCommit`, `WorkPullRequest`, `WorkHost`, `WorkVote` and the command are missing.
3. Merge `text2/activity.{en,zh,rename,remove}.json` (see also "Texts added after the merge"). Drop the removed history lines from `SAME_AS_ENGLISH` in `i18n.test.ts`.
4. Formatter, typecheck, lint, knip.
5. e2e: `factory-activity` (one new test, two changed), `factory-ticket`, `factory`, `factory-task`.

## Left in others' files
- `src/features/jira/ticket/TicketCard.tsx:160` and `jira/ticket/ticketTitle.ts` still put the key before a title that may contain it. They cannot import the factory's helper: it would have to move to a shared place.
- I did not check `agents/sessions/workflowModel.ts` or the titles the host gives sessions.

## For testers
Both Islands themes, 1440 and 900 px.
1. `/?factory=TicketFollowed` (CRT-806): old commits, two pull requests, votes, threads, sprint moves, a counted run of changes, 2 conversations, 2 pull requests.
2. `/?factory=Task`: scroll to the end and in between, then switch tabs, filter and order. The header must not move. Then scroll up: the empty room at the end must go.
3. The side panel's Show All, with the activity in view and out of view.
4. A real old ticket whose branch is deleted.
5. Taking work off a ticket by keyboard, also inside the list of several.

## For the translation table
No new host sentence.

## For the docs
- The activity of a ticket also shows its commits, pull requests, reviews and review comments, from before the factory too.
- Many changes of one day are counted in All and open with a click; History shows each.
- Pull request history works with Azure DevOps and with GitHub. GitHub needs its command line tool (`gh`), signed in.
- Known limits: other hosts show commits only; the newest 10 pull requests of a ticket; from GitHub the last 100 reviews, comments, threads and commits of each, and the first 50 comments of a thread. The factory itself opens pull requests only on Azure DevOps.

## Closers

### 1. GitHub pull requests
Whole and wired: `crates/ide-host/src/factory/work_history/github.rs`, declared in `work_history.rs`, with `github.fixture.json` (made up).
- **When:** the project's `origin` is not on Azure DevOps and `gh` finds a GitHub repository. GitHub Enterprise works through the same path.
- **Found by:** the ticket's key in title, description or branch; its linked branches; numbers linked on the board; "(#N)" at the end of a squashed commit. What was taken off stays off.
- **Events:** opened; approved; changes asked for; review dismissed (told as a vote taken back); merged, with who merged it; closed ("Closed", not "Abandoned"); comments with file and line, resolved or not; commits. The person's own unsent review comments are left out.
- **Reply:** in the thread for a comment on a line; as a new comment on the pull request for the others, because GitHub has no threads there. It posts through `gh_api`, which needs a trusted project.
- **When it can't be read:** the list says so, now in All and Comments too, with Try Again. A project without a GitHub remote says nothing.
- **Cost:** one request for a ticket, and one more for each pull request only a commit or the board names. It is not kept in memory on the host as Azure DevOps' settled ones are; the page keeps it 5 minutes.
- New fields: `WorkPullRequest.host` (`azureDevOps`, `gitHub`) and `mergedBy`.

### 2. Scenes and e2e
- New scenes `TicketWork` (dark) and `TicketWorkLight`, both in `SCREENS` of `e2e/factory.spec.ts`. They show everything asked for, with "6 changes" open. The commits open with one click (the e2e case does it). The long comment is there; that it clamps shows only in a browser.
- New case in `e2e/factory-activity.spec.ts`: "work from before is told, and nothing moves while the list is turned over". At three scroll positions it switches Comments, History, All and the order twice. The header may move by less than 1 px, and back in All the same row stands where it was (1 px tolerance).
- For that the list now remembers where the person was in each tab, filter and order (`Held` in `Activity.tsx`).

### 3. The folded ticket
Test in `task/TicketCard.test.tsx`: the folded lines show a person's name instead of the login and a file by its name. The file is a button only in the whole ticket.

### 4. Where the "Pull requests" section went
All are buttons, so Tab and Enter reach them.

| It offered | Now |
| --- | --- |
| Open the pull request | Side panel, "Where the work is": "Pull request N", or "N pull requests" and its list. Also each of its lines in the activity |
| Its state | Mark and word beside it in the side panel; a dated line in the activity. In a list of several with different states: beside each, in the list |
| Source and target branch | Tooltip of the pull request in the side panel (was missing, added now) |
| Number of approvals | The same tooltip (added now); each approval is a line in the activity |
| Threads, Show and Hide | Comments in the activity, under All and Comments |
| Answer a comment | "Reply on the Pull Request" on the comment |
| File and line | The link on the comment; it opens the thread on the pull request's page, as before |
| Open on the Pull Request | "Pull request N" on the comment, and its More menu |

Found on the way: a pull request that only its history knows (old, or on GitHub) was not in the side panel. It is now, and it leaves when it is taken off.

### 5. `src-tauri/tests/commands.snap`
`factory_ticket_work_history`, trust **`always`** (it only reads), `project_host bindings async`, after `factory_task_trace`.

### Texts added after the merge
None. The last two were in `text2/activity.*` before the merge; at the end of this work I looked in the English and Chinese catalogs for both:
- "The pull requests can't be read right now. Some of their history and comments are missing." It replaces "… Some of their history is missing.", which nothing uses any more.
- "The address of this comment could not be read."

No host sentence that a person sees: the page shows its own words, not the host's reason.

### Checked, and not
- **Run:** all tests of `task/`, `sample/{client,scenes}`, `shared/{ticketWork,names}`: 660 passed (50 files).
- **Checked by reading only, never compiled:** all Rust of this area (`work_history.rs`, `work_history/github.rs` and its 4 tests, `ops/factory.rs`, `engine/worked.rs`, the parse test of `ide-azure-devops`). The GitHub query was never sent to GitHub.
- **Never run:** typecheck, lint, formatter, knip, e2e, the app.
