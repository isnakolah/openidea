# Follow, for the factory: the design

Canvas: the proposal canvas (115 boards, 19 of them new). No repository file was changed.

**In one sentence:** following is one tab to look into, one line under your own work, and one key. It never moves your window.

## 1. The boards

All are clickable, and every board opens the whole prototype. The content is the canvas's example world.

**Follow: how it works**
- [FollowModel](Work board canvas, board FollowModel): the model on one sheet, with what moves, what never moves, and the keys
- [FollowStart](Work board canvas, board FollowStart): where following starts
- [FollowTeam](Work board canvas, board FollowTeam): Everyone, the whole team in rows

**Follow a task**
- [FollowEdit](Work board canvas, board FollowEdit): the Builder writes
- [FollowEditLight](Work board canvas, board FollowEditLight): the same in Islands Light
- [FollowRun](Work board canvas, board FollowRun): a command, its output, a hidden key, taking the run over
- [FollowTests](Work board canvas, board FollowTests): tests, counts first
- [FollowBehind](Work board canvas, board FollowBehind): you look closer, 3 steps are new, Catch Up
- [FollowBeside](Work board canvas, board FollowBeside): your own file, with the line and the look

**The task goes on to the next member**
- [FollowCommitter](Work board canvas, board FollowCommitter): what goes in, what stays out
- [FollowTester](Work board canvas, board FollowTester): the Tester's browser page, Islands Light
- [FollowReviewer](Work board canvas, board FollowReviewer): the diff it reads and its note

**Step in, and look back**
- [FollowAsks](Work board canvas, board FollowAsks): a question, answered in place
- [FollowHeld](Work board canvas, board FollowHeld): you wrote to the Builder and stopped it
- [FollowAway](Work board canvas, board FollowAway): back after 25 minutes or a restart, Islands Light

**When it does not go on**
- [FollowWaits](Work board canvas, board FollowWaits): waits at a limit
- [FollowFailed](Work board canvas, board FollowFailed): its model is not allowed
- [FollowNobody](Work board canvas, board FollowNobody): nobody works, Islands Light
- [FollowNarrow](Work board canvas, board FollowNarrow): a 900 px window

19 boards is one more than the 12 to 18 asked for.

**What changed on the older boards.** They come from the same build, so they also show the new entry points: the follow icon on a card under the mouse and in the task head, Follow in the card and task menus, and "4 tasks" in the status bar opening Everyone. The card menu now names the Jira key where a task has one. I also fixed an older fault in `TaskNarrow` and `TaskNarrowDetails`: the More button was outside the narrow task head. The Checks view gives way there; it is still in the details.

## 2. What exists today, and where it is weak

| What | Where | Weakness |
| --- | --- | --- |
| Follow mode of the agent chat: steps, pacing, a line | `src/features/agents/follow/` (`steps.ts`, `pacer.ts`, `controller.ts`, `StepLine.tsx`) | Good parts, but it moves your editors and tool windows, and it leaves factory tasks out |
| Follow button beside a member in the task's activity | `src/features/factory/task/Activity.tsx` | **A bug, found by reading and not by running it:** it calls `agents.followSession`, but `follow/model.ts:163` filters out every task with `factory`, unless a Live view is on screen. So the press does nothing |
| Live view on the task page | `src/features/factory/task/TaskPage.tsx`, `src/features/agents/live/` | One step of one session. It does not say who works, and the session changes silently at a hand-over |
| Who can be watched | `liveOf` in `src/features/factory/place/views.ts` | Builder and Tester only. Not the Reviewer, Committer, Designer or Lead |
| All Live | `src/features/factory/place/AllLive.tsx` | A wall of tiles, hidden under More Pages |
| What a member does, in words | `renew()` in `crates/ide-factory/src/engine.rs:505` | The raw name of a tool, for example `board_built` |
| Stopping one member | `HoldMember`, `crates/ide-factory/src/engine/team.rs` | Works, but only the browser view offers it |
| Names | `src/platform/locales/text/en.json` | "Watch It Live", "All Live", "Watch the Product Run" and "Follow Session" for one idea. "Following" also means a Jira ticket the team does not have |
| Icon | several | The eye means follow, In review, the Reviewer, and "the Lead sees your screen" |

## 3. The model

