# 40 sweep-work

Nothing was built, tested, formatted or type checked. Only reading, `grep`, and small scripts that replaced text in my own files and compared text keys.

## Files

Changed, in `src/features/factory/board/`: `Standup.tsx`, `standupView.ts`, `standup.module.css`, `Standup.test.tsx`, `Plan.tsx`, `plan.module.css`, `Plan.test.tsx`, `Team.tsx`, `team.module.css`, `BrowserView.tsx`, `BrowserView.module.css`, `BrowserView.test.tsx`.
In `src/features/factory/design/`: `WorkDesign.tsx`, `WorkDesign.module.css`, `WorkStage.tsx`, `HistoryView.tsx`, `SideList.tsx`, `CanvasView.tsx`, `DesignEditor.tsx`, `addFiles.ts`, `Design.module.css`, `Book.module.css`, `Versions.module.css`, `work.test.tsx`, `design.test.tsx`.
In `e2e/`: `factory-standup.spec.ts`, `factory-browser.spec.ts`, `factory-design.spec.ts`.
Texts: `text/40.{en,zh,rename,remove}.json`. New files: none.

## Checklist: not done, or different

- **Names in pickers, search by key (NewTask, PlanForm):** neither form has a task picker or shows a number, so both are unchanged. The Browser view's menu of results has names now.
- **Hourglass:** none of my files uses `clock`, and the canvas draws no hourglass on these pages. Nothing was added.
- **Standup:** the second link, to the ticket, is gone: the name is the key and opens the task, as on the canvas (`hasTicket: false`). The ticket is reached from the task.
- **A question about a task:** the chip shows "What is still open on CRT-733?", but "#52" is what is sent and recorded. The record keeps numbers, and "You asked what is still open." is recognised by that text.
- **A task whose card is gone** goes by the ticket the standup (or the task's detail, in Design) kept.
- **"The newest one is in Health." + "Open Health"** stands over the Plan's Retrospective and runs `factory.manage.retro`. The canvas has no picture of it; the words are the brief's. It is hidden while no task is done, because there can be no look-back then.
- The Retrospective pane had no padding in the Plan. It has some now.
- **Page fades:** Plan/Retrospective, Team/member and Book/Canvas/History fade with `MotionGroup page`. Opening a Work view is already faded by `Board.tsx`. The pulsing dot of "is driving" in the Browser stays; it stops with reduced motion.
- **Long names** (a branch can be one) are cut with an ellipsis in the Standup, Plan, Browser and Design rows. The narrow list of design pages cuts without one.
- `addFiles.ts`: the error "The files could not be picked" stays as report 16 says.

- **"Make {project} a Factory":** the empty Plan and the empty Design tab use the command's name (`makeTitle`, keys of fragment 32) and still run `factory.setup.enable`. "Set Up a Factory…" and "Set Up a Software Factory…" are removed: `board/Lead.tsx` has changed as well. New test in `Plan.test.tsx`; the Design tab's button has none.

## Expectations changed on purpose

- `Standup.test.tsx`: "After CRT-733"; the test of the two links is now one link to the task; "Ask About …" by name; copied text "- CRT-733 …" and "- [CRT-733](…) **…**".
- `BrowserView.test.tsx`: "Start the Result of CRT-733", "worktree of CRT-733", the two menu rows.
- `work.test.tsx`: list rows end in the key; "From CRT-733". Added: bodies of two notices.
- e2e: the same names. "No `#CRT`" is checked in one test each of Standup, Browser and Design (first design scene).
- New tests: card gone (Standup, Design), chip and pending question, names in the summary when copied, Plan names, link to Health, the hint of `addPaths`, history names a task once.

## For the integrator

- Bindings first: `ROLES` in `BrowserView.tsx` has `committer`, which `Role` in `src/bindings.ts` does not have yet.
- `"From #{task}"` is only removed. The code uses the key "From {file}" of fragment 33 (same shape, one entry per shape), so 33 must be merged with it. "Ask about {where}" and "Open {file}" are in the catalog already and serve mine.
- "Edit #{id}" is in both `rename` and `remove` on purpose: `zh.json` already has "Edit {name}", `en.json` does not.
- "{task} changed while you were writing. It is now “{title}”." had no entry in either catalog before; it is added.
- "Committer" comes from fragments 15 and 28.
- Run the formatter.

New host sentences: none. 

## For package 24

- `src/features/factory/manage/ManageTab.tsx:33`: the same action is called "Enable Factory" there. For one name everywhere it needs the same change (`makeTitle(useProjectName())`, else "Make This Project a Factory").

## Not checked

- That it compiles, that any test passes, and how it looks: both themes, 900, 1100 and 1440 px, the fades, Chinese.
- `reports/46-migration.md` did not exist when I finished. I read no stored field that was not read before, except `setAside`, which `names.ts` reads too.
- `Team.tsx` has no test of its own, and none was added.
