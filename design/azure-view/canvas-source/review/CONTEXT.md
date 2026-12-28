# The review window: what the product has today

Read from the code of this branch. Nothing was built or run. Line numbers move; names do not.
"Built" means the code is there. Section 9 is from memory. Section 11 says what could not be verified.

**Short names used below**

| Short | Path |
| --- | --- |
| `task/` | `src/features/factory/task/` |
| `engine/` | `crates/ide-factory/src/engine/` |
| `model.rs` | `crates/ide-factory/src/model.rs` |
| `ado/` | `src/features/azure-devops/` |
| `gh/` | `src/features/github/` |

**Six facts to start from**

1. The approval before a push exists already, as a question. "… is ready. Open its pull request?" (`engine/decide.rs:392`). It has no window; it is a small popover (`src/features/factory/shared/NeedsBadge.tsx:134`).
2. The review of a teammate's pull request exists already, as a page (`task/ReviewPage.tsx:42`). It has no diff in it.
3. The diff of a task exists already, as the task's view Changes (`task/ChangesPage.tsx`). It has no approve button and no "viewed".
4. Pull requests live in three unlike places: GitHub tool window, Azure DevOps tab, factory pages (section 4).
5. The factory opens pull requests in Azure DevOps only (`docs/en/guide/software-factory/known-limits.mdx:61`) and never merges one (`engine/decide.rs:392`, "It lands when the pull request is merged").
6. The comments flow has two halves that do not meet: comments on files go to Claude in an agent session; comments on a task go to the team, Jira or the pull request (section 3).

---

## 1. The task flow today

### 1.1 Three things are called a task

| Thing | What it is | Where | Does it reach a pull request |
| --- | --- | --- | --- |
| **Task** of the Software Factory | A card on the board **Work**, done by a team of agents | `model.rs:114` `TaskCard`, `src/features/factory/board/activate.ts:94` | Yes, with the approval question. **This is the owner's "task flow"** (inferred from his words) |
| **Agent session** | One conversation with a CLI agent in the Agents tool window. The code calls it `AgentTask`; the action title is "New Agent Task" | `src/features/agents/index.ts:730` | By the person's Commit and Push, or by a card |
| **Work from a ticket** | An agent session with stages, in a project that has `.openidea/workflow.toml` | `docs/en/guide/agents.mdx:357`, `crates/ide-workspace/src/workflow.rs:19` | Yes, by the card "Create this pull request?" |

A design must say which one it draws. The window should be able to serve all three; the first comes first.

### 1.2 Words of the factory

| Word | Meaning | Path |
| --- | --- | --- |
| Ticket | A Jira issue. A task is called by its key ("ORD-812"), else by its number ("#58") | `docs/en/guide/software-factory/board.mdx` |
| Card | A task, a followed ticket or own work on the board. A dashed edge means the team does not work on it | `docs/en/guide/software-factory/board.mdx` |
| Board, "Work" | The editor tab with five columns: Planned, Building, Testing, In review, Done | `model.rs:46`, `src/features/factory/board/activate.ts:94` |
| Needs you | A state over the columns. The card stays in its column with an amber mark | `model.rs:46`, `src/features/factory/shared/NeedsBadge.tsx:89` |
| Try | One hand-over by a Builder: "Try A", "Try B". Code: `Candidate` | `model.rs:813`, `task/ChangesPage.tsx:318` |
| Round | One request and what came of it: what was asked, what changed, what was checked again | `model.rs:835` |
| Check | One line of the agreement with its last result. Locked when the plan is approved | `model.rs:64` |
| Proof | Evidence that OpenIDEA recorded itself | `model.rs:97` |
| Decision | A question only the person can settle | `model.rs:1444` |
| Lead, Builder, Committer, Tester, Designer, Architect, Reviewer, Specialist | The roles | `model.rs:58` |

### 1.3 Start to done, with the surface at each step

1. **A ticket or an idea becomes a card.** Surface: board, or the Lead's conversation. "Hand to Team" is `factory.ticket.handOver` (`task/activate.ts:178`). State Planned.
2. **The plan is agreed.** Checks are written first and locked (`model.rs:64`). Surface: a decision of kind Plan or Brief (`model.rs:1425`).
3. **A Builder works in the task's own worktree.** Surface: the task's page and its conversation in the Agents tool window. State Building. The person can watch with Follow (`agents.toggleFollow`) or go in with "Edit There" (`factory.task.worktree`, `task/activate.ts:153`).
4. **The Reviewer agent joins only for risky work**: payment, sign-in, other people's data, permanent deletion (`crates/ide-host/src/factory/prompts.rs:250`). Its notes come as comments of source `TeamReview` with a `blocking` mark (`model.rs:927`).
5. **The Builder hands over a try.** It gets a letter, a commit, a base, files, added and removed (`model.rs:813`).
6. **The Committer sorts the files into commits** and leaves files out with a reason (`model.rs:1159`, reasons `model.rs:1106`). Surface: Changes on the task's page (`task/commit/SheetChanges.tsx`). A file that could go either way, or a secret, asks the person.
7. **The Tester runs the checks.** Only the host's own recording passes a check. State Testing. Surface: Checks on the task's page. A failed check returns the try and a new round starts.
8. **Every check passed.** The engine decides what "finished" does (`engine/work.rs:3078` `conclude`):

   | How the work lands | What happens | Surface |
   | --- | --- | --- |
   | By pull request (`LandingMode::PullRequest`, `model.rs:2053`) | **The approval question**, below. State NeedsYou | Amber mark on card and page, popover |
   | By merge, and something only a person can judge | "… is ready. Keep it?": **Keep**, **Ask for Changes**, **Stop** (`engine/decide.rs:285`, `:303`) | The same popover |
   | By merge, nothing to judge | The factory merges into the branch by itself and tests again (`engine/work.rs:3106`) | None. The card goes to Done as a version (`engine/work.rs:3213`) |

9. **The person agrees.** The branch is pushed, the pull request opened, the card goes to In review, the ticket moves in Jira (`engine/review.rs:296`, `:474`; `engine/decide.rs:417`).
10. **The pull request is watched** about once a minute (`engine/review.rs:505` `seen`). New comments start a new round by themselves. **Later tries are pushed without asking again** (`engine/decide.rs:417`, `engine/review.rs:296`). Surface: task page, Details "Where the work is", Activity.
11. **Somebody merges it at the code host.** The card goes to Done and the worktree is cleaned. If it was abandoned: "Open It Again" or "Set Aside" (`engine/decide.rs:482`).
12. **After the merge**: the view Delivery shows where it runs (`src/features/factory/azure/DeliveryPage.tsx:28`).

### 1.4 The approval question, exactly

From `engine/decide.rs:392`. This is the content the new window replaces or opens from.

| Part | Text |
| --- | --- |
| Badge | "Needs your go-ahead" (`src/features/factory/shared/NeedsBadge.tsx:33`) |
| Question | "{title} is ready. Open its pull request?" |
| Why | "All N checks passed. {branch} is pushed and a pull request opened into {target}." |
| Impact | "Title: …" · "{KEY} moves to review in Jira." · "Fixes for review comments are pushed to it without asking again." · "It lands when the pull request is merged." |
| Answers | **Open Pull Request** · **Ask for Changes** ("Your words start a new round.") · **Stop** ("Work ends. What was built is kept aside.") |
| Carries | Every proof of every check, and the diff as text, cut at 200 KB (`crates/ide-host/src/factory/review.rs:33`) |
| Link to the change | "Show What It Changes" → hidden action `factory.changes.proposal` (`task/activateChanges.ts:89`). It closes the question first |

