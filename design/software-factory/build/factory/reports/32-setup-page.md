# 32 setup-page

Nothing was built, type-checked, tested, linted or formatted. It was only read against the code on disk.

## Files

- New in `src/features/factory/setup/page/`: `SetupPage.tsx` (exports `SetupPage`, `StartedStrip`), `StartPage.tsx`, `SetupHead.tsx`, `Facts.tsx`, `facts.ts`, `StartedStrip.tsx`, `UndoStart.tsx`, `names.ts`, `page.module.css`, `page.test.tsx`. Not named by the brief: `begun.ts` (the page was asked for, kept per project), `enable.ts` (the command), `reading.ts`, `MakeFactory.tsx` (the Settings page), and `setup/wanted.ts` (taken out of `tabFollows.ts`, to avoid an import cycle).
- New: `src/ui/FilePickDialog.tsx` and `.module.css`, `e2e/factory-setup.spec.ts`.
- Changed: `setup/{store,activate,tabFollows}.ts`, `setup/{SetupStatus,SetupTab,Review,NewFactory,MissingRunner}.tsx`, `setup/setup.module.css`, `board/{tabs,activate}.ts`, `manage/settingsPages.tsx`, `github/share/shareProject.tsx`, and the tests `setup.test.tsx`, `tabFollows.test.ts`, `board/tabs.test.ts`.
- Texts: `32.{en,zh,rename,remove}.json`.

## Needs a change elsewhere

1. **Integrator:** regenerate `src/bindings.ts` first; the new fields of `Setup`, `FactorySnapshot`, `SetupLook` and `StartUndo` come from there.
2. **43:** `src/features/factory/sample/scenes/setupPage.ts` is package 43's file and not on disk yet.
   - 33's browser tests need six of its scenes: `SetupReading`, `SetupReady`, `SetupCard`, `SetupTool`, `SetupFailing`, `SetupNothing`.
   - Mine need twelve: `SetupFind`, `SetupSettings`, `SetupStart`, `SetupReading`, `SetupReady`, `SetupReadyLight`, `SetupStarted`, `SetupUndoLight`, `SetupNoGit`, `SetupRemote`, `SetupNothing`, `SetupNarrow`.
   - The factory that `SetupReady` becomes after Start needs `startCanBeUndone: true` and `startedMs`.
   - The sample's `setupStart` and `setupCancel` do not change the scene today, so Stop and Go On stand still until 43 wires them.
   - The old scenes `Enable`, `Rebuild` and `Activation`: see the last follow-up.
3. **22:** rules for 07's progress words and errors, and 08's undo lines and reasons. They show in English until then.
4. **15 (optional):** `useFactory.started` has no writer left except a scene in `sample/scenes/board.ts`.

## Popovers (33)

`SetupPage` draws `CardPopover` and `FactPopover` from `setup/plan/`, both from `useSetup.open`. `PlanBoard` draws neither; it only opens Done and scrolls to the card. A card is found by `foundCard(found).id`, the same number `PlanBoard` puts in `data-card`. Finish and Limits are menus of the page.

## Different from the brief

- **Start with no team card:** shown but off, in `ready` and in `question`, with the reason as tooltip and accessible description (33's addendum and the coordinator's message; the brief says no Start during the question). It is `aria-disabled`, so the keyboard reaches the reason.
- **Forget What Was Found…** has an ellipsis, because it asks first.
- **The strip** says "Started just now" for an hour, then "Started {when}".
- **Undo dialog:** Removed and Stays are lists of the host's own lines, not one sentence as on the canvas. 08's saved folders for uncommitted files come as lines of `stays` and show there; the host's notice names them after the undo.
- **Agent missing with no install command:** the button still reads the project, and the row says the team can't work yet.
- **A factory on another host** has no sentence of its own; the host's refusal shows under the button.
- **An existing project's goal may be empty** (`blockers`); a project from an idea still needs one.

## Tests whose expectation changed on purpose

- `setup.test.tsx`: accepting keeps the setup with `acceptedMs` (was `null`). The two checks of `useFactory.started` are gone with the notice they fed.
- `tabFollows.test.ts`: the setups in it are now from an idea; new cases for an existing project.
- `tabs.test.ts`: old expectations kept, three cases added.

## Not checked

- Types, all tests, lint, knip, formatting, text catalog tests.
- On screen: both themes, 1440/1100/900 px, focus after Search Everywhere closes, motion.
- A real agent install, a real first commit, and Settings in its own window.

# Follow-up: three points closed

Written and re-read only. Nothing was built, run or formatted.

## 1. `settings.close`

In `src/features/settings/actions.ts`, hidden, runs `closeSettings`; it no longer waits for the integrator. As with Cancel, changes that were not applied are dropped. Texts are in `32.{en,zh}.json`. The Settings window registers the same actions, so there it closes that window.

Tests: `settings/__tests__/closeAction.test.ts` (new); the order of the two commands, for the dialog and for the window, in `page.test.tsx`.

## 2. One click from no repository to the reading

The canvas shows one step in each case (`logic/setup.js`, `su.begin` and `suBegin`; pictures `SetupNoGit`, `SetupRemote`). It has no picture with both missing. `StartPage.tsx`, `go`, now makes the repository, installs the agent and reads in one click.

