# The review window: the design

One window that answers "can this go?" and takes the answer. Follows `BRIEF.md`; blocks in `REVKIT.md`; the rest of the boards in `PLAN.md`.
49 boards, listed in `PLAN.md`. Start with `PrWindow` (overview), `PrRead` (reading), `PrDesk` (beside the task). Nobody has seen a render.

## 1. The window

| Part | Size | Holds | Always there |
| --- | --- | --- | --- |
| Head | 40 | The task window's: state, key (opens the task), title; Changes *14*, the worktree, the queue ‹ 1 of 4 › ("3 waiting" when this one waits for nobody), Move to Main Window, More | Yes |
| Stage line | 36 | The product's stepper: Built · Your approval · Pull request · Checks · Review · Merged · Delivered; at the right the round, which opens Compare With | Yes |
| Body | the rest | **Overview**, or **reading**: list 360 and diff | One of the two |
| Foot | 90, or 140 with the Lead's words | Left: the talk with the Lead, his words and the box to answer. Right: what the button will do, and the buttons | Yes |
| Status bar | 32 | The path, or the keys while reading; news as a card at the right end | Yes; docked, the project window's |

The foot is the bottom of the task window: the Lead's message, the box. In the overview his message opens the page instead, so the foot is only the box.

**Nothing here is a new pattern where the task window has one.** Events are its event rows, talk is its chat. `REVKIT.md` starts with a table: each part, where it is from, or why it is new.

| Body | Left | Right |
| --- | --- | --- |
| Overview | The Lead's message, with what was asked over it and Walk Me Through under it; the things it does, risk first, each with the files to look at; trivial files folded; what did not change but uses it | 440: Proof, Open, Goes out as, Activity |
| Reading | The same things as a list, with every file | The diff, with the IDE's editor |

A click on a thing or a file goes from overview to reading. Esc goes back. The stage line and the foot do not move.

| Form | Size | Differs in |
| --- | --- | --- |
| Own window | First 90 % of the project window, at most 1440 × 900; then as he left it. At least 720 × 480. One per change, several at once | – |
| Docked: an editor tab "ORD-812 Review" | The editor's | No window buttons; Open in New Window in place of Move to Main Window |

| Width | What folds, in this order |
| --- | --- |
| 1200 | Side by side becomes unified, until he chooses it again |
| 1040 | Overview: Proof, Open, Goes out as and Activity go under the things |
| 960 | The decision goes under the box: the foot is 130, about 180 with the Lead's words. The list becomes a picker on the file name; the stage line keeps the name of the current stage only; the head loses the worktree |
| 760 | The key hints go; the queue keeps its count; Ask for Changes becomes an icon with its count |

## 2. The stages

"Button" is the one filled button. No button means nothing waits for him.

### His task

| Stage | Shows first | Button | The line beside it | Also |
| --- | --- | --- | --- | --- |
| Finished, lands by pull request | Overview | **Approve and Open Pull Request** | Pushes 3 commits and opens a pull request into main. ORD-812 moves to review in Jira. Later fixes go out without asking. | Ask for Changes, Walk Me Through, Edit…, Sort Commits…, Stop… (More) |
| Finished, lands by merge | Overview | **Approve and Keep** | Merges 3 commits into main on this machine and tests again. Nothing is pushed. | The same |
| He has comments for the Lead | Where he is | **Ask for Changes** *2* | 2 comments are not sent. Sending starts round 3; nothing is pushed. | Approve, which asks first about the comments |
| Approved, not pushed yet (10 s) | Overview | – | Approved. Nothing waits for you. | The mark is Under way. News in the status bar: **Approved** the push starts in 10 seconds, Undo |
| A part approved, its checks run again | The parts that go | – | The checks run again on 2 of 3 parts. Nothing is pushed yet. | News when they are done |
| Back with the Lead | The comments he sent | – | The Lead has it. A Builder starts round 3; it shows here when it lands. | Add a comment: it joins this round, "Queued" until the Lead picks it up. Stop… |
| A round landed | Since You Last Looked | As when finished | As when finished | Whole Change, Compare With |
| Pull request open, checks run | Overview, checks in place of proof | – | PR 8852 is open. 3 checks run, then Noor Bakr reviews. Nothing waits for you. | Merge When Ready…, Ask for Changes |
| A check failed | The check, its lines, the file it names | **Let the Lead Fix It** | The Lead gets the log. The fix is pushed to PR 8852. | Run Again, Open in the editor |
| In review by others | Their comments, open first | – | Noor Bakr reviews. 1 of 2 approved. | Answers the Lead drafted: Post, Edit |
| Round waits, Ask Before Each Push on | Since You Last Looked | **Approve Round 4** | Pushes 1 commit to PR 8852. | Ask for Changes |
| Conflict | The files in conflict | **Let the Lead Fix It** | The Lead merges main into the branch and tests again. Nothing is pushed without you if you ask before each push. | Resolve… (the merge editor). The Lead may have tried the merge in its own worktree already |
| Ready to merge | Overview, all marks done | **Merge…** | Squashes 4 commits into main and deletes the branch. The hold stays until you release it. | Merge When Ready… is gone |
| Merged, the hold still on | What waits for it | **Release the Hold…** | Lets the config run start, for dev first. Asks with the exact command. | Show Delivery |
| Merged | What runs now | – | Merged into main at 13:35, hold released 13:37. dev is next. | Show Delivery |
| Delivered | Where it runs, measured before and since | – | Runs in dev, nonprod and prod. | Show Delivery |

