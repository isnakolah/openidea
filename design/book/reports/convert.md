# Report: `convert`

Nothing was compiled, run or formatted: no test, no type check, no board drawn. Only reading, and small Python scripts that counted constructs in the boards and checked `sorted.json` against the files here.

## Files, all in `capture/convert/`

| File | Holds |
| --- | --- |
| `run.ts` | the command: `<folder>` or `--sorted`, `--topic`, `--boards`, `--group`, `--pictures`, `--at topic=folder`, `--dry` |
| `sorted.json`, `sorted.ts` | what `SORTING.md` says, board by board: 261 go to Coming Next, as 248 pages in 7 groups |
| `board.ts` | takes a `.dc.html` apart |
| `runtime.ts`, `clock.ts` | the small runtime, and the time it runs on |
| `states.ts` | which states a board is drawn in, and which are kept |
| `layout.ts` | each board becomes a page, or an option of one; canvas pages, titles and notes become groups, rows and captions |
| `styles.ts` | cuts a board's styles, and shares them between the drawings of a page |
| `pictures.ts` | pictures by their address on the canvas |
| `privacy.ts` | what stops a page |
| `page.ts`, `stage.ts` | the part inside the browser page, and the browser |
| `convert.ts`, `book.ts` | one topic from start to end; the drop folder and `take` |

Tests are beside them: `board`, `runtime`, `states`, `layout`, `styles`, `pictures`, `privacy`, `convert`, `sorted`. `clock` is tested through `runtime`, `book` through `convert`. `stage.ts`, `page.ts` and `run.ts` have no test: they need a browser.

## One page per board

The person approves a page, and a page becomes one task. So each old board is a page with one frame and its states.

| Group in the tree | Boards | Pages | Of these, with a choice |
| --- | --- | --- | --- |
| Azure: Live in the board | 37 | 33 | 2 |
| Azure: Popups | 60 | 55 | 5 |
| Azure: Review | 49 | 45 | 1 |
| Azure: Agents, followed | 39 | 39 | 0 |
| Game studio | 73 | 73 | 0 |
| Hover card | 2 | 2 | 0 |
| Agent workbench | 1 | 1 | 0 |
| **Together** | **261** | **248** | **8** |

- **The sum**: 5 boards only show another board and are states of its page, as before. 8 ideas stand beside the board they are an alternative to. 261 − 5 − 8 = 248.
- **The largest page** has 2 frames, one for each option. All others have one. No task made from a page is over 3 frames.
- **In the tree** a person sees 7 closed groups. Inside, each page has its board's title, such as "Commit" or "Ask the logs", in the order of the canvas.
- **Ids** are made of the topic and the board's file name: `azure-view-pop-commit`, `game-studio-game-paused`. A new title does not change them. If Built already has a page of that id, `-2` is added.
- **The old canvas rows** ("Run and react") are kept as the row over the frame.
- **The group's "why"** stands in the caption of each page's first frame. Neither a group nor a page has a place for a note.
- **Choices, 8 pages**: `Azure`, `Upcoming`, `PopFixes`, `PopBoard`, `PopAsk` (with `PopNewsIdea`), `PopGrid`, `PopStatus` and `PrQueue`, each with its idea as option B. A is the plan. The pairs are my reading of the design notes, which call an idea a bold variant of a screen. I wrote the questions, option titles and trade-offs; most of the trade-offs of the plan (A) are my own words, so the director should read them in `sorted.json`. No option is marked as the pick.
- **The other 17 ideas** add something and replace no board, so each is its own page with the caption "An idea nobody has chosen yet." `PrPartIdea` and `PrPartWaitIdea` are two steps of one idea and are two pages.
- **Boards that are parts or lists of states, 10 pages**: the parts `Signals`, `FollowParts` and `PopSystem`; the states `States`, `StatesEmpty`, `Narrow`, `PrStates`, `PrStatesChanged`, `PrStatesStuck` and `FollowStates`. They are drawn like all others.
- **One board stopped** by a private word or a failed drawing now holds up only its own page. A choice of which one option can't be drawn is stopped whole.

**Shape of `sorted.json`**: still a list with one entry for each group, so a change of one board is a change of one line. An entry with `wanted: "next"` has `topic`, `folder`, `branch`, `group` (now the name in the tree), `why`, `boards` (one line each, one page each), `choices` (new: `question`, and `options` with `board`, `title`, `tradeoff`), `statesOf`, `samples`, `ideas`, `unsure`. `page` is gone. Entries for `built` and `dropped` are as they were.

**Missing in the format**, not changed by me:

1. `take.rs`: `DropPage` has no `choice`. `drop.json` has it on the 8 pages, as `book.json`'s own form says: `{question, options: [{letter, title, tradeoff}]}`. `take` reads past it today. The frames then have letters A and B but no choice is offered, and such a page could be approved with both options. `take` should set `choice` on a page that is new or has none, never over one that has an answer, and scan its words with `private::scan`.
2. `groups` in `book.json` have only `id` and `title`. With a `note` there, "why" could be said once instead of on 248 pages.
3. `SPEC.md` section 8 names `--page "Title"`. It is `--group "Title"` now, since a page is always one board.

