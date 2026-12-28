# Report: ide

Kit revision 2.

## Boards

| Board | Size | States (`--state`) |
| --- | --- | --- |
| `PrTask` | 1440 × 1684 | `step` 0 to 5 (ready, window open, round under way, round landed, in review, merged); `freed`; `float` `more`, `hold`; `tab` `a` `c` `t` `h`; `sel`; `evo`. Tweak `moment` |
| `PrNotice` | 1440 × 1174 | `ln` (`at`), `n0` to `n5` (`off`), `past`, `gone` |
| `PrLists` | 1440 × 852 | `aTab`, `aAt`, `aMenu`, `gTab`, `gAt`, `gMenu`, `sub` (`aRows:Vote`, `gRows:Vote`) |
| `PrQueue` | 1440 × 1502 | `cur1`, `did`, `fresh`, `vote`, `float` |
| `PrQueueIdea` | 1440 × 920 | `at`, `did` |
| `PrEntry` | 1440 × 1136 | `at` |

Every board is clean with `--strict` in dark, by default and with these flags.

## Own ideas

1. `PrTask`: the task page says where he is in the review (files viewed, comments not sent) in its needs-you line and as a working message in Activity.
2. `PrQueueIdea`: each change is one question with the line that decides it, answered in place. A decided one folds to a line with Undo.
3. `PrQueue`, `PrEntry`: what waits is parted in Your Tasks and Others Ask You.
4. `PrQueue`: after a decision the filled button is the next change, and the last page lists what he decided as event rows.

## Parts of its own, and why

- The question card with a hunk (`PrQueueIdea`): the product shows a question without its code, and code without its question. Everything around it is the kit's.
- On `PrQueueIdea` a vote goes out with one press and Undo. In the window it is Vote, then Send, as DESIGN has it.

## Does not fit

- `PrWindow` has ⇧↩ as New window in the queue's foot. Here it is Main window, with ⇧F4 for New window.
- The review window has no right stripe and the status bar no bell, so past news opens only from the project's window.
- The task window's Details stands beside the page here, as in the product; `PrDesk` puts Where the work is in the page.
- `PrWindow` keeps "1 of 4" after a decision; here it turns to "3 left" after a decision.

## New facts

- ORD-821: 58 added, 9 removed; `ExpiryRow.cs:21`, `CertificateList.tsx`; 4 of 4 checks at 11:18, try A at 11:12, 12 tests, 5 new.
- PR 8849: 121 added, 34 removed; `CertificateListCache.cs:34`, `CertificateEndpoints.cs`; ten minutes in memory; 3 checks passed; 2 commits in the push of 11:20.
- orders-tools #214: 88 added, 17 removed, 2 commits, opened 16:20 the day before; `Resend.cs:52`, `Program.cs`; 2 checks passed.
- List rows: PR 8846, PR 8838; orders-tools #211, #209, #206; run #8849; the branch names of these.
- News: Noor Bakr answered on PR 8849; tests failed on PR 8852, 1 of 64 (a state, not the story).
- The hold is released at 13:36, with `az pipelines update --name deploy-configuration --queue-status enabled`.

## Open questions

- Has the tab Reviews of Search Everywhere a key of its own?
