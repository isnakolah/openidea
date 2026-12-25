# Gap round: standing instructions (binding)

A read-only audit compared the code on disk with the inventory, every checklist and every hand-off before anything is built. Its report is `factory/gaps/GAPS.md` (ids such as A1, C2, H6; one table row each, with evidence and a column "Work to order"). Your message names the rows that are yours.

1. `CODER.md` still binds: run nothing (no build, type check, test, lint, format, app). Exemplary work only.
2. For each row: first check its evidence against the code on disk now. The audit only read, and other coders have written since. If the row is wrong or already closed, change nothing and say why. Otherwise do the row's "Work to order" in full, including every test it names. Where the canvas picture and the row differ, the picture wins; say so.
3. Re-read each file immediately before editing it; change only what the row needs. Several coders work at the same time, some in files near yours.
4. A row shared with another package: do your half exactly as the row splits it; where you need the other half's symbol, write against the name the row gives.
5. New or changed texts: both `text/NN.en.json` and `text/NN.zh.json` (and `.rename.json` / `.remove.json` where a key changes or goes). A new sentence the host can show a person: list it word for word under "For package 22" in your report. A fact the guide must say or correct: under "For package 44".
6. Never run `scratch/impl3/tools/arts.mjs`, `contracts.mjs`, `inventory.mjs`, `plan.mjs`, `refs.mjs`, `verify.mjs` or `scratch/impl3/build.mjs` (they rewrite the briefs).
7. Example content stays made up (project `orders`, tickets `CRT-…`, Noor Bakr, Ida Holm). No real names, hosts, paths.
8. Append a section "Gap round" to your report `reports/NN-….md`: one line per id (closed: files and tests / not a gap, because … / differs, because …), then anything another package or the integrator must do. Your final message: the same, short.

## Decisions of the orchestrator for this round

- **Look-back proposals** are shown in Health under "The Lead suggests" and answered there or in the Plan; an answer shows in both (row E2). A proposal that still shows Approve and Decline is not carried out by the Lead before the person approves.
- **An older paired server is not refused** by a new desktop (package 46's reasoning stands: the desktop never reads the record).
- **Unsaved edits in Factory are never dropped without a word.** Leaving a section keeps the draft; the section's entry in the rail shows that it has unsaved changes; coming back shows the draft as it was, with Save and Discard. Closing the tab or the project with a draft asks once (Save, Discard, Cancel; Cancel is the default).
- **The limit notice also comes when starts already wait as the project opens** (treat `before === null` as an empty line), once.
- **A stopped review cannot be accepted**: the host refuses (one line in `acceptable`, with a test).
- **Package 27's keyboard rule holds for the whole Factory view**: what a tooltip says on a cell is reachable by keyboard and screen reader (`data-tooltip-focus`, `aria-describedby`), on Team, Versions, Edits, Skills and the Health tiles too.
- **An agent session's title uses the ticket key** where the task has a ticket (`CRT-733 {title}`), else `#{task} {title}`.
- **Features do not import each other** (`CLAUDE.md`). The imports into `vcs` that this round added are replaced by a service or contribution in `src/workbench/contributions` (rows R1). Imports that were there before this round stay.
- **`@keyframes` live in `src/ui/motion`** (rows R2): move them.
- **A Jira issue is named by its key**: everywhere a person can read a task's number, the key stands instead (rows G1, G2, G3, G5, G7, G9, G10).