- **The tab.** One Follow tab. At the top: Everyone, then the faces with their tasks. In the middle: the present step. At the right: the list of steps. At the foot: back, forward, "Step n of m", and Live or "3 new, Catch Up".
- **The line.** Leave the tab and a 32 px line stays under your own work: who, which task, what it does, how long, what is new. Take a Look opens it upwards; Stop Following ends it.
- **The key.** ⌃⌥F follows, comes back, and goes away again.
- **You follow a task, not a member.** At a hand-over you go with the task, and one quiet line says so. The Lead has its own entry, because it works on the whole board.
- **Two states only:** Live and Behind.

**Rejected: a window mode**, where your editor, run list, browser and place move with the member. It is closest to today's chat follow. It fails here for three reasons:
1. The place in the title bar comes from the active tab (`src/features/factory/place/workPlaces.ts`). Following would change what Run, Git and breakpoints act on while you think about something else.
2. Files in a task's worktree are read-only for you, so your editor would keep turning read-only.
3. Several members work at once and would compete for one editor.

The chat's own follow mode stays as it is. There, one agent works in your place, and moving along makes sense.

## 4. The questions, answered

**Entry points**

| From | How |
| --- | --- |
| Card on the board | Icon under the mouse, and the card menu |
| Team strip | Press a face |
| Task page | Icon in the head; beside "Builder is writing"; on a hand-over in Activity, which leads to that moment. In a narrow head it is in the More menu |
| Lead window | The same icon on a task it names |
| Run list | The same icon on a member's run |
| Notice | "Follow" where the notice is about work in progress |
| Search Everywhere | "Follow CRT-733", "Follow Everyone" |
| Status bar | "4 tasks" opens Everyone |
| Keyboard | ⌃⌥F |

One name, **Follow**, and one new icon, a viewfinder.

Working in the prototype: the card and its menu, the task head and its menu, beside "Builder is writing", the status bar and ⌃⌥F. **Not drawn, only described:** the team strip, a hand-over in Activity, the run list, a notice, Search Everywhere.

**What moves, and what never does**
- Moves by itself: the picture in the Follow tab while it is Live, the text of the line, and the member shown after a hand-over.
- Never moves: your tabs, caret, focus, scroll position, tool windows, place, runs, breakpoints, Git view and browser.

**How I see that I follow.** In the tab: face, task and worktree in its head, and Live or Behind at its foot. Elsewhere: the line.

**Not being dragged around**
- Scrolling, selecting, pressing a step, Space, or leaving the tab holds the picture. New steps are counted.
- Catch Up or End goes back to Live.
- Your unsaved edits are never touched. The tab shows the member's copy, not your editor.
- If the member writes a file you have open, your editor does not change. The line says the file is being changed in the task's worktree. *This sentence is not drawn.*

**What I see while a member works**

| Member | Shown |
| --- | --- |
| Builder | File and lines, the diff as it grows, the reason in its own words, commands with output, builds, tests with counts first, what is next |
| Committer | What goes in, what stays out and why. It has no session to stream, so this is its result, not a live picture |
| Tester | Its page as a picture with a time, and the criterion it checks |
| Reviewer | The diff it reads, and its notes on the lines |
| Lead | What it reads, decides and hands out |

Always there: time, tokens and criteria met.

**Pace.** Live, but a step stays at least 1.5 to 2 seconds. Edits to one file within a short time are one step ("3 edits in 40 s"). Output is drawn at most 4 times a second. Reading a file opens no page. A skipped step is still in the list. There is no pace menu.

**The team at a glance.** Everyone is rows, not tiles: first who needs you, then who works, then who waits and for what. 0 is Everyone and 1 to 9 are the members.

**Stepping in**

| Action | Control |
| --- | --- |
| Say something | Icon, or M. It is read at the next step, and then marked Read |
| Answer a question | In the picture, above the change it is about |
| Stop, and hand back | Icon, or ⌃⌥P. Stops at the next step |
| Take over its run or page | Hand icon on that step |
| Changes so far | Icon |
| Undo a decision | Undo icon on its line in the list |
| Set the task aside, give it to another Builder, edit there | More menu |

**Looking back.** The list and the footer step through everything, also after the task is done. "While you were away" is made from the steps, without asking a model.

**Steps and Activity.** Activity says what happened to the task: it is short, kept and shared. Steps say what was done minute by minute. Nothing is copied between them; a hand-over in Activity links to its step.

**Edge cases**