### A teammate's pull request

The stage line reads: Opened · Your review · Author answers · Checks · Merged.

| Stage | Shows first | Button | The line beside it | Also |
| --- | --- | --- | --- | --- |
| Reading | Overview: their description, the things, the Reviewer's drafts | **Send**, greyed | Write a comment or choose a vote. | Vote, Walk Me Through, Check Out |
| Drafted | The same | **Send** | Posts 3 comments and votes Wait for the Author on PR 8849, as you. | Vote; each draft can be edited or dropped |
| New push before he sent | Since You Last Looked | **Send**, greyed | Noor Bakr pushed 2 commits at 11:20. Look at them first. | – |
| Sent | His comments, waiting | – | Sent at 11:52. Noor Bakr answers. | News in the status bar for 10 s, Undo |
| Answered | The threads with an answer | **Send**, when he has something to say | 2 of 3 threads answered. | Each thread open or minimized; the host's status in its menu |
| May be merged, and he may do it | Overview | **Merge…**, if he is asked to; else none | As above | – |
| Merged | One line; comments not sent | – | Merged by Noor Bakr. | Each unsent comment: Post, or Keep as Note |

Vote is a choice left of Send, in the code host's words: Azure DevOps Approve, Approve with Suggestions, Wait for the Author, Reject; GitHub Approve, Request Changes, Comment. It goes out with Send. Wait for the Author holds the merge only where the branch's policy says so, and the menu names the policy.

### A smaller case

A plain agent session, or work from a ticket: stages Built · Your approval · Pushed. No checks, so Proof says "Not tested here" with Run Tests. The button is **Approve and Open Pull Request** (or **Approve and Keep**). The addressee of the box is the session's own agent, by its name.

## 3. Ways in

| From | How |
| --- | --- |
| The board's card, amber mark | Its button is Review |
| The task's page | Review in its head; Show Review when it is open already |
| News, a card in the status bar, in place of the approval popover | **ORD-812 needs you**, a few words, Review. It stays until handled and does not decide. Several lie behind it as pages, the worst first |
| The Notifications tool window | Review on its row |
| The pull request lists, both hosts | ↩ or double click; ⇧↩ in the main window |
| Search Everywhere (⇧⇧), the tab **Reviews** | All that waits, newest first, as in the queue. The tab has no key of its own. A task key or a number finds it from any tab |
| A chat card about a pull request, a link in Jira text or a commit | Click |
| An agent session with changes | Review Changes |
| The queue in the window itself | `]` and `[` |

If a window for the change is open, it comes to the front. News that has passed is in Notifications of the project window; Show Notifications in More brings it to the front. This window has no bell.

Nothing opens by itself: a finished task marks and says so in the status bar, it does not interrupt. Nothing floats over the code.

## 4. The window and the task's page

The page and its conversation stay open and alive. Branch, changes, commits, checks and Jira are in the product's Details beside the page, not in it.