## Constructs

| Construct | Covered |
| --- | --- |
| `{{a.b}}` in text and attributes, whole-hole values that keep their type, `$index` | yes. All 561 boards use only dotted paths. Anything else shows nothing and is reported |
| `sc-if`, `sc-for`, also in tables, lists and SVG | yes |
| `dc-import`, with values, 5 deep | yes |
| `DCLogic`: state, `setState`, `forceUpdate`, mount, update, unmount, `renderVals` | yes |
| handlers, refs, style objects, field values | yes |
| timers, frames, `Date`, `performance` | yes, on a clock that moves only when told. "At the end" is 30 seconds on |
| `data-props` switches: lists and yes/no | yes, one at a time from the defaults |
| text and range switches | keep their default, make no states |
| states behind a click | only when `sorted.json` or a job names the click. None is named now |
| `@keyframes`, transitions | no. Drawings are still |
| links between boards | drawn, but go nowhere |
| `foreignObject` and `<image>` in SVG | no: `cutOut` leaves them out. Touches World, WorldAgent, WorldEditor, WorldGreybox, GameGoal and ImportFailed |
| `position: fixed` | kept as written, so it is relative to the frame's own window |
| Google Fonts links | dropped. The book's Inter and JetBrains Mono are used, Georgia for Source Serif |
| `x-import`, `dangerouslySetInnerHTML` | no. No board uses them |

A picture that is not found becomes a grey box with its words, and is reported.

## Departures

1. `sheetsOf` is not used. The browser loses a border written with `var()` followed by a longer form when it writes rules back, so `styles.ts` reads the text itself. `settle` and `cutOut` are used as planned.
2. The clock is my own, not Playwright's: the runtime can then draw between two timers.
3. Shared page styles are the common start of all drawings, after rules nobody uses are gone. A rule that is common but comes later stays in each drawing, because moving it could change which rule wins.
4. Only the 8 ideas that are an alternative to a board are options. See "One page per board".
5. Of more than 12 states each switch gets some, instead of the first 12. What is left out is reported.
6. Five boards that only show another board are states of that one (`statesOf`): MainVolume, AzurePast, PrDockedSplit and PrDockedOut, PrSessionTicket.
7. `--boards` with one board of a page brings the others of that page along, so no page is written with a part missing.
8. The privacy check also looks at host names, beyond section 9.
9. A page is not written again when somebody changed it or commented on it. `target/design-convert/written.json` remembers, so on another computer every existing page counts as changed.
10. More files than the plan lists, and the options `--at`, `--dry`, `--pictures`.

## What others must do

- **pieces**: nothing. When `take` refuses something, the pages that went in are noted, each finding is reported, and the converter ends with 1 after all topics. `book.ts` calls `openidea-design take <folder> --shelf next` through cargo. I compared `drop.json` with `take.rs` and the command by reading: names and exit code agree.
- **`private.rs`** decides what is private, and `privacy.ts` now has its lists and patterns. Whoever changes one changes the other. Only the "a host" checks (URLs, rented cloud hosts) go further than `take`. A sample that only `sorted.json` names does not overrule the private list; one in `book.json` does.
- **capture, `inpage.ts`**:
  - `cutOut` copies inline styles from `style.cssText`, and `sheetsOf` writes rules from it. Both can lose `border: 1px solid var(--x); border-left: 0`. `getAttribute("style")` keeps it. I know this from how browsers behave, not from a run.
  - `foreignObject` and `<image>` in SVG, see above.
- **Owner or director**:
  - Answered: the container registry host in FollowRuns and Pipeline is made up. Its name is in `samples` of the groups "Live in the board" and "Agents, followed" in `sorted.json`.
  - The sorter's doubts are kept as `unsure` notes in `sorted.json`. The largest: whether Popups belongs on the shelf, and whether Game studio is finished.
  - DeepLinks has no dark drawing.

## Not known

- Whether any real board draws right. The runtime was written from reading the boards.
- Whether every drawing stays under 512 KB, and how long 261 boards take.
- Whether light Game studio boards turn dark with `outerClass: "dark"`. If not, use AssetBoatDark, GameDark and MainDark.

## For the builder first

1. `pnpm exec oxfmt capture/convert`. Many test lines are over 120 columns.
2. `pnpm exec tsrs -p capture --noEmit`, then `pnpm vitest run capture/convert`.
3. `pnpm design:convert design/game-studio/project --topic game-studio --boards Game --dry`, and look at `target/design-convert/`.
4. The Azure boards are only on `design/azure-view-round-2`: check that branch out elsewhere, then `pnpm design:convert --sorted --at azure-view=<that checkout>/design/azure-view/project --dry`. Without `--at` the Azure pages are reported as failed, because this branch lacks most of their boards; the other topics go on.
