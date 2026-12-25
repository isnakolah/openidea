# Fix round 3 (from the five manual testers): rules for every coder

Repository the repository, branch `dogfood`. You write code and tests; you do NOT build, type-check, lint, run e2e or commit: one integrator does that after all coders finish. Other coders edit the same tree at the same time: stay inside your area's files; a needed change elsewhere is made small and listed in your report.

## Read first
- `CLAUDE.md`, `DESIGN.md`, `PRODUCT.md` (rules, look, who it is for).
- `factory/rounds/FIXROUND2.md`: its rules stand (texts as fragments, never edit the catalogs; no exception added to `textCatalog.test.ts`; sample content is made up; no real names, paths or hosts anywhere).
- Your area's tester report(s) in `factory/reports/test2-*.md`, complete, including "rough" items and suggestions: every item is either fixed or answered in your report with the reason it stays.

## Standards (decided by the owner)
- No tolerance for work that is not exemplary: fix the cause, and the same fault wherever else it can occur, not only the one place a tester saw it.
- Nothing overflows in small screens: check 900 px and a narrow tool window in your tests where layout is involved.
- Small actions in rows, cards and events (Undo among them) are icon buttons with `aria-label` and tooltip.
- A Jira issue is named by its key, once.
- Everything by keyboard; focus lands somewhere sensible after a popup, form or dialog closes; Esc closes only the innermost thing and never throws away what was typed without asking.
- Counts that describe the same thing agree everywhere (one function computes them).
- Both Islands themes; tokens only; texts in English and Chinese.

## Output
- Tests: vitest beside the code for every fix (a test that fails before and passes after); run only your own files with `pnpm vitest run <paths>` (PATH: `export PATH="$HOME/.local/share/mise/installs/node/22.23.5/bin:$HOME/.local/share/mise/installs/npm-pnpm/11.28.12/node_modules/.bin:$HOME/.cargo/bin:$PATH"`). Rust is not compiled by you: say which places you are least sure of.
- New sample scenes for cases testers could not reach: add them and list them in `SCREENS` of `e2e/factory.spec.ts`.
- Texts: `scratch/impl3/text5/<area>.{en,zh,rename,remove}.json`.
- Report: `factory/reports/fix3-<area>.md`: per tester item: fixed (cause, files, test) or not (why); other places where you fixed the same fault; what differs from what was asked; for the integrator; steps for a tester. Final message: the same in short, what is NOT done first.

## Areas
- **activity** (`test2-A.md`): task page and activity: "Show All" grows upward; header's Details and ⋯ off the page at 900–1100; half-written review reply lost by Esc/Cancel; overview still "waits for you" after the answer; draft pull request "Opened" vs "Draft"; the item being read moves 46–433 px on History/Comments/a filter (keep the read item's position when it stays in the list); "This agent task no longer exists" row.
- **lead-board** (`test2-BC.md`): message box in the Lead window (a long message pushes Send and + out; "Waits for you" over the chat), Undo after "Posted in Jira as you" loses the typed text, status bar count vs tooltip, raw backticks in a card's menu and Notifications, the Lead window at its narrowest; plus: "Undo Improve" in the message box becomes an icon.
- **factory-view** (`test2-D.md`): Team edit form (Esc on an open drop-down discards the form: BLOCKS; Enter on Edit loses focus), Limits "3 starts wait" (which ones, Start Now / Do Not Start there), Chinese "Edit"/"Run", Sources at 900 px; plus: on the board's Team page an undone decision stays in the list, struck, as on the other pages.
- **run** (`test2-EF.md`): choosing a running run by keyboard a second time starts a launch nobody asked for; the title bar shows another place's run; ≤600 px title bar; Build window at 900 px with the Lead window open; "4 left out" vs "5 left out"; secret mask length; missing scenes (Exit 1/Failed/Paused, two runs of one configuration, Stop All of Yours).
- **setup** (`test2-GU.md`): setup pages open with focus on a wrapper (⌘↵ dead until Tab); "2 folders" vs three listed; say before Start that tasks work on their own branches; Search Everywhere "factory" ranks Settings › Factory Skills first; focus after Start; disagreeing counts.
