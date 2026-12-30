# The canvas: status and decisions

As of 30 December 2026, about 17:00. "You" is the owner of this fork. The spec is [SPEC-CANVAS.md](SPEC-CANVAS.md);
the drawings are the page `design-view-canvas` in Coming Next. Commits are on the branch `design/book` unless said otherwise.

## Installed

In Applications since 30 December, 13:58, built from `f853197937`. Nothing is pushed.

| Part | What it does |
| --- | --- |
| The canvas | One sheet for the whole book wherever designs are shown: coming groups first, then built, Other, Components, Assets |
| Moving about | Scroll, zoom, find, the list, flights to a design; names stay at the edges |
| Kept pictures | Far frames show a kept picture, near ones are live (24 at most, from 12 % zoom) |
| Small windows | A story, a sub-task, a chat, a member's session, the activity and the approve box show the design in place |
| On a chosen frame | The steps it waits for, As Built, What Changed, Earlier Drawings |
| Follow and new | Follow on the canvas; a dot on what is new since you looked |
| Book view | Counts of screens, components and assets |
| With it | The fixes after the quick-task and workflow rounds, and the focus after a dialog with its own field closes |

## Not in the installed build yet

Found after the build and mended on `design/book`. They go into the next build.

| Fault | Mend |
| --- | --- |
| The Work bar lost its Design tab, so nothing in the bar led to the canvas | `b4d548a72f`: the tab is back between Standup and Browser and opens the canvas |
| A small window in a chat could stay empty when no kept picture could be made | `15a7866a24`: it draws live when a picture is refused or late |
| A small window showed a loading circle for ever when the book could not be read | `52b6e6c874`: it says why |
| A press on a picture in an agent's chat sometimes opened nothing (older than this round) | `fecfeb0680`: the preview moves with its picture and closes when the picture leaves the view |

The first of these is a miss of the spec, not of a coder: it said Work's Design view goes and did not say its tab stays.
Until the next build the canvas is reached from the Lead's views (Board, Plan, Design) or the action "Design".

## How it was checked

At the built commit unless a commit is named.

| Ran | Result |
| --- | --- |
| Type check, lint, format, knip, Rust format, clippy (4 crates) | clean |
| Unit tests: factory, agents, platform, capture | 8,396 passed, 1 failed, 9 skipped; the one was an outdated test, mended in `ad2524a889` |
| Canvas and design specs, WebKit | 49 of 49 |
| Canvas, design, board, chat, Follow specs, Chromium | 169 passed, 13 failed: 5 pass alone, 8 were red before the canvas |
| Every sample scene opens | 432 of 432 |
| `ide-design` | 186 passed |
| `ide-factory` | 870 passed, 1 ignored |
| `ide-host` library | 2,510 passed, 2 failed: the Go build test of this machine, and a new test's own mistake (mended, passes alone) |
| `ide-host` factory integration | 21 passed |
| App crate | 376 passed, 1 ignored, on the second run; the first aborted in an older mouse wheel test |
| Remaining factory and agent specs, Chromium (after the build) | 918 passed, 44 failed; 30 tests failed twice, 29 of them older, 1 the picture preview above |
| Canvas performance, 300 designs and 1,500 states (after the build) | all within budget, see below |

| Performance case | Value | Budget |
| --- | --- | --- |
| First view | 28.8 ms | 300 ms |
| Frame elements in the page | 79 | 400 |
| Pan and zoom, frame time at the 95th percentile | 16.7 ms | 17.5 ms |
| Dropped frames while panning and zooming | 0 % | 2 % |
| Empty places while scrolling | 0 | 0 |
| Heap growth over repeated flights | 0.29 MB | 4 MB |
| Placement of 1,500 states in Rust | 550 | 20,000 |

Not checked: the canvas in the installed app. Nobody could drive the release build; it was seen in browsers, on samples,
and once as a picture of the production bundle with the large sample.

## Older failures, not from this round

The whole browser suite ran here for the first time: 134 Chromium tests fail twice. All 134 already failed before the
second round and before the dialog's focus mend (compared by pass and fail, not by failure text).

| Fault | Where |
| --- | --- |
| Enter on a menu row that is not the active one runs the active row | 7 tests |
| In Follow, End marks the scroll as made by hand, so the picture is held | `follow/Stage.tsx` |
| A question's row uses a style class that does not exist | `QuestionRow.tsx`, since 24 December |
| Four more unit failures: undefined classes in Azure pages, a cursor rule, gaps of 2px, a title bar with several repositories | not traced |
| The app crate's mouse wheel tests can abort when they start together | macOS event code |

## Decided while building

- A small window has no steps and no story line at its names: its bar holds the one step its design waits for.
- "Open File" stands only where a drawing exists and cannot be shown; "Not drawn yet" has no button.
- A band's title stays while any of its band is in view.
- Work's Design view is gone; its tab stays and opens the canvas.
- The Built / Coming Next switch is gone; a built screen is shown again above its proposal.

## Open

| Open | Note |
| --- | --- |
| Capture of Built with the canvas | Taken (597 screens, 618 states) and not accepted: 23 old pictures to mend, 89 drawings not quite like their screens |
| The whole suite on the final tree, with the 65 WebKit tests | Not run |
| What Work's Design view did that the canvas does not | "Differences elsewhere", "Open in the Browser", a picture only a check left, Looks Right on an uncompared version, "Choose B Instead" once approved |
| Escape inside a tried frame | Not heard; a press outside ends it |
| A member's session | Shows a window only under its last turn |
| What Changed | Its card may overlap its frame at large zoom |
| A capture with `--only` | Keeps style rules no page uses any more |
| Push | Yours to say |