- The button is named after the first step. The row below says that the agent is missing and gets installed.
- An agent the page had not shown as missing is not installed: the button then says Install first.
- If the installation fails, the reason shows and the button says Install; the repository is not made again.

Tests: these three cases in `page.test.tsx`.

## 3. A factory started by the previous version

It has no `startedMs`, no `startCanBeUndone`, no `made.json`, and no setup or an old accepted one.

| Place | Shows | Where |
|---|---|---|
| Work tab | The board. The start page is drawn only when the host says there is no factory; a page asked for earlier is forgotten. | `board/Board.tsx` `BoardEditor`, `board/tabs.ts` `keepTabs` |
| Old "Factory setup" tab, restored | "This project has a factory", Open the Board | `setup/SetupTab.tsx` `SetupTab` |
| Status bar item of the setup | Nothing; the board has its own item | `setup/SetupStatus.tsx` `SetupStatus` |
| Settings, Software Factory | The factory's own page: Pause, After you quit, Turn off | `manage/settingsPages.tsx` `FactoryPage` |
| Command "Make ... a Factory" | Off: "... is a factory already" | `setup/page/enable.ts` `whyOff` |
| Strip | None. It belongs to a start the person just made. Package 46 tells the person once about the new version. | `setup/page/StartedStrip.tsx` `StartedStrip` |
| Undo the Start..., What Was Found | Not there. Both are offered only in the strip: no menu, Settings page or Search Everywhere entry has them. | same |

Nothing had to change in the code for this. The host still refuses such an undo with its own reason (`undo_start.rs` `why_not`, tested in `undo_start/tests.rs`).

Tests: `page.test.tsx`, "a factory that an earlier version started" (no strip, nothing in the status bar); `board/tabs.test.ts`, "opens a factory that an earlier version started on its board".

**Not tried:** a real data folder of the previous version.

# Follow-up: the old setup tab and the name "Enable Factory"

Written and re-read only. Nothing was built, run or formatted.

## Decision

The tab can still be reached, but only for a project made from an idea (New Factory Project…): `setup/activate.ts` `openTab` and `setup/tabFollows.ts` send every existing project to Work. An idea has no history: the host reads only the Lead's answer (`discovery.rs` `read`, `setup.rs` `Review::new`). So the pages about history could not be reached any more, and only the review stays.

## Removed

- Files: `setup/Reading.tsx` (page title "Enable Factory", sources, Cancel), `setup/Findings.tsx` (cards with evidence and corrections), `setup/hostText.test.tsx` (package 22's; four of its five tests were about those two pages, the fifth about the list below). Their `worded` calls went with them; those in `Review.tsx` stay.
- `SetupTab.tsx`: the page "Enable Factory" with Read This Project, and the steps.
- `Review.tsx`: the list of found cards and See All and Sources. An idea never has found cards.
- `store.ts`: `step`, `shown`, `SetupStep`, `delivered`; `planned`, `isOpen` and `openCorrections` are not exported any more.
- `activate.ts`: the hidden action `factory.setup.background`. `parts.tsx`: `end` of `Head`. `setup.module.css`: 18 classes.
- `setup.test.tsx`: tests of those pages.
- Texts: 75 keys in `32.remove.json`, with "Enable Factory" and "You can cancel at any time…". Each was searched for in `src`, the factory's Rust code and all fragments, and has no other use.

## Stays, and why

- The tab's registration (`factory.setup`), `Review.tsx` and `parts.tsx`: the review of a project from an idea. `SetupHead` and `Facts` also use `FilesDialog` and `change` from it.
- While the Lead works on the idea, the tab says "The Lead is thinking it through", with Stop. The status bar item says the same.
- A tab left open by the previous version: an existing project gets "This project is set up on the Work tab" and Open the Board; a project without a setup gets "Make {project} a Factory" (`makeTitle`), which runs the one command.
- Nothing a person has to answer was lost: the host marks no correction as required (`setup.rs`, `setup/cards.rs`). Corrections of single cards are in 33's popovers.

New texts: 2, in both languages. New tests: "the tab of a project made from an idea" in `setup.test.tsx` (3).

## Must change together with this, not my files

**The type check fails until the first one is done**, because `step` is gone from the store.

1. `src/features/factory/sample/scenes/setup.ts` (43 left it as it was):
   - Delete the scenes `Enable` and `Rebuild`, and `historyReading` from the import.
   - Replace `openReview` with:
     ```ts
     const openReview = async () => {
       const { loadSetup } = await setupStore();
       await loadSetup();
       await executeAction("factory.setup.open");
     };
     ```
   - In `Activation`: `setup: fromIdea(),` in place of `setup: historyRead({ corrections: [] }),`, and `await openReview();`. With `historyRead` it would open Work.
2. `e2e/factory.spec.ts`, line 9: take `Enable` and `Rebuild` out of `setup`. No other browser test opens the old pages; `Activation` stays.

**Host text (22, "Every use"):** `HostChoice.tsx` (error, notes, sandbox), `MissingRunner.tsx` (error) and `page/UndoStart.tsx` (error) now ask the table exactly as 22 wrote it; tests are in a new `setup/hostText.test.tsx` (the name of the deleted one, other content), which needs `22.zh.json` merged; not run.
