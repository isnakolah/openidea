# `talk`: comments and proof

**Status: landed on kit revision 2, canvas version 1798406936-681e.** Checked with the source checker (`--strict`, dark, default and the states below), the coloured-code check, and a script that calls
every handler of the boards. Nobody has seen a render: heights are sums, not measured.

| Board | Size | Holds | State flags |
| --- | --- | --- | --- |
| `PrComment` | 1440 × 1168, cells | Writing one: on a line, several lines, a removed line, the whole file, a picture; added, a note, during a round (Queued), with a pull request open | by box `b1` to `b9`: `bo` (`box` `kept` `asked` `gone`), `bt`, `bto`; `thr`, `pin` |
| `PrThread` (split off) | 1440 × 1740, cells | What became of it: the answer, a long one, minimized, Ask Now, its line gone, on the pull request, the menu, all of them | by thread: `thr`, `draft`, `say`, `early`; `float` (`thm:<id>`) |
| `PrSend` | 1440 × 900 | Five comments: two go, three stay. The sheet is open. Approve asks first. Undo after sending | `float` (`ask`, `sure`), `out` {log, rep}, `stage` |
| `PrUnderWay` (added) | 1440 × 900 | The round under way, the third comment queued | `sel` (`log` `find` `trim`), `file`, `picked`, `by`, `old` |
| `PrBack` | 1440 × 900 | Round 3: two done, one not done with the reason; a reply that asks for more | `sel` (`log` `rep` `trim`), `file`, `anyway`, `say.log`, `whole`, `by`, `old`, `evo.evr3` |
| `PrProof` | 1440 × 900 | Six kinds, each opened large; an older try; the missing picture asked for and arrived; the rule | `see` (`pic` `test` `req` `log` `rec` `mea` `old`), `pv` (`side` `swipe` `onion`), `ag` (`main` `a`), `th`, `pic` 0 to 2, `float: rule`, `say1` |
| `PrPartIdea` | 1440 × 900 | Tick what goes out; the rest becomes the Lead's task | `inn` {1, 2, 3}, `all` {p1, p2, p3} |
| `PrPartWaitIdea` (added) | 1440 × 900 | Approved 2 of 3: the checks run again, nothing is pushed yet | `run` 0 to 5, `bad` (one failed), `stage` |
| `PrTryIdea` | 1440 × 900 | main and this change running side by side | `kase` (`empty` `set`), `th`, `kept`, `pt`, `pin`, `bo.sb` |

## Ideas beyond the plan

| Idea | Where |
| --- | --- |
| Before sending, the comments are sorted: what goes with it, what stays and why. One can be left out for later | `PrSend` |
| "Not done" is an answer of its own, with the Lead's reason and Ask for It Anyway | `PrBack` |
| Nothing proves: a line that depends on the change and that no proof runs | `PrProof` |
| A picture is compared with main or with an older try | `PrProof` |
| A part that does not work alone says so and offers what it needs | `PrPartIdea` |
| The case that broke is a switch, for both sides at once | `PrTryIdea` |
| Keep as Proof: what he sees while trying closes the missing proof | `PrTryIdea` |

## Parts taken from the product

| Part | From |
| --- | --- |
| Messages, box, events, head, news, checks, attachments | The kit |
| "Queued", with the hourglass, under a message | `DELIVERY` in `src/features/factory/shared/Message.tsx`; the kit has no block for it |
| Results, Output, Command | `src/features/factory/task/ProofContent.tsx` |
| Side by side, Swipe, Onion skin | `src/features/vcs/ImageDiff.tsx`. Difference is left out; the swipe divider is a slider under the picture here |

Own parts, with the reason:

- The tick list in `PrSend` and `PrPartIdea`: the kit has no "send some of these".
- The two running apps in `PrTryIdea`, and the pin on a picture: nothing in the kit points at a place in a picture.
- "4 earlier" over a long thread, in the kit's row for folded files: six messages would push the code out of view.
- In `PrUnderWay` and `PrBack` each comment stands in the file list with its thread's minimized line under it.

## Added to the kit's thread, on my boards only

- A note is called Note, not "Not sent", and its box says "Only you see it".
- A reply on the pull request, or to a note, no longer shows the Lead at work.
- "was on …" is coloured code, in the line the kit has for what a message is about.
- Code in a comment, a card or a confirm keeps its lines and scrolls sideways. The kit's `.cdb` cuts it and `.sig` and `.cf .code` wrap it.
- The finding's code stands in a block of its own, not in the sentence.

## New facts

- He wrote five comments: two for the Lead at 11:49, two questions answered at once (11:45, 11:46), one note. `FACTS.md` says two points were sent; that holds.
- A third comment at 11:53, during the round: "Bring this test back", on `Map_trims_the_issuer`. It joined round 3 and was not done.
- Certificates orders-api, orders-web, orders-jobs, orders-gateway with their dates. p50 118 and 117 ms, p99 402 and 399 ms. On main the call takes 41 ms to fail.
- The health check says degraded, and no alert reads that. Test names `IssuerOrNull_is_nothing_when_empty` and `IssuerOrNull_trims`. The dark picture arrives at 12:03.
- The six checks by name, and which part each belongs to: five run again when the pipeline stage is left out.
- Noor Bakr's thread at 13:12 on PR 8852: "Why not an error?"

## Where the kit did not fit

- The bar's line says "round 3" for every round; `PrBack` writes round 4 over it.
- The stage list has none for checks before the push; `PrPartWaitIdea` uses `held` with its own words.

## Not working on the boards

Mark as Unread, Copy, Delete Thread…, the arrows of All of them, Run, Reload, Stop, the pages of the queue. In the cells `+` does nothing. The recording does not play.
A comment queued during a round is picked up only by the flag `picked`, not by time.

## Questions

None open. The two I had are decided: a comment during a round joins it, and approving a part runs the checks again.