| What happens | In the window | On the task's page |
| --- | --- | --- |
| He picks a comment, here or there | Its thread opens, framed and scrolled to | Its row in Activity and its quote in the conversation are selected |
| He sends Ask for Changes | No button, "The Lead has it" | His message with the comments as links; Building, round 3 |
| A round lands | An event row over the page: Round 3, 3 files; Since You Last Looked, Whole Change | "Round 3 is ready", Show Review |
| He writes to the Lead | The answer comes over the box, or in the thread | The same talk in the conversation |
| He approves | The stage moves on | In review, with the pull request |
| He clicks a line reference | The line opens here | – |
| Jump to Source (F4) | – | The project window comes to the front at the line |

Focus never moves between windows by itself. One truth: both read the task; the window holds only what he looked at and his unsent comments, and these outlive it.

## 5. Reading

| Rule | How |
| --- | --- |
| By meaning, then by file or by commit | Three buttons over the list. The choice is kept |
| Who makes the meaning | The Lead, when it hands over: 2 to 7 things, each one sentence, its files, its risk. Without it, commits stand in |
| Order | Live setting, data, public, access, test removed, pipeline, then the rest. The order is ours, the reason stands on the file |
| Risk | A word on the file: Live setting, Migration, Public, Access, Test removed, Pipeline, New dependency. Never a score |
| Trivial | Renames without changes, formatting, generated files: one row, unfolds in place, does not count as unread |
| Unread | A dot. Viewed takes it away; a later change to the file brings it back |
| Since you last looked | Counted from the last time he saw the file, not from the last round. The button compares with that |
| Moved to another part | Changes the view only, never the commits. Sort Commits… does those |
| Code | Coloured everywhere. It never wraps: cut at the edge of its box, scrolls sideways. The two sides of a side-by-side diff scroll together |
| A round | Grouped by his comments: under each, the files that answer it |
| Compare With | Where it started, each round, what he last saw |
| The code | The IDE's editor: hover, ⌘B, find usages, problems, coverage. Go to Declaration stays in the window when the target is in the change, else opens in the project window |
| Next difference | F7. At the last one it says the next file, and F7 again goes there |
| What did not change | Callers, tests, docs and translations that use what changed. Facts from find usages, not a guess. A place counts as looked at when he opened it, or when the Lead's check names it; the row says which |
| Walk Me Through | Follows a recorded request. Without one it follows the changed test |
| A new test | Runs on main when he presses Run Against main, not by itself: there it must fail |

## 6. Comments

A comment is the task window's chat, set under its line: the same message, the same box. `+` on a line, ⌃⌘M (C alone works here too), or a selection. The pills of the box say who it goes to.

**A thread is open or minimized. There is no Resolve and no Reopen.** Minimized it is one quiet line in its place (`PopReading`): who spoke last, the first words, the count, a dot when unread. A click or ↩ opens it with the caret in the reply. A click on its head, or Esc, minimizes it and keeps what was typed.

