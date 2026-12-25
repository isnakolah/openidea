# How the factory was built

The plans, contracts, decisions and reports of the two large builds of the software factory, as the agents wrote
them in December 2026. They record what was intended and what each coder reported; the code is what counts now.
Where a report says "unrun" or "uncompiled", that was true when it was written.

## Read first

1. [`../STATUS.md`](../STATUS.md): where things stand.
2. [`repositories/CONTRACTS.md`](repositories/CONTRACTS.md) and [`repositories/RISKS.md`](repositories/RISKS.md):
   one factory over several repositories, the later and more relevant build.
3. [`factory/PLAN.md`](factory/PLAN.md) and [`factory/build-log.md`](factory/build-log.md): the first build, and
   the decisions taken along the way.

## `factory/`: building the approved canvas

| What | Where |
| --- | --- |
| Plan, inventory of the boards against the app, test plan | `PLAN.md`, `INVENTORY.md`, `inventory/`, `TEST-PLAN.md` |
| Build log: hand-offs, decisions, state after each stop | `build-log.md` |
| One brief for each of the 46 packages | `packages/` |
| What each coder, fixer and tester reported | `reports/` (the package number is the file name) |
| What was left out, found before integration | `gaps/` |
| Standing rules of the gap, fix, test and design rounds | `rounds/` |
| Briefs of the integrators | `integration/` |

## `repositories/`: several repositories, Follow and the brief

| What | Where |
| --- | --- |
| Contracts, packages, risks, test plan | `CONTRACTS.md`, `PACKAGES.md`, `RISKS.md`, `TESTPLAN.md` |
| Follow | `follow/` |
| Rules for coders and the later waves | `CODERS.md`, `WAVE3.md`, `WAVE4.md` |
| Faults found by code review, and a branch with five fixes | `REVIEW-EXTRAS.md`, `REVIEW-FIXES-BRANCH.md` |
| The final integration | `INTEGRATE8.md` |
| Reports of the coders and the integrator | `reports/` |

`reports/INTEGRATE8.md` is complete up to the install of 25 December; what is on hold is at its end.

## Paths in these documents

- `factory/…` and `repositories/…` are in this folder. `src/…`, `crates/…` and `design/…` are in the repository.
- `../openidea-…` is a second checkout that sat beside the repository while the work was done.
- `scratch/…` is the temporary folder of the agents. Nothing there was committed.

## Left out

- Run and test logs, and the pictures of screens: large, and they can be made again.
- One-off edit, check and generator scripts: they rewrote files once, and some would overwrite the briefs.
- Text fragments for the message catalogs: they are merged into `src/platform/locales/`.
- Raw inputs of the gap audit (diffs, symbol and text lists, recovered shell commands): `gaps/` holds the findings.

Private details (names, machine paths, real projects, session and agent ids, quotes) were removed or replaced.