- An answer to an older revision is refused (`model.rs:1444`, field `revision`). The popover says "The question changed before your answer arrived, so nothing was decided." (`src/features/factory/shared/NeedsBadge.tsx:231`).
- Right before the push the engine checks again that it may go out (`engine/review.rs:419` `may_go_out`).
- "Ask for Changes" takes words for the whole task. It takes no file or line.
- At three waiting decisions nothing new starts (`model.rs:1444`).

### 1.5 Finished, before and after a push

| | Before | After |
| --- | --- | --- |
| Commits | May be regrouped, reworded, left out, with Undo | Fixed. A file can still go in, as a new commit (`docs/en/guide/software-factory/board.mdx`, Commits) |
| Who may push | Only the host, after the yes. Agents cannot | The host, without a further yes |
| Ask for Changes | Starts a round | A comment starts a round |
| Secrets | Hold everything back | A person's own push of a task branch asks first (`src/features/vcs/pushHold.ts`) |

### 1.6 Review of somebody else's pull request

- A pull request that asks for the person's review gets a card by itself (`engine/reviewing.rs:49`). By hand: "Review a Pull Request…" `factory.review.start` (`task/reviewActions.ts:13`).
- Stages: Reading → Drafted → Sending → Sent (`model.rs:469`).
- The Reviewer agent drafts findings. The person ticks, edits, adds, votes. Nothing is posted before Send (`engine/reviewing.rs:519`). A newer commit makes the send refuse.
- Then the card follows the threads until the merge (`engine/reviewing.rs:596`).

### 1.7 The other two flows

**Agent session.** Changes tab: Accept, Rollback, line comments back to the agent (section 5). `agents.prepareCommit` fills the Commit window and `agents.preparePush` opens Push; the person presses the button (`src/features/agents/index.ts:742`, `:751`, `src/features/vcs/agentPush.ts`).

**Work from a ticket.** Stage stepper over the session, "Build · round 2" and "Review ↺" (`src/features/agents/session/StageStepper.tsx`). Cards ask at each step:

| Card | Ask | Path |
| --- | --- | --- |
| Plan | "Build it this way?" | `src/features/workflow-cards/asks.ts` |
| Findings | "Which of these should be fixed?" Fix N, Skip all | `src/features/workflow-cards/asks.ts` |
| Commits | "Make these N commits?" Commit, Commit and Push | `src/features/workflow-cards/CommitsCard.tsx` |
| Pull request draft | "Create this pull request?" **Commit, push, create PR**, Edit in editor | `ado/cards/PrDraftCard.tsx:46` |
| Your review | "Send your review?" Send review | `ado/cards/ReviewSendCard.tsx:104` |
| A thread | "Reply to this comment?" Post reply, Post and resolve | `ado/cards/ReviewThreadCard.tsx:117` |

When the draft first shows, **Changes to push** opens beside the chat (`docs/en/guide/agents.mdx`). It is the nearest thing today to a pre-push review (section 5.4).

---

## 2. The main window of a task

### 2.1 What it is

- It is **one editor tab**, of kind `factory.task`, in the ordinary project window (`task/activate.ts:80`, `task/places.ts`). It is not an OS window.
- One tab per task, whatever it shows (`task/open.ts` `showTab`).
- Opening it also picks the task's conversation in the **Agents** tool window on the right (`task/open.ts` `showTab`, `task/TaskPage.tsx:372`). So the "main window" is felt as two parts: page and conversation.
- It is restored with the session (`task/activate.ts:80`).
- A ticket without a card has its own kind, `factory.ticket` (`task/activate.ts:100`).
- A review card uses the same tab and shows `ReviewPage` in it.

### 2.2 What it holds

| Part | What | Path |
| --- | --- | --- |
| Header, 40 px | Back, status chip, key or number, title, the views, worktree, Details, Follow, More. It folds in a set order when narrow | `task/TaskHeader.tsx:37`, `:70` |
| Overview | The Lead's short text, acceptance criteria, ticket, Activity, message box | `task/TaskPage.tsx` |
| Views | **Changes, Checks, Flows, Delivery, Usage**, each with a count. Clicking the open one goes back to the task | `task/taskViews.ts:31`, `task/TaskHeader.tsx:70` |
| Details | Aside, or an overlay when the page is 640 px or less | `task/TaskPage.tsx:172` |
| Details, "Where the work is" | Repository, Branch, Changes, Commits, Checks, Flows, Pull request, Build, Merged. Each row leads to its page | `task/Details.tsx:467`–`519` |
| Activity | All, Comments, Team, History | `task/activityActions.ts:67` |
| Message box | To the Team, to Jira, or to the pull request | `docs/en/guide/software-factory/decisions.mdx` |

