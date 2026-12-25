# Fix round 3: setup

## Not done
- Not built, type-checked, linted, formatted, run in e2e or looked at in the app (as asked). Layout at 900 px and both themes are unseen: the full sentence in the head, and the counts kept apart from cut facts.
- Items 6, 11 (Factory, Team, Limits), 12, 13, 14, 15, 16 and 17 are not fixed here: see "For others".
- Item 2 of the suggestions (nine facts take ten rows at 900 with the Lead open) stays: Start rests on all nine; folding them is a layout decision.
- None of the findings was already gone at c9fdbe349 (checked by reading).

## Tester items
| Item | Now | Files | Test |
| --- | --- | --- | --- |
| 1 focus, ⌘↵ | Fixed in one frame. The tab's box hands the keyboard to the page's first control on opening, picking the tab and coming back; ⌘↵ also works after a press on empty space | `shared/pageFocus.ts`, `setup/page/PageFrame.tsx` (new), `SetupPage`, `StartPage`, `SetupHead`, `SetupTab`, `Review`, `MissingRunner` | `startLands.test.tsx`, `setup.test.tsx`, `page.test.tsx` |
| 2 two or three folders | One function, `leftFolders`, for fact and popover: "3 folders of yours" | `factList.ts`, `FactPopover.tsx` | `page.test.tsx` |
| 3 branches before Start | Said in the head (whole, on its own row), in "Left alone", and on the card of an own branch. Pull request and merge say different things | `SetupHead`, `factList`, `FactPopover`, `CardPopover`, `page.module.css` | `page.test.tsx`, `plan.test.tsx` |
| 4 Search "factory" | "Make orders a Factory" is first; in a project that is a factory, "Manage the Factory" | `search/everywhere/model.ts`, `manage/activate.ts` | `enable.test.ts` |
| 5 focus after Start | On a card of the board; the strip takes no focus | `StartedStrip`, `Board.tsx` | `startLands.test.tsx`, `page.test.tsx` |
| 7 "Next" twice | Sample only: the line is now "Starts when a Builder is free" | `sample/setupWay.ts` | `startScenes.test.ts` |
| 8 four wordings | Heading, region and command are all "Make orders a Factory". "Make It a Factory" stays where the name stands beside it; "Make This Project a Factory" only without a name | `StartPage` | none for the heading in vitest; e2e regions updated |
| 9 "Jira, Azure DevOps" | "Jira or Azure DevOps" | `names.ts`, `FactPopover` | `plan.test.tsx` |
| 10 "Taken off Card deposits" | "<part> is not part of Card deposits any more. The Lead sorts it out." | `corrections.ts` | `plan.test.tsx` |
| 11 SetupNarrow | "1 more" and "3 skills" stand apart from the names and are never cut | `factList`, `names`, `Facts`, css | `page.test.tsx`, e2e |
| Suggestion 6 Choose Files | Left-out files first. Not grouped by folder | `firstCommit.tsx` | `page.test.tsx` |

The changed tests were run against a copy of c9fdbe349: 21 fail there. The `MissingRunner` focus test, the scattered-letters check and the ⌘↵ check on Go On were written after that and were not run against the old code.

## Same fault elsewhere
- "Go On", "Try Again" and "Open the Review" had no ⌘↵; they have now, with the keys shown.
- The turned-off page and the board had the same dead box; both use `useKeyboardFromTab`.
- "Hand a card to the team" was asked even when every open card is somebody else's; now "Tell the Lead what should come first."

## Differs from what was asked
- When only words to the Lead go on, the head has "Answer the Lead" / "Ask the Lead" with ⌘↵, also with the Lead window open. Start stays off with its reason.
- With cards that can be handed over but none for the team, ⌘↵ presses nothing; the first card has the focus.
- While reading, "Stop" has the focus but not ⌘↵, so the stroke cannot stop a reading by accident.
- The search lift needs the query in one piece in the action's title, so letters scattered over a long project name pass no setting. It also applies to the ranked action in `run/index.ts`.

## Changes outside my files
`board/Board.tsx` and `board/TurnedOff.tsx` (one hook each), `manage/activate.ts` (`rank: 1`), `search/everywhere/model.ts`. The New Project dialog was not touched.

## For the integrator
- Texts: `text5/setup.{en,zh,rename,remove}.json`. `factory.setup.folders` is in `src/platform/locales/en.json` and `zh.json`; the other removed keys are in `locales/text/`. Until the merge `textCatalog.test.ts` lists my texts as missing.
- New scenes, in `SCREENS`: SetupMerge, SetupMergeLight, SetupNoTeam, SetupNewIdea.
- `e2e/factory-setup.spec.ts` has new tests (focus per scene, press on empty space, branches at 900, uncut counts). They were never run. Least sure: the row count in the "Left alone" popover and the press on empty space.
- In my last run over `manage/`, 6 tests failed in Health, Rules, LimitsTable and TeamPage, files being edited by factory-view; `FactoryFullYours` was missing in `SCREENS`. Not mine.

## For a tester
1. `SetupStart`: ⌘↵ at once starts the reading. Again after a click on empty space.
2. `SetupReady`: ⌘↵, wait for the board, arrow keys move from the first card.
3. `SetupReady`, switch to another tab and back, and to the Lead window and back with Esc: Start has the focus.
4. `SetupMerge` at 900: the sentence about branches is whole.
5. `SetupNewIdea`: Enter opens the review (not reachable before); there ⌘↵ starts the factory.
6. `SetupFind`: Enter opens the start page.

## For docs
Before the start the head says what becomes of the branches. ⌘↵ presses the page's main button from anywhere on the page.

## For others
- 6: CommitTask 4 / 5 left out: run. Team page "At once 3" with four tasks: factory-view. CommitWork "8 files" / "3 files": activity, or its sample `scenes/commit.ts` (`task/Details.tsx` counts `changed.files`).
- 11 (Factory, Team, Limits), 16 (two boxes on Health): factory-view.
- 12 (browser address at 900), 13 (lane cut at 900, shared `board.module.css`), 14 (contrast while paused), 17 (Standup names the task twice): no area of this round has them.
- 15: key twice in the Lead's sentence, sample text: lead-board.
- Table U and suggestions 1, 3, 4, 5: other areas; not looked at further.