| To | Sent | Can be |
| --- | --- | --- |
| **Lead** (first choice on his task) | Collected; goes with Ask for Changes. **Ask Now** sends one at once: the Lead answers here, no round starts | Opened and changed until sent; emptied, it is gone |
| **Pull Request** (first choice on a teammate's) | With Send. On his own, at once as him, Undo 10 s | Greyed before there is one |
| **Note** | Never | – |

1. ↩ adds the comment and minimizes it: "Not sent: …". The count on Ask for Changes goes up, and that button is now the filled one.
2. Ask for Changes opens a small sheet over the button, never on it: a field for the whole, how many go with it, Send to the Lead (⌘↩).
3. The Lead puts Builders on them. A comment shows Sent, Under way, then the answer.
4. The answer comes from the Lead, under his words: what was done, "Round 3", and Show Diff. The thread is unread until he opens it.
5. He replies in the thread. A reply goes out at once and the Lead answers there; if it asks for work, the Lead adds it to what Ask for Changes sends, and says so.
6. Nothing puts a thread away. When its line is gone it stands under the removed line, in the whole change at the nearest line, with "was on …".

On a code host the status (Active, Resolved, Won't Fix) is a small tag, changed in the thread's menu. It is posted, and the thread behaves like any other. Comments and replies there go with Send.

The Reviewer's finding is the same thread with its kind (Must fix, Suggestion, Question). **Let the Lead Fix It** puts it with his comments; if he does not want it, he minimizes it. On a teammate's change it is a draft: Add to My Review, or open it and change it.
An open Must fix does not hold Approve back. It asks once: "A must fix is open. Approve anyway?" Only a failed check, a conflict or a secret in the change holds it back, and the line beside the button says which.

## 7. Proof

Two things, kept apart: **checks** were agreed with the plan and all must pass before the change gets here; **proof** is what the project's rule asks for this kind of change.

| The change | Proof asked for | Kind |
| --- | --- | --- |
| Bug fix | A test that failed before and passes now | Test run |
| Visible UI | Before and after, same state and size, each theme | Screenshot pair |
| Interaction | A recording or numbered pictures | Recording |
| Performance | Numbers before and after, same machine | Measurement |
| Live setting, stored data | A run from the old state | Log |
| API | A request and its answer | Request |
| Language support, one platform | The fixture's output; the platform's CI job | Log |
| Text, docs, refactor | The commands run, "No visible change" | Log |

- Each is the task window's attachment: the picture or its sign, the name, the result. A click opens it large in the window; Compare lays two tries on each other.
- Proof of an older try is greyed: "from try A".
- Missing proof is one row in Open with **Ask the Lead for It**. It never blocks, it is said, and it goes in the pull request's text as missing.

## 8. A lot

| Many | What happens |
| --- | --- |
| Files (312) | The overview shows the 9 that matter; the rest is "303 trivial files", grouped by what was done to them, with one sample. One scroll for a thing's files, drawn only near the view. A field over the list from 30 files |
| Comments (80) | All minimized, 9 with the dot. A strip over the list: 80 comments, 9 unread; by file; Next Comment goes to the unread ones first; Minimize All |
| Rounds (9) | The round picker: the last three, then the rest under one row |
| Changes waiting (4) | The queue: newest first, his tasks before others' requests. After a decision the next one is one key away; the window never jumps by itself |
| Long names | The end of a name counts: the middle is cut in the list, the full path is in the tooltip |

## 9. Actions

One name each. New ids are proposals. Checked against the two IntelliJ keymaps; single letters work only when the diff or the list has the focus and nothing is typed, as C does today.

| Action | Id | Mac | Windows | Where |
| --- | --- | --- | --- | --- |
| Review | `review.open` | – | – | Card, task page, notice, lists |
| Approve and Open Pull Request, Approve and Keep, Approve Round N | `review.approve` | ⌃⌘↩ | Ctrl+Alt+Shift+Enter | Foot |
| Ask for Changes | `review.askForChanges` | ⌃⌘R | Alt+Shift+R | Foot |
| Undo the approval | `$undo` | ⌘Z | Ctrl+Z | The ten seconds; the same as Undo on the news |
| Send | `review.send` | ⌃⌘↩ | Ctrl+Alt+Shift+Enter | Foot, a teammate's |
| Merge…, Merge When Ready… | `review.merge`, `review.mergeWhenReady` | – | – | Foot, More |
| Let the Lead Fix It | `review.letLeadFix` | – | – | Finding, failed check, conflict |
| Ask the Lead for It | `review.askForProof` | – | – | Missing proof |
| Walk Me Through | `review.walk` | – | – | Overview |
| Stop… | `review.stop` | – | – | More, last, red |
| Mark as Viewed | `review.toggleViewed` | V, ⇧⌘S | V, Ctrl+Shift+S | Row, diff head |
| Next, Previous Unread | `review.nextUnread`, `review.previousUnread` | N, ⇧N | N, Shift+N | Keys |
| Next, Previous Waiting | `review.nextWaiting`, `review.previousWaiting` | ], [ | ], [ | Title bar |
| Since You Last Looked | `review.sinceLastLook` | – | – | Strip, round picker |
| Compare With | `review.compareWith` | – | – | Round |
| By Meaning, By File, By Commit | `review.groupByMeaning`, `…ByFile`, `…ByCommit` | – | – | List |
| Overview | `review.overview` | Esc | Esc | List |
| Open in New Window | `review.undock` | ⇧F4 | Shift+F4 | Title bar, docked |
| Move to Main Window | `review.dock` | – | – | Title bar |
| Ask Before Each Push | `review.askEachPush` | – | – | More |
| Comment… | `comments.add` | ⌃⌘M; C in this window | Ctrl+Alt+Shift+M; C in this window | Line, selection, file |
| Minimize All, Expand All | `comments.minimizeAll`, `comments.expandAll` | – | – | A thread's menu |
| Next, Previous Comment | `comments.next`, `comments.previous` | ⌥⌘↓ ↑ | Ctrl+Alt+Down, Up | Keys |
| Next, Previous Difference | `diff.nextDifference`, `diff.prevDifference` | F7, ⇧F7 | the same | Diff head |
| Jump to Source | `diff.jumpToSource` | F4 | F4 | Diff head, menus |
| Diff Options | `diff.showSettings` | ⇧⌘D | Ctrl+Shift+D | Diff head |
| Ask the Lead | `agents.askAboutSelection` | ⌥⌘I | the product's | Foot of menus and cards |

C is `comments.toggleMode` today; ⌃⌘M is Comment… everywhere, and C is its short form here. ⇧F4 has IDEA's meaning: open in a window of its own.

## 10. Calls to overrule

### For the owner

| # | Question | Until then |
| --- | --- | --- |
| A | Which of the eight explorations are built, and which are dropped? | None is part of the window |
| B | On `PrQueueIdea` a vote goes out with one press and Undo; in the window it is Vote, then Send. Which one? | Vote, then Send |
| C | Approve a part (`PrPartIdea`) makes the rest a task of its own. Wanted? | Drawn, not in the build list's first round |

### All calls

| # | Call | By |
| --- | --- | --- |
| 1 | "Task" is the Software Factory's; plain sessions are a smaller case | Director |
| 2 | "The comments flow" is the feature Comments; the box says who it goes to | Director |
| 3 | A window of its own, dockable as a tab | Director |
| 4 | It replaces the popover's deciding, the review page, the Azure DevOps tab and the GitHub details as the place to read | Director |
| 5 | The words: Approve and Open Pull Request, Approve and Keep, Ask for Changes; Stop in More; the host's words for a vote | Director |
| 6 | Later fixes go out without asking; Ask Before Each Push turns it round | Director |
| 7 | Merge… is a button, pressed by him | Director |
| 8 | The browser is one row in More | Director |
| 9 | Dark only: Islands Dark is the default and the only theme designed for | Owner |
| 10 | Popups to the standard; "Ask the Lead" | Director |
| 11 | The story goes on from the Azure pages | Director |
| 12 | Ten seconds of Undo after Approve and Send, as news in the status bar, in place of a question; the mark is Under way | Lead designer, director |
| 13 | The filled button follows what he did: with comments written it is Ask for Changes | Lead designer |
| 14 | A round is grouped by his comments, not by files | Lead designer |
| 15 | A Must fix asks once; missing proof is only said. A failed check, a conflict and a secret hold Approve back | Director |
| 16 | Risk is a word with a reason, never a score or a colour alone | Lead designer |
| 17 | Overview first, always, also for a pull request of 3 files | Lead designer |
| 18 | A teammate's change is grouped by the Lead too, marked as the Lead's reading | Lead designer |
| 19 | A live setting also brings in the Reviewer; today only payment, sign-in, other people's data and deletion do | Lead designer |
| 20 | A thread has no Resolve: open, or minimized in its place | Owner |
| 21 | Code is coloured wherever it shows: in threads, cards, the Lead's sentence, confirms, logs | Owner |
| 22 | News is a card in the status bar; more lie behind it as pages, side by side. Nothing leaves the bar | Owner |
| 23 | What waits is a tab of Search Everywhere, Reviews, beside Switch Session, Manage Projects and Run Anything | Owner; the tab's name is the lead designer's |
| 24 | ORD-812 was opened again and holds two pull requests | Director |
| 25 | The window has a status bar of its own, and the keys moved into it | Lead designer |
| 26 | Events, talk, head, stages, lists, proof and the diff are the product's own parts | Owner |
| 27 | After the merge he releases the hold himself, with the exact command shown | Director |
| 28 | The box and the decision share the foot, side by side; under 960 one over the other | Lead designer |
| 29 | Code never wraps; it is cut at the edge and scrolls sideways | Owner |
| 30 | No bell here: past news is in the project window's Notifications, reached from More | Lead designer |
| 31 | Moving a file to another part changes the view only | Lead designer, director |
| 32 | Run Against main is his press; a tour without a recorded request follows the changed test | Lead designer, director |
| 33 | Looked at: he opened it, or the Lead's check names it | Lead designer, director |
| 34 | A comment written during a round joins it, and shows as waiting | Director |
| 35 | A part approved runs its checks again before the push | Director |
| 36 | The Lead may try a merge in its own worktree; nothing leaves the machine | Director |
| 37 | Merge… with the host's options and the exact command is the confirm; there is no second one | Director |
| 38 | Lists and queue are newest first | Director |
| 39 | Unsent comments on a merged pull request: Post, or Keep as Note | Director |

| Against | One line |
| --- | --- |
| The product | The approval popover no longer decides, and opening the change no longer closes the question |
| The product | A line comment becomes a thread with an answer; today it is text in the message box |
| The product | Comments wait and go together; today Enter sends at once to Claude |
| The product | The diff opens in the same place as the list, not in another tab |
| IntelliJ | The first view is a page, not a file tree; files are grouped by meaning |
| IntelliJ | Approve sits in the foot at all times, not in a Submit popup |
| IntelliJ | Single-letter keys in a read-only diff; Vim users can turn them off with Comment Mode's setting |

## 11. What must be built

Numbers are those of `CONTEXT.md` 10.1.

| # | For this design | Who |
| --- | --- | --- |
| 1 | `AuxKind::Review`, several at once, one per change, its place kept; an editor kind `review`; lift the bar in `diffPlacement.ts` | IDE |
| 2 | The window answers the decision with its revision; the popover becomes news in the status bar | IDE |
| 3, 4 | Comments with file, line, try and state on the task; Ask for Changes carries many | Engine, IDE |
| 5 | Approve a part: a new try without the rest. Only for the idea board | Engine |
| 6 | A store of what he saw: file, content hash, time; for all three sources | Both |
| 7 | Ask Before Each Push on the task; a question per later try | Engine |
| 8 | Azure DevOps: complete, auto-complete, reviewers, title and text, abandon | Backend |
| 9 | Factory pull requests on GitHub. Until then a task there ends at Approve and Keep | Backend |
| 10 | Iterations as rounds | IDE |
| 11 | A teammate's change as Git revisions in a hidden worktree, so the code is native | IDE |
| 12 | Things, order and risk with each hand-over; for a pull request on first opening | Agent, engine |
| 13 | Problems on both sides of a diff | IDE |
| 14 | Users of what changed, by find usages over the change | IDE |
| 15 | Kind of change to proof asked for, from the project's rule; ask for one piece | Engine |
| 16 | Threads on removed lines and older versions | Both |
| 17 | The Lead, the Reviewer and people as authors in Comments | IDE |
| 18 | Line counts, counted from the revisions | IDE |
| 19 | The window reads the files itself, not the 200 KB text | IDE |
| 20 | The actions of 9 | IDE |
| 21 | One ordered list of what waits, across tasks and hosts | Engine |
| 22 | The picked comment, line and round shared between windows | IDE |
| new | A hold of 10 s before the push, and before Send, that Undo cancels | Engine |
| new | News in the status bar of this window too | IDE |
| new | Threads that remember open or minimized and read or unread; the host's status read and written | IDE, backend |
| new | The tab Reviews in Search Everywhere, from the list of 21 | IDE |
| new | Live values of a changed setting in the diff, from the Azure view | IDE |
| new | Unsent comments kept on the task, so closing the window loses nothing | Both |
| new | The pull request's text from the things, the proof and what is missing, in the repository's template | Engine |

## 12. The sample

26 Dec 2026. The fix after "Let the Lead Fix It" at 10:58 (`../FACTS.md`). He pressed Restore Issuer… at 11:02, so nonprod runs on a value set by hand, against the file's empty one. The fix makes it last, so the hold can be released.

| Time | What |
| --- | --- |
| 10:58 | He asks the Lead to fix it. ORD-812 is opened again; its first pull request was PR 8841 |
| 11:02 | Restore Issuer…: nonprod's live value is `orders-ca-01` again, by hand. 11:04: the failures stop. `deploy-configuration` stays on hold |
| 11:21 | Try A. The Tester returns it: the list stayed blank |
| 11:36 | Try B. 11:41: 6 of 6 checks passed |
| 11:42 | Waits for his approval. `PrWindow` is 11:44 |
| 11:49 | He sends two points: log once at start; sort empty issuers last |
| 11:58 | Try C, 3 files. 12:01: round 3, checks passed again. `PrDesk` is here |
| 12:04 | Approved. PR 8852 opens at 12:05 |
| 12:11 | 3 checks passed: build, tests, work item |
| 13:12 | Noor Bakr asks on PR 8852: Why not an error? |
| 13:20, 13:32 | Noor Bakr and Ida Holm approve |
| 13:35 | PR 8852 merged. 13:37: he releases the hold |
| 13:39 | Config run #51952: file and live value agree |
| 13:43, 13:48, 14:24 | The api is live in dev, nonprod, prod |

**ORD-812 Answer when the Issuer is empty.** Ticket: Rotate certificates before expiry. Branch `ORD-812-empty-issuer` into `main`. 14 files, 3 commits, +164 −27. After round 3: 15 files, 4 commits, +164 −27.

| Thing, commit | File | + | − | Note |
| --- | --- | --- | --- | --- |
| 1 Keep the Issuer in nonprod, `b7c1e04` | `appconfig/nonprod.json` | 1 | 2 | Live setting |
| 2 Answer without an issuer, `5fd20a9` | `src/Orders.Contracts/CertificateExpiry.cs` | 2 | 1 | Public: 5 callers in 3 projects |
| | `tests/Orders.Tests/CertificateExpiryMapperTests.cs` | 31 | 14 | Test removed: `Map_trims_the_issuer` |
| | `src/Orders.Api/Certificates/CertificateExpiryMapper.cs` | 8 | 2 | |
| | `src/Orders.Api/Certificates/CertificatesOptions.cs` | 5 | 1 | |
| | `src/Orders.Api/Certificates/IssuerHealthCheck.cs` | 24 | 0 | New |
| | `src/Orders.Api/Program.cs` | 3 | 1 | |
| | `src/Orders.Web/certificates/ExpiryList.tsx` | 7 | 2 | |
| | `tests/Orders.Tests/CertificatesOptionsTests.cs` | 28 | 0 | New |
| 3 Refuse an empty key before it deploys, `e3186bc` | `pipelines/deploy-configuration.yml` | 7 | 0 | Pipeline: runs for prod too |
| | `scripts/check-appconfig.mjs` | 41 | 0 | New |
| Trivial, in `5fd20a9` | `tests/Orders.Tests/Fakes/CertificateBuilder.cs` | 1 | 1 | Was `CertificateFactory.cs` |
| | `openapi/orders.v1.json` | 4 | 2 | Generated |
| | `src/Orders.Web/api/certificates.gen.ts` | 2 | 1 | Generated |

Round 3, seen from round 2: `CertificateExpiryMapper.cs` +1 −7, `IssuerHealthCheck.cs` +5, `src/Orders.Reports/ExpiryReport.cs` +2 −1. Commit `a40f6d8`.

| Check | Proof |
| --- | --- |
| The list answers with the Issuer empty | Request: 200, 210 ms |
| The list says the issuer is not set | Screenshot pair, light theme; recording 0:42 |
| A config run with an empty key stops | Log |
| All certificate tests pass | 64 passed, 4 new, 1 removed |
| Nonprod keeps its Issuer on the next run | Log of a dry run |
| The list is no slower | p95 241 ms before, 238 ms after, 500 requests |

Missing: a picture in the dark theme. Finding: Suggestion, `ExpiryReport.cs:14` sorts empty issuers first.

| Other change | For |
| --- | --- |
| ORD-821 Show the expiry in days. 6 files, 1 commit, +58 −9, finished 11:19 | Queue |
| PR 8849 Cache the certificate list, Noor Bakr, Azure DevOps. 9 files, +88 −4, 3 pushes by 11:20, a fourth at 12:18 | Teammate |
| orders-tools #214 Send dead letters again in batches, Ida Holm, GitHub. 6 files, +82 −9, 2 pushes, since yesterday | Teammate |
| ORD-830 Rename Orders.Shared to Orders.Core. 312 files, 9 matter, 9 rounds, 80 comments, 9 unread | A lot |
| Agent session "Tidy the health page". 3 files, no task | Smaller case |
