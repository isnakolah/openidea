# Test campaign: demanding users, by hand

For testers who are not the authors. You do not fix anything and change no file in the repository. Act like somebody who paid for this and uses it all day: impatient, exact, with a keyboard. "It works" is not enough; it must be quick to understand, and it must look like the picture.

## Two places to test

| | What | How | Tracks |
|---|---|---|---|
| **Browser** | the page with made-up data, one scene per artboard | `pnpm exec vite --port 5199 --strictPort` in the repository (one for all testers; ask the coordinator for the port), then `http://localhost:5199/?factory=<Scene>`; wait until `html` has `data-factory-scene="open"` | A-G, U |
| **Desktop app** | the real thing: WebKit, a real host, real Git, real agents | the `verify` skill (`pnpm dev:app`, `pnpm dev:status` for the port, Tauri MCP) on a **copy** of a fixture in your own scratch folder, made a Git repository with a few commits and branches | H, M, S, R |

**Never** open the owner's own projects or a factory that already exists: the new record format can't be opened by older apps. Never push anywhere: a second local folder made with `git init --bare` is the remote. No real tickets, hosts or people. Fake keys only, built by you, such as `sk_test_` + 24 letters.

Pictures: `scratch/shots2/`; which picture belongs to which scene is in `factory/INVENTORY.md`. The six pictures `all/all-*Narrow*.png` show no narrow window: use `narrow/` and `wide/`. What can't be as drawn is in `factory/PLAN.md`, section 6; don't report those.

**Every browser track, for every scene in it:** beside the picture at 1440 × 900 in the drawn theme → the other theme (developer console: `document.documentElement.dataset.theme = "dark"` or `"light"`) → 1100 and 900 wide, Lead window open and closed → once with the keyboard alone (Tab, arrows, Enter, Esc; can you see where you are? do you get back to where you were?) → every icon has a tooltip → the browser console has no error → nothing is cut in half, nothing overlaps, no row jumps when you point at it.

## Tracks in the browser

**A. The task page.** Scenes: `Task` `TaskLight` `TaskReword` `TaskTicket` `TaskTable` `TaskComment` `TaskHistory` `TaskHistoryJira` `TaskNarrow` `TaskNarrowDetails` `TicketNew` `TicketFollowed` `TaskBuilding` `TaskFailed` `TaskDone` `MotionTicket`
1. `Task`: read only the top for ten seconds and look away. What is this task for, where does it stand, what does it want from you? If you can't say it, that is a finding.
2. Ask for plainer words from the menu, then type your own wish, undo it, put the first wording back.
3. Open the ticket; expand the table; drag a column, then size one with the arrow keys; Reset Widths; Copy and paste it into a text editor; Esc. Focus must be on the expand button again.
4. Open every criterion. In `TaskFailed`, find out from the page alone what failed and who works on it now.
5. Activity: each tab, the filter with two kinds, oldest first, Show Everything. Long comment open and shut: does the text stay where you read?
6. Answer the question on the page. Then find your answer again in History.
7. `TicketFollowed`: take the branch off with ×, Undo. Stop Following, Undo.
8. 900 px: no word in the header is squeezed to a letter; More and Details can be reached; Details opens over the page, Esc shuts it.
9. Open the task from: a card, a link to the ticket, Search Everywhere, the Lead window. Always the same tab, never a second one.

**B. The chat of a task.** Scenes: `TaskChat` `TaskChatWriting` `TaskChatAnswer` `TaskChatJira` `MotionChat` `MotionAttach`
1. Attach a comment, look where your words will go, take it off with Esc, attach again, send.
2. Send to Jira, press Undo in the notice within 12 seconds. Send again and let it stay.
3. Close the answer: where did it go? Leave the page while the Lead writes and come back.
4. Type a long text, go to another task, come back: is it still there? Try your other send key (Settings).
5. Two empty lines, only spaces, 3,000 characters, a pasted picture, `@` and half a name.

