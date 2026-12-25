# 44 docs

Nothing was run: no build, no `mint`, no link checker, no formatter. Links and headings were compared by eye.

## Files

Under `docs/`, each in `en/` and `zh/` with the same sections:

- Rewritten or extended: `guide/software-factory/{index,start,board,decisions,limits,recovery,known-limits}.mdx`
- New section "Run in several places": `guide/run.mdx`. New section "Build in the title bar": `guide/build-tools.mdx`
- New page: `guide/software-factory/updating.mdx`
- `docs.json`: one entry per language, `…/software-factory/updating`, between `recovery` and `known-limits`. Nothing else in the navigation changed.
- The Chinese factory pages now use the app's words (负责人, 构建者, 测试者, 提交员, 智能体, 工作树, 限制, 撤消). The English role names stand once in brackets on `index`.

No screenshots. Examples are `orders`, `CRT-…`, `build.example.test`.

## Second round: corrected from reports 46, 35, 32 and 45

en and zh say the same in each. Still nothing run.

- **46, `updating.mdx`**, now written from the report instead of the brief:
  - A copy that can't be written: a message in place of the board (was: the board can be read).
  - The second copy's name, `factory.format1-2.sqlite3`. The notice in its own words, with **What Is New**. A turned-off factory is updated when it is turned on.
  - On a server: SSH, WSL and Docker are updated by OpenIDEA, only a paired server by hand. An older paired server works on; a server older than the record refuses and writes nothing.
  - Jira: read from `.openidea/workflow.toml` as before. No fallback is mentioned.
  - Added: Committer-1, no Start Now on starts that already waited, no overview or commits on older tasks, rules without a name.
- **46, `recovery.mdx`, "Going back to an older OpenIDEA":** copy, don't rename; take the newest copy; the older version refuses the updated record; it may list the factory's own files as edited by hand; a new copy is made when the project is opened in the newer version again.
- **35, `vcs.mdx`:** the sentence about checks is the one from the report.
- **32:** "Enable Factory" stood nowhere in the guide. `start.mdx`, "A new project": the points about merging cards, "Not sure" and adding a folder are gone; what `Review.tsx` and `SetupTab.tsx` show is there instead. `recovery.mdx`: Start Over reads the project again and shows the plan on Work.
- **45, `board.mdx`:** tags are checked, the window title names the worktree's branch, and the project tree, the Commit window, rolling back lines and the diff editor's arrows ask.
- **42:** its report exists now and asks for nothing in the guide.

The going-back steps were never tried by anybody; 46's part B for the testers covers them.

## Last pass: report 46's closing round, and the button's name

en and zh, nothing run.

- **`updating.mdx`, the copy can't be written:** folder and the system's reason, nothing was changed, files open as usual, **Try Again**.
- **New section "Work under way":** what a task keeps, the cut-off start, a paused factory, the new session, and plainly that what an agent had not saved since its last step is lost.
- **The advice is to update when nobody is at work or just after a new step, not to pause.** Report 46 doesn't say that pausing saves anything, and `runner.rs` `pause` / `end_turns` only ends the turns (after 20 seconds at most by cancelling); it does not ask for a step to be saved. The host's own sentence on Pause, "Members stop at the end of their step. What they have done is saved." (`engine.rs` `pause`), promises more than that. For its owner to look at.
- **New section "Copies for reviewing pull requests":** moved or removed, kept with changes, kept when it can't be told apart.
- **`vcs.mdx`:** the sentence from report 35 names the button **Create 3 Commits** / **创建 3 个提交**, as an example, like the step above it.
- **`board.mdx` "Pause" and `recovery.mdx` "Turn the factory off"** no longer say that pausing saves running work, for the same reason.

## Checklist lines not done

None.

## `guide/vcs.mdx` (en and zh), assigned later

- New section "Sort and commit" before "Partial commits", and a paragraph on Git following the title bar's folder under "Get a repository". `board.mdx` is shorter there and links to it.
- Checked against reports 35 and 45 and `sortCommitStore.ts`. The code added three things: with no file checked it takes all files; Undo also ends when another commit follows; the commit checks other than Git hooks are not run. Report 35 confirms the last.
- Corrected in `board.mdx`: a checkout on no branch does not turn the button off. Sorting then fails with the reason.

## For the integrator

1. `guide/vcs.mdx` is done, nothing to add.
2. **Old button name still in the code:** `src/features/factory/board/Plan.tsx:38` and `board/Lead.tsx:156` said "Set Up a Software Factory…". Their owners are correcting it.
3. Run the formatter on the changed `.mdx` files: table columns are not aligned everywhere, mostly in Chinese.
4. Check anchors in the built site. Least sure: headings with a comma ("Write to the team, or in Jira"), Chinese headings, and links to `/software-factory#…` (the index page).
5. `guide/software-factory/{server,design,command-line}.mdx` are not mine and were only searched, not re-read against the app.

## Claims not verified in the code

From reports or briefs only:

- The order of reading, the copy of the main branch and its removal; the Jira project filter; 60 days for old branches.
- What the Committer leaves out and its limits (1 MB default, 32 MB snapshot, first four characters); which hooks run; that Leave Out is refused when a file is needed is not mentioned in the guide.
- Undo of a hand-over: the list of what ends it.
- Pushing by members and what gets around it, Git 2.31.
- 14 and 30 days in cleanup, and which saved copies are never removed.
- Which starts wait, that yours is first in line, and that SSH and container runs do not wait.
- The split of IDE and project, "By day" as seven days.
- Everything about running, debugging and breakpoints in a worktree. Reports 12, 13 and 37 say it was never tried.
- Undo of a posted comment, and what Jira or Azure DevOps does with it.

Read in the code: the start page and its buttons, the plan's head and menus, card and task menus, the chat box, the Changes page buttons and reasons, Health, rules and proposals, Access given, the Clean Up dialog, place button, run list, Take Over and Hand Back, Build menu, Sort and Commit, the question about agents at work.

## New host sentences

None.