| Case | Answer |
| --- | --- |
| Hands over | You go with the task, one line says so |
| Finishes | The line says done and goes after a look |
| Model not allowed | Said once, not tried again, with the next allowed model as a button |
| Paused, or at a limit | For what, how long, and the way around it. The picture stays on the last step |
| Works in a worktree | The Follow tab's place is that worktree, only while that tab is in front. Everyone and the Lead show the project. Your own runs, breakpoints and Git view are as you left them when you go back |
| Two windows | Each follows on its own. An answer or a stop applies in both. *Not drawn* |
| Remote host | The same view. Steps are joined at the host, so a slow line carries less. *Not drawn* |
| A secret | Hidden, with a lock icon. Today nothing hides it: see build item 4 |
| Huge output | The end is shown; "212 earlier lines" opens the console |
| Idle for minutes | The time since the last step keeps counting. The host calls a member silent only after 45 minutes (90 in a tool), so the line should say "quiet for 6 min" earlier. *Not drawn* |
| Reduced motion | Steps change without movement |
| 900 px | The step list goes behind an icon |
| Keyboard only | Every action has a key or a tab stop; Escape goes back to where you were |
| Both themes | Drawn in both |
| Chinese | Labels are short and names may be cut with an ellipsis. *Not drawn in Chinese* |
| Nobody works | What starts next, or a look back |
| After a restart | What you followed is kept and the line comes back as Behind. No tab opens by itself |

## 5. What the newer parts forced me to change

- **Worktrees and the place in the title bar** ruled out a window mode.
- **The Committer** has no session, so "watch a session" could not be the model. A task's steps could.
- **Runs by place, with Take Over**, gave the hand icon. Follow uses the same one.
- **Decisions as one quiet line with Undo** are used as they are in the step list.
- **Limits and hold reasons** made waiting a state of its own, with a reason and a way around it.
- **Restricted models** needed a state that is said once.
- **Read-only worktree files** mean the Follow tab offers Edit There instead of an editor.

## 6. What was missed, as an ordered build list

S = one place in the code. M = several places, or host and window. L = a part of its own. These are sizes, not times.

| # | What | Size |
| --- | --- | --- |
| 1 | Follow button does nothing for factory members: fix it, with a test | S |
| 2 | Activity in plain words instead of tool names | S |
| 3 | Every role can be followed, the Lead and Reviewer too | S–M |
| 4 | Hide secrets in output and diffs before they are shown | M |
| 5 | A step log per task, kept across sessions and hand-overs, with the member on each step | L |
| 6 | A joined and paced step stream from the host, also for remote | M |
| 7 | The Follow tab, line and look. Uses today's `steps.ts` and `StepBody.tsx` | L |
| 8 | The rule for the Follow tab's place | S |
| 9 | One name and one icon. "Watch It Live", All Live and the task's Live view go | S–M |
| 10 | Stop, hand back, and a message with a Read mark, from Follow | S–M |
| 11 | Why a member waits, from the host's hold reasons | S |
| 12 | "Next", from the agent's plan | S |
| 13 | A model that is not allowed: said once, with the next one | S–M |
| 14 | What the Committer decided, as a step | M |
| 15 | Undo a decision from the step list | M |
| 16 | What is followed, and what is new, kept per window | S |

Items 1 and 2 help today, without the rest. Item 4 should come before 7, because Follow puts output in view more often. Item 5 carries the hand-over, looking back and "While you were away".

**Must not be built:** tabs that open by themselves, moved focus or place, a wall of live tiles, a pace menu, video replay, a second chat, sounds, text drawn token by token, steps copied into Activity.

## 7. Questions for the person

| Question | Recommended |
| --- | --- |
| Do "Watch It Live", All Live and the task's Live view go when Follow arrives? | Yes. Two ways to do one thing is today's problem |
| May the Jira meaning of "Following" become "Watching"? | Yes, so that Follow means one thing |
| May the Follow tab change the place in the title bar while it is in front? | Yes, as every other tab of a task does |
| How long are steps kept after a task is done? | As long as the task's worktree, and Activity for good |
| When a followed task is done, go on to that member's next task? | No. The line ends and you choose |

## 8. How it was checked

- A scripted walk through the follow boards passed every step, with no page errors. The canvas's older walks have no failures; they ran before the last small change to the narrow task head, and the one for the task page ran again after it.
- All 115 boards render without a reported problem. I looked at every follow board, and at both narrow task boards after the fix.
- All 116 files on the canvas are identical to the local build (SHA-256).
- The two open comment threads were left alone.
- The links use the form the canvas type documents. I did not click them.
- This is a prototype. Nothing was measured in the app: pace, stream load and remote behaviour are proposals.