**C. Board, Lead window, notices.** Scenes: `FactoryBoard` `MotionBoard` `MotionHand` `MotionStory` `MotionAsk` `MotionLead` `CommitAsk` `Notice` `NoticeWarn` `NoticeError` `NoticeLight` `NoticeNarrow`
1. Every card has its Jira key or `#n`; look for `#` before a key, a key twice, "CRT-733 and CRT-733".
2. Narrow the window slowly from 1440 to 860: the counters become numbers, nothing wraps to a second line.
3. Set a card aside: the notice stands where the path was. Undo. Let one leave by itself (8 s, with Undo 12 s; pointer on it stops the clock). A warning must still be there after a minute.
4. Three notices: step through them with "1 of 3", dismiss one, the others are still there.
5. Drag a card, move one with ⌥↑, filter, search for a key and for a number.

**D. The Factory view.** Scenes: the 20 `Factory…` scenes, `MotionHealth` `MotionHealthAsk` `CommitTeam` `CommitRules` `CommitHealth`
1. `Factory`: ten seconds, then tell what needs you. Open one suggestion: do you believe it? Accept it, look at every number that must change, Undo.
2. Ten rules: find the one about guests. Change its words, save, undo. Ask the Lead for shorter summaries, compare old and new, accept, undo, refuse.
3. Limits: which part does the IDE take, which the project? Change one, type nonsense, type more than the machine has, Esc, Save, Undo. `FactoryFull`: what waits, and what can you do about it?
4. Team: change a model and a limit at once, save, undo. Committer: add a file pattern with a mistake in it.
5. Access: take one back, Undo.
6. All eight sections with arrow keys at 1440 and 900. Press old doors: "Limits" in the status bar, "Open Health" in the Lead window, Search Everywhere › team.

**E. Changes and the Committer.** Scenes: `CommitTask` `CommitLeft` `CommitLeftLight` `CommitWork` `CommitClean` `CommitSecret` `CommitOwn` `CommitOwnPlan`
1. From `CommitTask`, find out in two clicks what stays out and why.
2. Take a file in, out again, make it its own task, discard one; Undo each. Can you discard your own edit? You must not.
3. Edit a message with F2; empty it; Esc.
4. `CommitLeftLight`, `CommitSecret`: search the page and the page source (developer tools) for the key. Only its first four characters may be anywhere.
5. `CommitOwnPlan`: move a file to the other commit, change both messages, create, undo. Narrow the tool window to its least width.

**F. Run and Build.** Scenes: `RunBoard` `RunTask` `RunTaskLight` `RunPlaces` `RunNarrow` `RunOpen` `RunOpenLight` `RunTaken` `RunWaits` `BuildRunning` `BuildFailed` `BuildFailedLight` `MotionRun`
1. In each: where would Run start, and what is running already? Say it before you point at anything, then check with the tooltips.
2. Keep one place, change tabs, follow the tab again.
3. Run list by keyboard: find a run, open its menu, take it over, hand it back, stop all of yours. Agents' runs must still be there.
4. Resize 1440 → 480: which thing goes first? The branch; never a button.

**G. Setup.** Scenes: the 15 `Setup…` scenes
1. `SetupFind` to a running board with the keyboard alone. How many times did you have to think?
2. `SetupReading`: correct a card while it still reads, take one off, Stop, Go On. Are your corrections still there?
3. `SetupReady`: before you press Start, say what will happen to your own branches. If the page left you unsure, that is a finding.
4. `SetupTool`, `SetupFailing`, `SetupNothing`, `SetupNoGit`, `SetupRemote`: do the one thing it asks.
5. Undo the start.

## Tracks in the desktop app

**H1. A busy factory (heavy; one tester, two to three hours).** A copy of `fixtures/ts-app` or `fixtures/java-multimodule` as a Git repository with a bare remote. Make it a factory. Give the Lead a goal that makes at least six tasks. With several agents at work at the same time:
- move around without pause: board, two task pages, Changes, Checks, Browser, Run in a worktree, the editor;
- answer one question late, one twice from two places, one with your own words;
- set a task aside while its Builder works; put it back; take a finished one back;
- take over a run of the Tester, and see that no agent stops it; hand it back;
- set memory to a limit that is reached: agents wait, your own start waits first in line, Start Now;
- pause the team, quit the app in the middle, start again, resume; once with `kill -9` of the app while the Committer sorts: afterwards no file of the worktree may be missing (compare a copy you made before);
- edit a file in a task's worktree by hand while its Builder works: your edit must not be in any commit and must still be in the folder;
- lay a fake key in a file, a big file and `tmp/x` into a worktree before a hand-over; afterwards `git log --all -p` and `git rev-list --objects --all` in the repository must not have the key;
- a pre-commit hook that fails, then one that formats;
- write down the tokens the Usage page counts for the Lead after an hour, and how often it wrote an overview.
Check all along: numbers on cards, in the Lead window and in Health agree; nobody waits without a reason said; the window never freezes.

