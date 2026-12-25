# Brief for a gap reader

About 46 coders built one large change in the repository (branch `dogfood`, uncommitted, nothing compiled or run). Other coders may still be editing. You audit one area for what was LEFT OUT or is wrong, before an integrator builds it. The owner said: "making sure all is impliment well", "nothing is left out", "there's no tollerance to non examplerary work".

STRICTLY READ-ONLY on the repository: read files, `grep`/`rg`, `git diff`, `git show`, `git status`. No build, test, lint, typecheck, formatter, dev server, no git command that writes, no edits. Do not launch agents. The only file you write is your part file, named in your message.

Scratch folder `S=scratch`. In `scratch/impl3/`: `PLAN.md` (contracts, decisions, what can't be built), `INVENTORY.md` (every difference between the approved design and the old app: what you audit against), `HANDOFFS.md` (hand-offs, decisions, limits), briefs `pkg-NN-*.md` (checklist `- [ ]` lines, plus addenda at the end), `reports/NN-*.md`, `text/NN.*.json` (new strings, not merged yet: by design). Design canvas: `design/work-board/canvas-source/src/*.mjs`, `design/work-board/canvas-source/logic/*.js`, pictures `$S/shots2/`. In INVENTORY `F/` = `src/features/factory/`, `H/` = `crates/ide-host/src/factory/`, `E/` = `crates/ide-factory/src/`; its line numbers are old and its "done/missing" columns describe the state BEFORE this round.

Do for your area, against the code on disk (a report's claim is not evidence; open the code):
1. Every item of your INVENTORY rows (top table rows, and each element row / backend need / "must keep a home" / "must not regress" item in the appendix): where implemented (file:line, symbol), where tested.
2. Every checklist line of your briefs, and every requirement of their addenda.
3. Every "For package NN" / "For the integrator" item in your packages' reports, and every HANDOFFS line whose source is one of your packages: is the receiving change on disk? (Integrator-only actions such as regenerating bindings, merging texts and running tests are not gaps; count them as "integrator", but list concrete code edits left to the integrator.)

Verdicts: done / done but untested / partly / missing / deliberately not done (quote the decision and where it is written).
Look for real behaviour holes too: a control rendered but wired to nothing, a state never set, a command never called, a case never handled, a Rust symbol called that does not exist or with the wrong arguments, a test asserting something the code does not do.
Before you write a gap, open the code and try to refute it (search under other names, other packages' files, HANDOFFS decisions). An unverified suspicion goes in a separate "Unsure" list, with what would settle it. Regenerated bindings (`src/bindings.ts`) and unmerged texts are expected, not gaps.

Write to your part file, in this form, terse:
- `## Counts`: for each of the three checks: total / done / done but untested / partly / missing / deliberate / integrator. The totals must be real counts of lines you checked. Say plainly what you did not check.
- `## Gaps`: table `| # | Rank | Check | Item (source: file and line of INVENTORY/brief/report) | Verdict | Evidence (file:line) | Package | Exact work to order |`. Rank is one of: blocks the build / wrong behaviour / missing feature / missing test / cosmetic. "Exact work" must be sendable to that package's coder as is: file, symbol, what to change, what test to add.
- `## Deliberately not done`: item, quoted decision, where.
- `## Unsure`.
Do not list things that are fine beyond the counts. No raw pipes inside table cells (write `\|`).

Your final message (max 15 lines): the counts and your worst gaps in one line each.
