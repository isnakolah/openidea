# `read`: reading in depth

All boards are dark, on kit revision 2. Strict checker: 0 problems, 0 warnings in the default state and in the states named below. Nobody has seen a render.

## Boards

| Board | Size | Holds | State flags |
| --- | --- | --- | --- |
| `PrMeaning` | 1440 × 960 | The change by meaning, by file, by commit. A part opens as one scroll of its files with sticky heads. Risk word with its reason card. Move a file to another part, name a part | `grouping` (tweak), `by`, `thing`, `file`, `view`, `float` (`why:<id>`, `file`, `part`), `about`, `sub`, `naming`, `moved`, `calm`, `seen`, `shutF` |
| `PrNative` | 1440 × 1989 | Ten cells: usages, declaration outside the change, a problem, a live setting, coverage, run a test, blame; menus of line, file, block | `fixed`, `ran`, `cur.usg`, `sub` |
| `PrLarge` | 1440 × 960 | ORD-830: 9 files first, 303 folded by what was done to them, each with one sample; 80 comments, 9 unread; the field over the list; reading | `open`, `rest`, `file`, `q`, `thr`, `by`, `view`, `stage`, `float` |
| `PrRounds` | 1440 × 960 | Nine rounds as event rows, each with his comments and the file that answers. Any two rounds compared. The About page's pictures on each other | `from`, `upto`, `open`, `file`, `mode` (`side`, `swipe`, `onion`, `diff`), `float` |
| `PrTourIdea` | 1440 × 960 | Follow's step line under the diff. Seven steps of one request. He stopped it with a question at step 4 | `step`, `held`, `pace`, `done`, `file`, `float` (`steps`, `pace`) |
| `PrRippleIdea` | 1440 × 960 | The changed member in the middle, its users around it, the ones nobody looked at marked | `m`, `pick`, `looked`, `askd` |

## Ideas of my own

- **Run Against main** (`PrNative`): the new test runs here and on main. It must fail there, or it proves nothing.
- **All alike** (`PrLarge`): "214, all alike" is checked line by line against the sample, not claimed.
- **Changed in 6 of 9 rounds** (`PrRounds`): a mark per round on each file. A file that keeps changing is read once against main.
- **One real request** (`PrTourIdea`): the tour follows `GET /certificates`; its values stand beside the lines, as the debugger shows them.
- **Sorting moves the commits** (`PrMeaning`): a file he moves to another part moves to that part's commit too.
- **Blame on the removed line** (`PrNative`): the commit says why the line was there, and which test held it.

## Parts that are not in the kit's table

| Part | From, or why |
| --- | --- |
| Step line | `features/agents/follow/StepLine.tsx`: words, order, 32 high, reading time, How Steps Turn |
| Picture comparison | `features/vcs/ImageDiff.tsx`: its four modes and the divider |
| Coverage bar | `features/factory/task/changesDiff.tsx`: 3 wide, its colours and words |
| Files of a part in one scroll | `features/vcs/CombinedDiff.tsx` |
| Values beside a line | The debugger's inline value and its colour token |
| Sample under a group of files | **New.** The product folds unchanged lines, but has nothing for many files changed the same way |
| Marks per round | **New.** The product does not count how often a file changed |
| Map around a member | **New.** Find usages is a list; it does not show what nobody looked at. The same users stand as a list beside it |
| Unread comments in the overview | **New.** Rows that lead to threads; the threads themselves are the kit's |

## Where the kit or the design did not fit

- `s.to` is the comment box's addressee in `core`; a board that compares rounds must use another name.
- The diff blocks show one file at a time. For a scroll of several, `what`, `on` and `lines` must take the file.
- `Trivial` with no files listed made `things()` fail on a click; my copy guards it.
- The kit's event parts cannot be clicked. On `PrRounds` they are buttons, since a comment opens its file.
- The design wants the last three rounds, then the rest folded. `PrRounds` shows all nine, because the rounds are its subject.
- Code never wraps: POPKIT's `.sig` and `.cf .code` still wrap and `.dif` still ends in an ellipsis. My boards override them, and the lines of a block share one width in a `.lns` box that scrolls sideways.
- The kit's side-by-side rows are drawn in pairs, so a long line there is cut at its half and cannot scroll. The product's viewer scrolls each side.
- In the side-by-side viewer the tour marks the line, but shows no values.

## New facts

- Users of `CertificateExpiry.Issuer`: `CertificateExpiryMapper.cs:48`, `CertificateExpiryMapperTests.cs:25`, `ExpiryReport.cs:14`, `ExpiryMail.cs:22`, `CertificateEndpoints.cs:36`. Beyond the code: `ExpiryList.tsx:23`, `orders.v1.json:118`, `certificates.md:31`. Another service, `orders-worker`, reads the same key.
- On main an empty key gives no value, so `Trim()` fails at line 41. The log line would come about 9,000 times a day in nonprod.
- The code of `IssuerHealthCheck.cs`; its warning CS0168; lines 19 to 22 without a test. The trim came with ORD-640, commit `4be09c2`, Noor Bakr.
- ORD-830: its nine files and their code; 303 = 214 + 52 + 18 + 11 + 8; 5 commits; rounds from 9:40 to 14:20; 41,200 stored events, 6 s; 1,412 tests; the package goes from 4.2.0 to 5.0.0.

## Open questions

1. Moving a file to another part changes the commits. Is that wanted before the push, or should it only change the view?
2. May the test run against main by itself with every hand-over, so the answer is there when he looks?
3. Who decides that a user was looked at: only he, or also the Lead's check?
4. The tour needs a recorded request with its values. Where there is none, should it fall back to the parts in order?