**H2. Tickets arrive.** Only if a test Jira is given to you; else with the samples. Priority, assignee and status change outside; a comment comes; the ticket is given to somebody else; the ticket is deleted; Jira is not reachable for ten minutes. The page must say what it knows and how old it is.

**S. Setup for real.** On copies: a project with four branches, uncommitted files and a worktree; one that is not in Git with `bin/`, `obj/`, `.env`; one whose tests fail; one in a folder with spaces; one with 20,000 commits. Compare `git status`, `git branch` and the file list before, after the start and after its undo: only `.openidea/factory` may differ, and after the undo nothing. Then over SSH to a real `openidea-server`, if a test host is given to you.

**R. Run and Build for real.** `fixtures/ts-app`, `aspnet-app`, `spring-app`, `rust-app`.
1. Each runs, debugs, stops and tests as before **without** a factory. This matters most: it touches everybody.
2. With a factory: the same configuration in the project and in two worktrees at once, each on its own port, each stopped alone.
3. Agents' runs: started through a run configuration, through a command, and by a plain shell command. Which ones does the title bar know? Write down the third.
4. Build fails in one worktree: the red mark is there only while that place is shown.
5. After a restart: what still runs, is it still named right?

**M. Motion (WebKit).** The scenes open only in a browser, so take all `Motion…` scenes in **Safari** (the same engine as the desktop app), then the same moments in the real desktop app on the board of H1. The app counts; Safari only finds things sooner.
- Does each movement say where the thing came from or went? Turn it off in your head: is anything lost? If not, is it in the way?
- Click and type *during* a movement: nothing may wait, nothing may be missed.
- Look for: blurred text after a movement, a jump at its end, a flash of the old place, a shadow left behind, double cards, a scroll position that moved, a list of 200 rows that stutters.
- Do two things quickly one after the other; leave the page in the middle.
- System setting "Reduce motion", then the IDE's own: nothing moves any more.
- Opening the Lead window must not move the board's cards about. Typing never moves anything.

**U. Would you like it? (a designer's eye; browser and app).** No checklist, but ten tasks with a clock: what needs me now? · what did the team do today? · why is this task stuck? · make it cheaper · stop everything · what goes into the commit? · is it safe to go home? · tell Jira something · correct the Lead · undo what I just did. For each: seconds, clicks, where you stopped to think, what you expected instead, and **one better way**, with the page it should be on. Also: words you did not understand; two words for one thing; anything that shouts without need; anything important that whispers.

## Report

One file for each track, `factory/reports/test-<track>.md`, started with: what was tested (scenes, widths, themes), what was not and why.

**Bug**: number · severity (*blocks*: data lost, secret shown, can't go on; *wrong*: false information or a broken control; *rough*: looks or reads wrong) · scene or place, theme, width · steps · expected, with the picture's path · actual, with your own picture · happens always or how often.

**Suggestion**: what · why it helps, from what you saw yourself, not from taste · where.

A finding needs steps that somebody else can repeat. Do not report a thing twice, do not guess the cause, do not praise. If a track had no findings, say what you tried that could have failed.

Order: R1, A, E, H1 first (most risk), then B, C, D, F, G, then S, M, U. Several testers can share the browser tracks; H1, S, R and M take one desktop app each, so one after the other on one machine.

## Track added 23 Dec: updating an existing factory (the person's order)
- On a COPY of a real record only (never the original, never print its content; steps in `reports/46-migration.md`, "For the testers"): open it with the new build; counts of tasks, comments, links and questions equal before and after; every task opens; board, task page, Health, limits, team (one Committer added), access, sources all show; "Undo the Start…" is off with its reason; the one-time notice shows once; Jira tickets and pull request links are still there; a task that was building goes on; a worktree with uncommitted work keeps it.
- With the sample scene `FactoryUpgraded` in both themes and at 1440/1100/900.
- A layout and keymap saved by the previous version: the Factory view opens where Health/Work used to be, old shortcuts still work.