Keys: Escape goes details → overview → board (`task/TaskPage.tsx:141`). `factory.task.back` ⌘[ / Ctrl+Alt+Left. `factory.board.open` ⌘1 / Alt+1. `factory.message` ⌘L / Ctrl+L (`src/platform/keymaps/intellij-macos.ts`, `intellij-windows.ts`).

**A new view "Review" could be registered** next to the five with `registerTaskSubView` (`task/taskViews.ts`); the order and the titles are fixed lists there.

### 2.3 Kinds of window in the app

| Kind | How made | Chrome and size | Shares |
| --- | --- | --- | --- |
| Project window | One WebView per project (`src-tauri/tauri.conf.json:13`) | 1440 × 900, min 400 × 500. Title bar 40, stripes 58, status bar 32, island gap 6 (`DESIGN.md:221`) | Everything of its project |
| Window group | Several projects as tabs in one frame (`src-tauri/src/window_groups.rs`) | Same frame | Nothing between projects |
| Worktree behind the same frame | "Edit There" switches the frame to the task's checkout (`task/open.ts:135`, `src/workbench/switchCheckout.ts`) | Same frame, "Back to Your Files" returns | Own project state |
| Second OS window | `open_auxiliary_window` (`src-tauri/src/windows.rs:2925`), kinds in `AuxKind` (`:923`) | See the next table | Parent's project. Document kinds share documents and language servers (`:964`) |
| Tool window | Docked, undocked, floating, or its own OS window (`src/workbench/toolwindows/store.ts:60`) | 40 px header. As a window 560 × 420, min 200 × 120 | Not the documents (`src/platform/auxWindow.ts:25`) |
| Editor tab | Editor kinds (`src/workbench/contributions.ts`) | In the editor island, can be split or maximised | All |
| Dialog | Modal; does not dim (`DESIGN.md`) | Per dialog | – |
| Popup, popover, menu | `src/ui/` | – | – |
| Overlay | `registerOverlay` (`src/workbench/contributions.ts`) | Free | All |

Second OS windows today (`src-tauri/src/windows.rs:40`–`51`):

| Kind | Size | Minimum | Several at once |
| --- | --- | --- | --- |
| Settings | 980 × 720 | 900 × 700 | No |
| Comparison | 1100 × 720 | 640 × 360 | Yes |
| **Diff** | 1100 × 720 | 640 × 360 | Yes |
| **Editor** (an editor tab moved out) | 1100 × 720 | 640 × 360 | Yes |
| Deployment | 1400 × 900 | 800 × 500 | No |
| New Project | 860 × 620 | 720 × 480 | No |

Which can be several: `src/platform/auxWindow.ts:14`. One geometry is remembered per kind (`src-tauri/src/windows.rs:945`). New windows centre over the parent. Next and Previous Window step through all (`src-tauri/src/windows.rs:2829`).

**What this means for a review window**

- There is **no kind for a pull request window**. A new one needs a new `AuxKind`, on both sides (`src-tauri/src/windows.rs:923`, `src/platform/auxWindow.ts:11`).
- Cheaper: make it an editor kind and let it move to an Editor window, as an agent conversation does with "Open in New Window" (`agents.moveToNewWindow`, `src/features/agents/index.ts:602`).
- The task's page stays alive in both cases. Selection is **not** shared between OS windows today; that link must be made.
- No full-screen review surface was found.

---

## 3. The comments flow

"The comments flow" can mean three things in this code. The owner most likely means A, the one with `@Claude` in documents and code (**inferred**: it is the feature named Comments). B is where a finished task's comments must go.

| | A. Comments | B. Comments of a task | C. Line comments on an agent's diff |
| --- | --- | --- | --- |
| Path | `src/features/comments/` | `src/features/factory/shared/CommentCard.tsx`, `CommentThread.tsx`, `task/ThreadRow.tsx` | `src/features/agents/AgentDiffReview.tsx` |
| Where | Rendered Markdown, code editors, the editable side of a diff | Task page Activity; on lines in Changes; review page | The Changes tab of an agent session |
| Goes to | Claude in the agent session, or nobody | The team, Jira, or the pull request | The session's message box |
| Resolve | The person | The person; on a pull request also there | Sent or discarded, no thread |

### 3.1 A: Comments

**Anchors** (`src/features/comments/model.ts:63`): words or a block of a document; a pin on a diagram or picture; an area of it; lines of code with the text around them. When the text moves on: "The text this was on changed", "Move to new text" (`src/features/comments/ThreadCard.tsx`).

**What happens**

1. Select text or press the gutter "+". The box opens with "@Claude " typed (`src/features/comments/RenderedLayer.tsx:36`, `src/features/comments/codeEditor.tsx:31`).
2. With `@Claude` it goes to Claude. Without, it is a plain note, status `draft` (`src/features/comments/model.ts:91`).
3. Claude answers "beside the chat" first, `agents.askAside` (`src/features/comments/claude.ts:127`).
4. If a change is needed it goes into the session, `agents.enqueue` (`src/features/comments/claude.ts:99`).
5. Claude edits and replies in the thread (`comments.mcpReply`, `src/features/comments/index.ts:172`). The card shows "+N lines / −N lines · Show diff · Undo".
6. The person presses Resolve. Claude never does. Reopen brings it back.

**States** (`src/features/comments/model.ts:96`): `draft`, `sent`, `replied`, `resolved`.

**Wording** (`src/features/comments/CommentBox.tsx:132`, `ThreadCard.tsx`): "Starts with @Claude, so Claude answers here in a line or two…"; "Saved as a comment. Claude doesn't see it."; "Claude is answering on the side…"; "Sent to Claude · editing the file…"; "Resolved · …"; buttons Resolve, Reopen, Reply, Send to Claude.

**Sizes** (`src/features/comments/Comments.module.css`)

| Part | Value |
| --- | --- |
| Card under a line | At most 560 wide, padding 10 × 12, gap 8, `--bg-popup`, popup radius and shadow |
| Claude's message | 2 px left border in `--agent-claude` |
| Text field | 24 to 140 px high |
| Pin, plus, folded bubble | 24 px |

**Keys**: Enter sends, Shift+Enter new line, Escape cancels.

| Action | Title | Mac | Windows |
| --- | --- | --- | --- |
| `comments.add` | Comment… | ⌘⌥M | Ctrl+Alt+M |
| `comments.next` / `comments.previous` | Next / Previous Comment | ⌘⌥↓ / ⌘⌥↑ | Ctrl+Alt+Down / Up |
| `comments.toggleMode` | Comment Mode | C | C |
| `comments.showAll` | Show All Comments | – | – |
| `comments.sendDrafts` | Send Comment Drafts to Claude | – | – |

Paths: `src/features/comments/index.ts:103`–`172`. The tool window **Comments** is on the right (`src/features/comments/index.ts:78`): Open N, Resolved N, "Send N drafts to Claude", rows by file.

**Limits**

- Authors are only `user` and `claude` (`src/features/comments/model.ts:75`). No teammate, no factory role.
- Not on a read-only side: a deleted line, an older revision, or a teammate's version takes no comment (`src/features/comments/codeEditor.tsx`).
- It goes to an agent session, never to the factory's Builder.

### 3.2 B: Comments of a task

- One card for every source: Jira, pull request, team review (`src/features/factory/shared/CommentCard.tsx:41`, `model.rs:927`).
- Data per comment (`model.rs:927`): source, author, role, text, file and line, `blocking`, tag, thread status, state, replies, draft, liked.
- Thread status: Active, Pending, Resolved, Won't Fix, Closed (`src/features/factory/shared/comments.ts:196`).
- What the person writes posts at once, as them, with Undo. What an agent drafted waits: "Not posted yet", **Post on the Pull Request**, Edit First, Discard, Post and Resolve (`src/features/factory/shared/CommentThread.tsx:300`–`355`).
- Actions on a comment: "Reply on the Pull Request", "Reply in Jira", "Reply to the Reviewer" (`src/features/factory/shared/CommentCard.tsx:80`), "Send to the Team", Resolve, Like, Edit, Delete, "Open the Line in Changes", "Add as Criterion", "Make This a Linked Task", Copy Link (`src/features/factory/shared/comments.ts:387`–`429`).
- In Changes they stand under their line (`task/changesDiff.tsx`, `task/ChangesThread.tsx:125`).
- **A new comment on a line of Changes is not a thread.** "Ask the Team About This Line" writes `path:line:` into the task's message box and leaves the diff (`task/askLine.ts`).

### 3.3 Shared parts under all of them

| Part | Used by | Path |
| --- | --- | --- |
| Line inlays (a React card under a line) | Comments, Azure DevOps, GitHub, Changes, own notes | `src/workbench/review/lineInlays.tsx` |
| Review gutter ("+" and drag over lines) | Comments, agent diff, GitHub, plugins | `src/workbench/review/reviewGutter.ts` |
| Review thread, comment editor | GitHub, plugins, agent diff | `src/workbench/review/ReviewThread.tsx`, `CommentEditor.tsx` |
| Mentions | – | `src/workbench/review/mentions.ts` |

---

## 4. Pull requests today

| | GitHub | Azure DevOps | GitLab | Factory |
| --- | --- | --- | --- | --- |
| Code | `gh/` | `ado/` | None for merge requests; only CI files (`src/features/gitlab-ci/`) | `task/ReviewPage.tsx`, `engine/review.rs` |
| Backend | The `gh` program (`crates/ide-github/src/lib.rs`), `gh_api` (`crates/ide-host/src/ops/github.rs:88`) | `crates/ide-azure-devops/src/api.rs` | – | Through Azure DevOps only |
| List | Yes | Yes | – | Cards on the board |
| One pull request | Tab in the tool window, plus a timeline editor tab | Editor tab | – | Task tab |

### 4.1 GitHub

Tool window **Pull Requests**, left (`gh/index.ts:398`). It copies the IntelliJ one.

| Place | What it shows and does | Path |
| --- | --- | --- |
| List | Search, filters Open, Your pull requests, Assigned to you, Review requests | `gh/list/model.ts:35` |
| Details | Title, branches, commit picker, changed files with viewed marks, status, buttons | `gh/details/DetailsPanel.tsx:80` |
| Status | Checks, conflicts, required approvals, reviewers; re-request, remove | `gh/details/StatusSection.tsx:45` |
| Buttons | Request Review…, Submit Review…, Set Myself as Reviewer, Merge / Squash / Rebase, Post Pull Request, Close, Reopen | `gh/details/ReviewActions.tsx:32` |
| Submit Review popup | **Approve** (filled), **Request Changes**, **Comment**; not your own | `gh/details/SubmitReviewPopup.tsx:109` |
| Diff | Threads under lines; Start Review, Add Single Comment, Add Review Comment; next and previous comment; Submit Review in the toolbar; opening a file can mark it viewed | `gh/diff/reviewDiff.tsx`, `gh/diff/model.ts:226` |
| Timeline tab | Description, commits, comments, reviews, events, reactions, suggested changes that can be committed | `gh/timeline/TimelineEditor.tsx`, `gh/timeline/comments/SuggestedChange.tsx` |
| Review Mode | Threads in the ordinary editor when the branch is checked out | `gh/reviewMode/index.ts` |
| Create | Base and head, title, description, reviewers, assignees, labels, draft; pushes first | `gh/create/CreatePanel.tsx` |

Operations: `gh/data/operations.ts` (reviewers, close, reopen, ready, merge, delete branch, viewed, review, threads, comments, reactions, create).

**Fields** (`gh/api/types.ts`)

| Type | Fields |
| --- | --- |
| `GHPullRequest` | number, title, body, url, state (OPEN, CLOSED, MERGED), isDraft, author, createdAt, updatedAt, isReadByViewer, assignees, labels, reviewRequests, reviewThreads, reviews, reviewDecision, mergeable, base and head (name, commit, repository), viewerCan…, viewerDidAuthor |
| `GHPRMergeabilityState` | hasConflicts, ciJobs, canBeMerged, canBeRebased, isRestricted, requiredApprovingReviewsCount, checksState |
| `CodeReviewCIJob` | name, status (FAILED, PENDING, SKIPPED, SUCCESS), isRequired, detailsUrl |
| `GHPullRequestChangedFile` | path, viewerViewedState (VIEWED, UNVIEWED, DISMISSED) |
| `GHCommitFile` | filename, previousFilename, status, additions, deletions, patch |
| `GHPullRequestReviewThread` | isResolved, isOutdated, path, LINE or FILE, side, line, startLine, comments, viewerCanReply, viewerCanResolve |
| Reviewer state | APPROVED, CHANGES_REQUESTED, COMMENTED, NEEDS_REVIEW, RE_REQUESTED |

Buttons depend on the role: author, reviewer or guest (`gh/details/model.ts:91`). Line counts are read but not shown.

Missing: no one page for the pull request; tool window, diff tab and timeline tab are three places. No link to a factory task. No auto-merge was found.

### 4.2 Azure DevOps

Tool window **Azure DevOps Pull Requests**, left (`ado/index.ts:146`): scopes mine, review requested, active, completed (`src/bindings.ts:5648`). A row shows votes and tags Draft, Completed, Abandoned, Conflicts (`ado/toolwindow/PullRequestRow.tsx:50`).

**The pull request tab** (`ado/pr/PrTab.tsx:548`, kind `azureDevOps.pr`)

| Part | Content |
| --- | --- |
| Header | Number, state, Conflicts, branches, title, Open in Browser, Check Out, Refresh, **Vote** menu (`:151`, `:190`) |
| Overview | Description, Reviewers, Checks, Work items, Latest push (`:253`) |
| Threads | Active or All, by file, "Add a comment" on the whole pull request (`:442`, `:388`) |
| Files | Flat list A–Z with a letter and open-thread count. A click opens the diff in **another tab** (`:494`) |

Threads also show in the ordinary editor and in local diffs when the branch is checked out (`ado/review/editor.tsx`, `ado/review/diff.tsx`).

**Can do** (`crates/ide-host/src/ops/azure_devops.rs`): list, read, checks, threads, iterations, changes, work items, file at a commit, reply, set thread status, create a thread, vote, create with push, check out.

**Cannot do** (no function in `crates/ide-azure-devops/src/api.rs`): **complete (merge)**, set auto-complete, abandon or reactivate, edit title or description, add or remove reviewers, publish a draft, retry a policy. A new thread takes lines of the **new** version only (`AdoNewThread`, `src/bindings.ts`).

**Fields** (`src/bindings.ts:5499`–`5800`)

| Type | Fields |
| --- | --- |
| `AdoPrSummary` | id, title, author, sourceBranch, targetBranch, status (active, completed, abandoned), isDraft, mergeStatus, createdAt, closedAt, reviewers, labels, webUrl |
| `AdoPrDetails` | pr, description, sourceCommit, targetCommit, mergeCommit |
| `AdoReviewer` | identity, vote (10, 5, 0, −5, −10), isRequired, hasDeclined, isContainer |
| `AdoPolicyCheck` | name, kind, state, blocking, expired, buildId, approvals, completedAt |
| `AdoCheckState` | pending, running, succeeded, failed, notApplicable, error |
| `AdoIteration` | id, description, author, createdAt, source, target and common commit, reason. **One per push: the base for "since you last looked"** |
| `AdoPrChange` | path, originalPath, kind, changeTrackingId. **No line counts** |
| `AdoThread` | id, status, anchor (path, right, left), comments, system, dates, iterations, webUrl |
| `AdoComment` | id, parentId, author, content (Markdown), kind, dates, likedBy |

- Refresh: the tab has no timer. It reloads after a write or by Refresh (`ado/data/pullRequest.ts:150`).
- A draft pull request can be made by the backend, but the app always sends "not a draft" (`ado/cards/actions.ts:108`).
- Only dev.azure.com and visualstudio.com addresses are known (`crates/ide-azure-devops/src/remote.rs:27`).
- Sizes: page at most 1100 wide, side column 220 to 300, one column under 640 (`ado/pr/PrTab.module.css:43`, `:141`).

Missing in the tab: file tree, commits, code intelligence in its diff, viewed marks, line counts, compare of two pushes, writing on a line in the diff, merge, any link to the factory task.

### 4.3 The factory

**On the task's own pull request** (`PullRequest`, `model.rs:427`): provider, id, url, title, source, target, state (Open, Merged, Abandoned), approvals, rejections, required, checks (words), build (Running, Passed, Failed), buildUrl, threads (open count), candidate, pushed, mergeCommit, openedMs, checkedMs, repository. It has **no reviewer names and no description**.

**On a pull request under review** (`PullRequestReview`, `model.rs:580`): provider, id, url, title, author, description, source, target, commit, base, state, stage, ticket, ticketStatus, files, added, removed, findings, vote, sentMs, sentVote, reviewers, approvalsNeeded, build, workItem, threads, problem.

A finding (`ReviewFinding`, `model.rs:495`): path, line, text, tag (Must fix, Suggestion, Question), why, keep, own, edited, thread.

**The review page** (`task/ReviewPage.tsx`, sizes in `task/ReviewPage.module.css`)

| Part | Content |
| --- | --- |
| Header, 40 px | State chip 22 px, "PR N", title, worktree, More: "Open on the Pull Request", "Open Its Changes", "Run the Pre-review Again", "Stop Reviewing" (`:161`–`183`) |
| Main, at most 760 px | "Comments from the pre-review" with "N drafted, M to send", "Write a Comment" (`task/ReviewFindings.tsx:64`–`87`); "On the pull request" (`task/ReviewThreads.tsx:44`); Activity |
| Aside, 248 px | Status, Author, Reviewers "1 of 2", **To merge** (Build, Work item, Approvals, Comments), Jira, Branch, Into, Worktree, Changes (`task/ReviewAside.tsx`) |
| Send bar | Vote menu and "Send N Comments" or "Send Vote"; "A must fix is among them. Approve anyway?" (`task/ReviewFindings.tsx:459`–`491`) |
| Box | "The Reviewer, Here" or "Pull Request N" (`task/ReviewBox.tsx:98`) |

"To merge" words: Ready, 1 approval missing, Build failed, Build not done, No work item linked, N comments open (`task/review.ts:154`–`171`). A good base for the window's answer to "can this go?".

Missing: the diff (a finding opens it elsewhere, `task/ReviewFindings.tsx:172`); a new comment names its place by typing "src/Menu.cs:41" (`task/ReviewFindings.tsx:395`).

---

## 5. Seeing changes today

### 5.1 The diff viewer

`src/features/vcs/DiffEditor.tsx`. One engine for local changes, commits, pull requests and the factory. It is CodeMirror, with the editor's fonts, colours and languages.

| Toolbar item | Action | Mac | Windows |
| --- | --- | --- | --- |
| Next / Previous Difference | `diff.nextDifference` / `diff.prevDifference` | F7 / ⇧F7 | F7 / Shift+F7 |
| Compare Next / Previous File | `diff.nextFile` / `diff.prevFile` | ⌃⇧→ / ⌃⇧← | Alt+Shift+Right / Left |
| Go to Changed File, "n/m" | – | – | – |
| Jump to Source | `diff.jumpToSource` | F4, ⌘↓ | F4 |
| Collapse Unchanged Fragments | – | – | – |
| Swap Sides | `diff.swapSides` | – | – |
| Side-by-side / Unified Viewer | – | – | – |
| Diff Options | `diff.showSettings` | ⌘⇧D | Ctrl+Shift+D |
| Select Opposite Diff Pane | `diff.focusOppositePane` | ⌃⇧Tab | Ctrl+Shift+Tab |
| Accept Left / Right Side | `diff.applyLeftSide` / `diff.applyRightSide` | ⌃⌘→ / ⌃⌘← | Ctrl+Alt+R / A |

Actions: `src/features/vcs/compare.tsx:207`–`338`. Toolbar: `src/features/vcs/DiffEditor.tsx:3017`–`3179`. Options: whitespace policy, words or lines, soft wrap, align changes, synchronised scrolling, "Show Diff in Separate Window", "Show All Files in One Diff View" (`:2549`–`2812`).

**Code intelligence inside it**

| Feature | Working file side | Git revision side | Side given as plain text |
| --- | --- | --- | --- |
| Hover, go to declaration | Yes (`src/editor/lsp/index.ts:156`) | Yes, as a read-only revision document (`src/features/vcs/DiffEditor.tsx:488`) | No (**inferred**: it has no document, `src/features/vcs/DiffEditor.tsx:500`) |
| Find Usages | Yes, from the menu (`src/features/vcs/DiffEditor.tsx:2700`) | Yes, same condition | No (same) |
| Completion, parameter info | Where the side can be edited (`src/editor/lsp/index.ts:171`) | No | No |
| **Problems, inlay hints, intentions, rename** | **No** (`src/editor/lsp/index.ts:156`, compare `:95`) | No | No |
| Git blame | Yes | Yes | – (`src/features/vcs/DiffEditor.tsx:2688`) |

Which viewer gives which side:

| Viewer | Sides | So |
| --- | --- | --- |
| Changes of a task, two commits | Git revisions (`task/commit/FilesDiff.tsx:33`) | Navigation should work |
| Changes of a task, not finished yet | Text on the right (`task/commit/FilesDiff.tsx:42`) | None on the right |
| Changes to push | Revision and working file (`src/features/vcs/changesToPushModel.ts`) | The most there is |
| **Azure DevOps pull request** | Text on both sides (`ado/pr/open.ts:126`) | **None** |

In the unified viewer deleted lines have no Find Usages (`src/features/vcs/DiffEditor.tsx:2773`).

**Limits that touch a review window**

- A diff with review context **cannot be moved to a window of its own** (`src/features/vcs/diffPlacement.ts:32`).
- A diff with review context shows no picture diff unless it asks for it (`src/features/vcs/imageDiffInput.ts:9`). Changes of a task asks for it.
- F7 at the last difference says "Press again to go to the next file" (`src/features/vcs/DiffEditor.tsx:2195`). Keep that habit.
- Sizes: toolbar 40 px, title row of a pane 24, code line 22, narrow mode at 520 px (`src/features/vcs/DiffEditor.module.css:14`–`92`). Diff colours are tokens (`src/styles/tokens.css:172`, `:799`).

**It can be extended.** `registerDiffViewerProvider` gives gutters, inlays, toolbar items, settings, context menu items and a view in place of the text (`src/features/vcs/diffViewerProviders.ts`). Users: GitHub, Azure DevOps, agents, factory, own notes, rendered Markdown. A host can also unfold, reveal, map lines and list the differences. **This is the strongest base for the new window.**

Also there: picture diff (`src/features/vcs/ImageDiff.tsx`), three panes (`ThreePaneDiff.tsx`), merge editor (`MergeEditor.tsx`), rendered Markdown diff (`src/features/viewers/markdown/`).

### 5.2 All files in one scroll

`src/features/vcs/CombinedDiff.tsx`: one block per file under a sticky header; only blocks near the view are mounted. Used by Changes to push (`ChangesToPush.tsx:349`) and the agent's Changes tab (`src/features/agents/session/ChangesTab.tsx:1204`). It is the answer to many files. File header 42 px, gap 10, file list 240 wide (`src/features/vcs/CombinedDiff.tsx:93`, `:1379`).

Missing in it: Diff Options, line counts and a viewed mark in the file header (`src/features/vcs/CombinedDiff.tsx:578`, `:1086`). It is off by default for ordinary diffs (`src/features/vcs/allInOneDiff.ts:20`).

### 5.3 Changes of a factory task

`task/ChangesPage.tsx`, `task/commit/`, `task/changesDiff.tsx`.

- The commits with their files on the left, and Left out with a reason; the diff on the right (`task/commit/SheetChanges.tsx`, `SheetList.tsx`, `FilesDiff.tsx`).
- "Compare with": "Where it started" or "Try A" (`task/ChangesPage.tsx:314`). **This is a compare of rounds, built.**
- Work in progress: "Not finished. This is what the worktree holds so far…" (`:443`).
- A proposed change: "Nothing is changed until you answer." (`:173`).
- Coverage gutter, comment threads, ask gutter (`task/changesDiff.tsx:227`).

| Action | Title | Key |
| --- | --- | --- |
| `factory.task.changes` | Show What Changed | – |
| `factory.changes.askAboutLine` | Ask the Team About This Line | – |
| `factory.changes.toggleComments` / `toggleResolved` | Show or Hide (Resolved) Comments in the Changes | – |
| `factory.changes.toggleCoverage` | Show or Hide Coverage in the Changes | – |
| `factory.changes.groupByDirectory` | Group by Directory | – |
| `factory.changes.include` / `leaveOut` | Include the File in / Leave the File Out of the Commits | Space |
| `factory.changes.moveToTask` | Move the File to Its Own Task | – |
| `factory.changes.discard` | Discard the File | – |
| `factory.changes.notASecret` | Mark the File as Not a Secret | – |
| `factory.changes.editMessage` | Edit the Message of the Commit | F2 |

Paths: `task/activateChanges.ts:39`–`156`. Missing: viewed, unread since last look, approve, approve a part, send a part back, a thread on a line.

### 5.4 Changes to push

`src/features/vcs/ChangesToPush.tsx`, editor kind and action `vcs.changesToPush.show` "Show Changes to Push" (`src/features/vcs/index.ts:264`).

- Everything the branch would bring to `origin/main`, committed or not, in one scroll. File list left, by folder or by the project's layers (`docs/en/guide/agents.mdx`).
- Header: "N files · vs origin/main · N commits" (`:259`). Each file names its commit: made, planned, not committed yet, changed since (`:62`).
- Notes to yourself on lines, never pushed; "Send my notes to the agent" (`src/features/vcs/selfReview.tsx:155`, `ChangesToPush.tsx:250`).
- A mark on lines the agent changed after the pre-review (`src/features/vcs/selfReview.tsx:106`).
- **No push or approve button in it.**

### 5.5 Changes of an agent session

`src/features/agents/session/ChangesTab.tsx`, `src/features/agents/AgentDiffReview.tsx`.

- "Whole Task" or "Last Turn" (`:1080`), group by commit or directory (`:1185`).
- "Accept All Changes…" copies into the local checkout; "Undo Accept"; "Rollback All Changes…"; each for selected files (`:1094`–`1136`).
- Line comments queue up: "Send N comments", or discard (`:1148`–`1171`).
- Accept and rollback are by file, not by hunk.
- The gutter "+" works on both sides and over several lines (`src/features/agents/AgentDiffReview.tsx:514`).

### 5.6 Commit, push, log

| Item | What | Path |
| --- | --- | --- |
| Commit tool window, left | Changelists or staging, inclusion by file and by hunk, message, amend, checks, Commit, Commit and Push… | `src/features/vcs/CommitView.tsx`, `src/features/vcs/index.ts:197` |
| Checks before a commit | File names, large files, code analysis, TODO, Run Tests, line separators | `src/features/vcs/commitChecks.tsx:547`–`657` |
| A commit an agent prepared | A notice in the Commit window; the person commits or declines | `src/features/vcs/agentCommit.ts` |
| **Push dialog** "Push Commits" | Commits, files, target branch, Force Push, tags, several repositories. 800 × 500, min 420 × 340 (`src/features/vcs/remoteUi.tsx:535`). **It offers no pull request** | `src/features/vcs/remoteUi.tsx:957`, `:1514` |
| Push rejected | Merge, rebase, fetch and review | `src/features/vcs/remoteUi.tsx:1955` |
| Sort and Commit… | The Committer sorts the person's own changes | `src/features/vcs/SortCommit.tsx` |
| Git tool window, bottom | Log, branches, commit details, changed files; checks of a commit from GitHub | `src/features/vcs/GitLog.tsx`, `gh/LogCommitChecks.tsx` |
| Shelf, Stash | Lists with their diffs | `src/features/vcs/shelf.tsx`, `StashesPanel.tsx` |
| Compare branches | Files and commits between two branches | `src/features/vcs/CompareBranches.tsx` |
| Blame, history, history of a selection | `vcs.annotate`, `vcs.showHistory`, `vcs.showHistoryForSelection` | `src/features/vcs/actions.tsx:1201`, `:1383`, `:1407` |
| Local History | `vcs.localHistory` | `src/features/vcs/actions.tsx:1229` |

The factory's push does **not** go through the Push dialog; the host pushes (section 1.3).

### 5.7 Plugin diff review

`crates/ide-host/src/plugins/diff_review.rs`: a plugin can open a diff with threads and take Comment, Reply, SetResolved. A thread has a side, a first and last line, comments and rights (canReply, canResolve). At most 1000 comments and 1 MB; a comment at most 64 KB. UI: `src/features/vcs/InlineDiffReview.tsx`. It has no vote, no file state and no whole-review state. It is a neutral thread shape that works on both sides.

---

## 6. Checks and proof

| Item | What there is | Path |
| --- | --- | --- |
| Checks of a task | State NotRun, Running, Passed, Failed, NoRunner; the try it was run for; proof | `model.rs:60`, `:64`, `task/ChecksPage.tsx` |
| Run again | `factory.checks.rerun`, `factory.checks.rerunFailed`, `factory.checks.debug` | `task/checksActions.ts:120`–`162` |
| **Proof kinds** | Recording, Screenshot, Measurement, Log, Diff, Request, Transcript, File | `model.rs:94` |
| Proof page | Opens one proof in the task's tab, `factory.task.proof` | `task/ProofPage.tsx`, `task/activate.ts:282` |
| A result of another try | Counts as not run for this one | `task/places.ts` `checkState` |
| Flows | API flows that prove checks, with runs by step | `task/FlowsPage.tsx`, `task/flowActions.ts:204` |
| Coverage | On the lines of Changes; a pane; `run.coverage` | `task/changesDiff.tsx:136`, `task/CoveragePane.tsx`, `src/features/coverage/index.ts:40` |
| Test runs | Run tool window, `run.rerunFailed`, `unitTests.run`, export | `src/features/run/index.ts:793`, `:1361`, `:1400` |
| Problems | Tool window Problems | `src/features/code-insight/index.ts` |
| Run configurations | `run.run`, `run.debug`, `run.runContext` | `src/features/run/index.ts:991`–`1015` |
| CI on GitHub | Jobs in the details; tool window GitHub Actions with re-run | `gh/details/StatusSection.tsx:108`, `gh/index.ts:171`–`212` |
| CI on Azure | Policies and builds; a run page with stages, logs, retries | `ado/pr/PrTab.tsx:287`, `src/features/factory/azure/pages/` |
| Build of the task's pull request | One of three states with a link | `model.rs:462` |

**Before and after pictures.** A screenshot proof belongs to a check and a try (`task/places.ts` `pictureOf`). No built view that puts two tries' pictures side by side was found. The picture diff of the diff viewer could do it.

**The project's rule for evidence**

- `CLAUDE.md`, "Issues & PRs": every pull request carries evidence that a reviewer can accept without running everything again, from the final version of the branch.
- Template: "What and why", "How it was verified", "Review focus" (`.github/pull_request_template.md`).
- A workflow marks a pull request `needs-info` when "How it was verified" is empty, or when UI changed and there is no picture and no "No visible change" (`.agents/skills/pr/SKILL.md`, section 5).
- `verify` drives the app and takes `before.png` and `after.png` at the same state and size (`.agents/skills/verify/SKILL.md`).

| Change | Evidence asked for |
| --- | --- |
| Bug fix | A test that fails before and passes after, or steps |
| Visible UI | Before and after pictures, same state and size, each theme |
| Interaction | A recording or numbered pictures |
| Code intelligence, run, debug | The fixture and the output |
| Performance | Numbers before and after on one machine, and the same results |
| One platform only | Its CI job and a picture or log from a real machine |
| Settings, stored data | Starting from the previous version's data |
| Text, docs, refactor | The commands run, and "No visible change" |

The kinds of proof in the model map well to this table. **No code compares a change with this table and says what is missing.**

The body the factory writes for its pull request: goal, ticket, the checks with their proof (`engine/review.rs:265`). It does not follow the project's template as far as was read.

---

## 7. Related designs that exist

Read from files; no board was seen rendered. Names in boards are sample data.

| Design | Boards that touch review | What they decide | Built |
| --- | --- | --- | --- |
| `design/work-board` | `Review`, `ReviewSent`, `Changes`, `ChangesUnified`, `Task*`, `Merge`, `Commit*`, `FollowReviewer` (`design/work-board/canvas-source/boards-before-merge.mjs:59`) | Review page 760 + 248; four votes; nothing posted before Send; files 300 px beside the diff | Yes, `task/` |
| `design/software-factory` | `OneResult`, `OneDone`, `TaskPassed`, `OwnerException`, `Decision` | Only the Lead writes to the owner; looking never moves anything; proof and permission are two things (`design-requirements.md:23`) | Mostly |
| `design/agent-workbench` | `Review.dc.html` "Review the agent's work" | Commit, Commit and Push…, **Ask for Changes**; Whole Task / Last Turn / Step; a "Why" note under a change with "Show in conversation" (`design/agent-workbench/project/Review.dc.html:59`–`102`) | In part. The "Why" note was not found in code |
| `design/follow-and-handover` | `PageCommit`, `PagePush` | "Commit is always your button" (`design/follow-and-handover/project/Surfaces.dc.html:41`) | Yes |
| `design/claude-live-session` | `Main`, `Boundary`, `States` | The person presses Commit and Push; Decline (`design/claude-live-session/project/Boundary.dc.html:25`) | Yes |
| `design/chat-request-dock` | `Main`, `Cards`, `Reports`, `States` | Asks over the message box; "n of 4 reviewed", "Next file" (`design/chat-request-dock/project/Main.dc.html:404`); one PR card that updates in place | Asks and PR cards yes; the per-file progress was not checked |
| `design/recent-sessions` | `Main`, `SessionsWindow` | "Finished · 4 files changed, not committed", Review; news never covers code | Yes |
| `design/session-switcher` | `Ide.dc.html` | Merge back is a card, not a dialog | Yes, `src/features/agents/sessions/MergeBack.tsx` |
| `design/azure-view` | `Delivery`, `Tools`, `Pipeline`, and PR marks on many boards | A PR is an editor tab of its own kind (`../INTEGRATION.md:62`); gates with Approve… and Reject…; "Where it runs" in the PR | Delivery and Pipelines yes; "Where it runs" in the PR tab no |

**No board was found for the approval of a finished task before the push.** That is the open spot.

**Shared look.** Follow `../KIT.md` and `../BRIEF.md`: Inter and JetBrains Mono; 11, 12, 13, 15 px; code 13/22; rows 24; buttons 28, small 24; tool header 40; radius 4 for controls, 10 for islands; one filled button per page; no sparkle icon. Diff fills are in `design/work-board/canvas-source/src/css.mjs`.

**Contradictions to settle in this design**

| Question | Answers found |
| --- | --- |
| Where a PR opens | Tool window (GitHub), editor tab (Azure DevOps, `../INTEGRATION.md:62`), chat card, task tab |
| Who pushes | The person (`follow-and-handover`), one button for all (`chat-request-dock`), the host after a yes (factory) |
| Browser | "Nothing opens the system browser" (`../BRIEF.md:93`), yet "Open in Browser" exists (`ado/pr/PrTab.tsx:233`) |
| Saying no | Ask for Changes, Request Changes, Wait for the Author, Reject, Decline, Not now |

---

## 8. Words and actions

Catalog: `src/platform/locales/text/en.json`. Every new word goes there and into `zh.json`. "–" means no shortcut. "Not an action" means a button only, so it cannot be found by name or bound to a key.

| Word on screen | Id | Mac / Windows | Path |
| --- | --- | --- | --- |
| Approve (GitHub) | Not an action | – | `gh/details/SubmitReviewPopup.tsx` |
| Request Changes (GitHub) | Not an action | – | `gh/details/SubmitReviewPopup.tsx` |
| Submit Review… | `github.pullRequest.submitReview` | – | `gh/index.ts:328` |
| Vote; Approved, Approved with suggestions, Waiting for the author, Rejected | Not an action | – | `ado/pr/PrTab.tsx:151`, `ado/cards/model.ts:23` |
| Approve, Approve with Suggestions, Wait for the Author, Reject (factory) | Not an action | – | `task/review.ts:24` |
| Send Vote, Send N Comments | Not an action | – | `task/ReviewFindings.tsx:491` |
| Open Pull Request, Ask for Changes, Stop | Not an action; answers of a decision | – | `engine/decide.rs:428` |
| Keep | Not an action | – | `engine/decide.rs:303` |
| Show What It Changes | `factory.changes.proposal`, hidden | – | `task/activateChanges.ts:89` |
| Open Decision | `factory.task.decision` | – | `task/activate.ts:315` |
| Send to the Team | Not an action | – | `src/features/factory/shared/CommentThread.tsx:144` |
| Hand to Team | `factory.ticket.handOver` | – | `task/activate.ts:178` |
| Set Aside | Answer of a decision, and on the card | – | `engine/decide.rs:483` |
| Edit There / Back to Your Files | `factory.task.worktree` | – | `task/activate.ts:153` |
| Open the Merge | `factory.task.merge` | – | `task/activate.ts:255` |
| Review a Pull Request… | `factory.review.start` | – | `task/reviewActions.ts:13` |
| Commit… | `vcs.commit` | ⌘K / Ctrl+K | `src/features/vcs/actions.tsx:528` |
| Commit and Push… | `vcs.commitAndPush` | ⌘⌥K / Ctrl+Alt+K | `src/features/vcs/actions.tsx:553` |
| Push… | `vcs.push` | ⌘⇧K / Ctrl+Shift+K | `src/features/vcs/actions.tsx:643` |
| Show Changes to Push | `vcs.changesToPush.show` | – | `src/features/vcs/index.ts:264` |
| Show Diff | `vcs.showDiff` | ⌘D / Ctrl+D | `src/features/vcs/actions.tsx:981` |
| Show Diff in New Window | `vcs.showDiffInNewWindow` | – | `src/features/vcs/actions.tsx:1048` |
| Next / Previous Change | `vcs.nextChange` / `vcs.prevChange` | ⌃⌥⇧↓ ↑ / Ctrl+Alt+Shift+Down, Up | `src/features/vcs/actions.tsx:1127` |
| Rollback… | `vcs.rollback` | ⌘⌥Z / Ctrl+Alt+Z | `src/features/vcs/actions.tsx:922` |
| Create Pull Request… | `github.createPullRequest` | ⌘N / Alt+Insert, in its window | `gh/index.ts:127` |
| Commit, push, create PR | A card's button | – | `ado/cards/PrDraftCard.tsx:46` |
| View Pull Requests | `github.pullRequests` | – | `gh/index.ts:118` |
| View Azure DevOps Pull Requests | `azureDevOps.pullRequests` | – | `ado/index.ts:69` |
| Open Pull Request File Diff | `azureDevOps.pullRequest.openDiff` | – | `ado/pr/actions.ts:80` |
| Toggle viewed/not viewed state; Mark as Viewed | `github.pullRequest.toggleViewed` | ⌘⇧S / Ctrl+Shift+S | `gh/index.ts:336` |
| Add Review Comment | `github.pullRequest.diff.addComment` | – | `gh/diff/index.ts:38` |
| Next / Previous Comment (GitHub diff) | `github.pullRequest.diff.nextComment` / `previousComment` | – | `gh/diff/index.ts:55` |
| Refresh | `github.pullRequest.refresh`, `azureDevOps.pullRequests.refresh` | ⌘R / Ctrl+F5 | `gh/index.ts:264`, `ado/index.ts:78` |
| Check Out | Button; `github.pullRequest.checkoutBranch` | – | `ado/pr/PrTab.tsx:128`, `gh/index.ts:300` |
| Merge, Squash, Rebase | Not an action | – | `gh/details/ReviewActions.tsx` |
| Follow | `agents.toggleFollow` | ⌃⌥F / Alt+Shift+F11 | `src/platform/keymaps/` |

- **"Send to Builder" does not exist.** The word is "Send to the Team", or "Ask for Changes".
- **"Approve and Push" does not exist.** The answer today is "Open Pull Request".
- Three words for one meaning: Ask for Changes (factory), Request Changes (GitHub), Wait for the Author (Azure DevOps). Keep the code host's word when the vote goes there; use "Ask for Changes" towards the team.
- Taken keys to respect in a diff: F7, ⇧F7, F4, ⌘D, ⌘K, ⌘⇧K, ⌘⌥M, ⌘⌥↑↓, ⌘⇧S, Space in the commit list.

---

## 9. What the IntelliJ family does

**From memory, not from the code.** For expectations only.

| Thing | How it behaves |
| --- | --- |
| Pull Requests tool window | A list with quick filters; opening one shows details in the tool window: branch, commits, changed files, checks, reviewers |
| Timeline | An editor tab with description, commits, comments, events |
| Comments in the gutter | A "+" in the diff's gutter; threads under the line; resolve and reply there |
| Viewed | A mark per file in the tree; unread files are bold or dotted |
| Pending review | Comments collect until Submit; then Approve, Request Changes or Comment |
| Review mode in the editor | With the branch checked out, threads and changed lines show in the normal editor |
| Merge | Merge, squash or rebase in the details |
| Push dialog, ⌘⇧K | Commits left, files right, target branch, Force Push, checks before the push. A diff opens from the file list |
| Commit window | Inclusion by file and hunk, checks before the commit, Commit and Push… |

Habits to keep: F7 for the next difference, F4 to the source, ⌘D for a diff, one tree of files, double click opens.

---

## 10. Gaps and openings

### 10.1 What the code cannot do yet

| # | Need | Today | Kind |
| --- | --- | --- | --- |
| 1 | A window for a review | A review diff may not leave for a window (`src/features/vcs/diffPlacement.ts:32`). No `AuxKind`; no editor kind that holds task and pull request both (`src-tauri/src/windows.rs:923`) | IDE |
| 2 | Approve where the change is read | The question is a popover; opening the change closes it (`src/features/factory/shared/NeedsBadge.tsx:134`) | IDE |
| 3 | A thread on a line that goes to the Builder | Only text in the message box (`task/askLine.ts`) | IDE and engine |
| 4 | Send several line comments at once with "Ask for Changes" | One note for the whole task (`engine/decide.rs:429`) | Engine |
| 5 | Approve a part, send the rest back | The answer is for the whole try. Leaving files out of the commits is the nearest (`task/activateChanges.ts:101`) | Engine |
| 6 | Viewed marks, and "since you last looked" | GitHub only (`gh/data/operations.ts:140`). No store for the factory or Azure DevOps | Both |
| 7 | Approval of each push after the first | Later tries go out without asking (`engine/decide.rs:417`). A "stale approval" does not exist for the person's own yes | Decision for the owner |
| 8 | Merge, auto-complete, abandon, edit, reviewers in Azure DevOps | No function (`crates/ide-azure-devops/src/api.rs`) | Backend |
| 9 | Factory pull requests on GitHub or GitLab | Azure DevOps only (`docs/en/guide/software-factory/known-limits.mdx:61`) | Backend |
| 10 | Compare two pushes of a pull request | Iterations are read (`src/bindings.ts`), nothing shows them. Tries of a task can be compared (`task/ChangesPage.tsx:314`) | IDE |
| 11 | Native code in a teammate's change | The Azure DevOps diff is plain text: no hover, no navigation. A checked-out worktree or Git revisions would give it | IDE |
| 12 | Groups by meaning, risk, order to read | None. Nearest: commits by the Committer (`model.rs:1159`), layers in Changes to push | Agent and engine |
| 13 | Problems inside a diff | Not in any diff side (`src/editor/lsp/index.ts:156`) | IDE |
| 14 | "What did not change but should have" | None | Agent |
| 15 | Missing evidence, and asking for it | None (section 6) | Engine |
| 16 | Comments on a deleted line or an older version | Not in Comments; new Azure DevOps threads take the new side only | Both |
| 17 | People as authors in Comments | `user` and `claude` only (`src/features/comments/model.ts:75`) | IDE |
| 18 | Line counts in an Azure DevOps file list | Not in `AdoPrChange` | Backend, or count locally |
| 19 | Full diff of a big change with the decision | Text cut at 200 KB; the Changes view reads files itself | IDE |
| 20 | Vote and approve as actions with keys | Buttons only (section 8) | IDE |
| 21 | A queue of waiting reviews | Cards on the board and the "needs you" mark; no next and previous between them was found | IDE |
| 22 | Selection shared with the task's window | Not between OS windows | IDE |

### 10.2 What a design can lean on

| # | Opening | Path |
| --- | --- | --- |
| 1 | The approval gate is real: revision, proof, diff, a last check before the push. The window can be its face with no new rule | `engine/decide.rs:392`, `engine/review.rs:419` |
| 2 | One diff engine with code intelligence and an extension point | `src/features/vcs/diffViewerProviders.ts` |
| 3 | One scroll for many files, mounted only near the view | `src/features/vcs/CombinedDiff.tsx` |
| 4 | One thread card for Jira, pull request and team review, with drafts that wait | `src/features/factory/shared/CommentCard.tsx` |
| 5 | Tries and rounds, with what was asked, changed and checked again | `model.rs:813`, `:835` |
| 6 | Proof that the host recorded, by kind and by try | `model.rs:94` |
| 7 | "To merge" already words the answer to "can this go?" | `task/review.ts:154` |
| 8 | The Reviewer's findings with Must fix, Suggestion, Question, kept or dropped by the person | `task/ReviewFindings.tsx` |
| 9 | Commits sorted by concern: a first grouping by meaning | `task/commit/SheetList.tsx` |
| 10 | Pushes with new comments start a round by themselves; the window only has to show it | `engine/review.rs:505` |
| 11 | Delivery after the merge, in the same tab family | `src/features/factory/azure/DeliveryPage.tsx` |
| 12 | Marks on lines changed after the pre-review: a seed for "since you last looked" | `src/features/vcs/selfReview.tsx:62` |
| 13 | Several OS windows of one project share documents and language servers | `src-tauri/src/windows.rs:964` |

### 10.3 Questions for the owner

1. After the first yes, should each later push ask again? Today it does not.
2. Is the window an OS window, or a tab that can be moved out?
3. Should the merge be a button here? The factory's rule is that it never merges a pull request. The person pressing it is another matter, but it needs new backend work for Azure DevOps.
4. Does the window also serve plain agent sessions, which have no task and no checks?

---

## 11. Not verified

- Nothing was run. No screen was seen. What is "built" was read, not tried.
- That the owner means the factory's task by "task", and the feature Comments by "the comments flow". Both are inferred.
- Which Jira status a ticket is moved to when the pull request opens.
- Breakpoints inside a diff.
- Hover and navigation in a real task's diff. The sides are Git revisions, so it should work; it was not tried, above all for a worktree that is not the open project.
- Whether opening a second OS window keeps the focus, scroll and drafts of the task's page in every case.
- Whether a full-screen or queue surface exists under another name. The search was not exhaustive.
- Whether the factory's pull request text ever uses the repository's own template.
- Whether the installed app is the same as this branch.
- The rendered look of any design board, and how closely the built pages match.
- The IntelliJ table (section 9) is from memory.
