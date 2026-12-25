# 27 · Limits

Nothing was run: no build, type check, test, lint, format or browser. All of it was only read again.

## Files
In `src/features/factory/manage/`:
- Changed: `Usage.tsx` (the page; still exports `Receipt`, `CleanupDialog`, `Meters`, `registerLimits`; `UsageSection` is gone), `limits.ts`, `limits.module.css`, `limits.test.tsx`, `LimitsPopup.tsx`, `SpendStatus.tsx`.
- New: `LimitsTable.tsx`, `LimitsTable.module.css`, `LimitsTable.test.tsx`, `Usage.module.css`, `limitRows.ts` (rows, IDE/project split, count and tooltip of the section), `changeLimits.ts` (save limits + team count, undo, Start Now, Do Not Start), `record.ts` (grouping), `rowKeys.ts` (one tab stop for a table, arrow keys between its rows), `UseBar.tsx`, `PartName.tsx`, `WaitingStarts.tsx`, `LimitRequest.tsx`.
- `e2e/factory-limits.spec.ts`. Texts: `text/27.{en,zh,rename,remove}.json`.

## Different from the brief or the pictures
- Peak today is empty for Builders and Testers: the host has no such number.
- A limit that is near or full is amber everywhere, also a plan at 90% or more (a picture has it red). The popup already did it this way.
- By day lists the last 7 days only. Older days are no longer shown on the page.
- By day hides Disk while two columns are narrow (page 641 to 740 px); the tooltip of the day has it.
- Cut text: every ellipsis on the page, in the table and in the popup is CSS only, so a screen reader has the whole text, and `TooltipHost` shows it whole on hover while it is cut (the row's numbers under it); the note now keeps 24 px to point at, the record's times are no longer cut, and an e2e test at 900 px and narrower points at every cut text (not run).
- Without `agentsCpu`/`agentsMemoryGb` from the host, agents count for the project and the words say so ("agents, builds, tests, runs").

- Hidden columns: each row of the limits table, and of By day (which hides Disk at some widths), has an `aria-describedby` text with all it says at every width.
- Nothing is for the mouse only: the rows of the limits table, What uses it, By day and Record, the legend, and the places and plans of the popup are one tab stop each with the arrow keys, Home and End (`rowKeys.ts`, as in the list of sections). They and the buttons and fields with a tooltip show it on the keyboard's focus and have it as a description. One exception, below.

## `src/ui/Tooltip.tsx`, assigned to this package by the orchestrator
`data-tooltip-focus` is an opt-in: the marked element also shows its tooltip on `:focus-visible` after the same delay and in the same place, and hides on blur and on any key, Escape too. Not after a press of the mouse, which matters for text fields (they are `:focus-visible` after a click). A text inside that is cut is shown whole, as on hover. The scrolling a focus causes does not cancel it. Elements without the mark go the old way. Tests are in `Tooltip.test.tsx`.

## Wanted from the owner of `src/features/factory/shared/ui.tsx`
A task link inside a sentence (`TaskRef`, for example "#49" in the Record) has the task's title in its tooltip for the mouse only. In `TaskRef`, after `{...tooltipAttrs(title ? undefined : known, undefined, true)}` add:
```tsx
      data-tooltip-focus=""
      aria-description={title ? undefined : known}
```

## For the integrator
1. Regenerate `src/bindings.ts` first: `WaitingStart.state/id/yours/config/place`, `UsagePart.agentsCpu/agentsMemoryGb`, `RunInfo.owner/root`, `commands.runPlaceList`. My files do not type check before that.
2. Then merge the text fragments. Several keys are also in 16, 37 and 38 with the same words.
3. Format with prettier; `limits.test.tsx` has one template line over 120.
4. Start Now runs the action `factory.starts.now` with `{ id, name }`, which `src/features/factory/task/waitingStarts.ts` registers.

Expectations changed on purpose:
- `limits.test.tsx`: "editor, servers, index" is "editor, servers"; Change… opens the page's fields, not the dialog; By Day and Task opens section `limits`, part `days`; tasks go by their names.
- `e2e/factory-limits.spec.ts`: the same, and #45 is CRT-741 there. The Builders limit is picked in the page's menu.
- `manage.test.tsx` (not mine) opens the limits dialog through `editNow`; that still works only where `overlays` is false.

## Requests to other packages
- 43: scenes `FactoryLimits`, `FactoryLimitsLight`, `FactoryLimitsNarrow`, `FactoryLimitsEdit` (`useSection` with `editing: "limits"`), `FactoryFull`. They did not exist when I wrote the tests. In `sample/limits.ts`, give the worktrees `agentsCpu` and `agentsMemoryGb`, and the waiting starts `state: "held"`; if the IDE's own numbers are lowered for that, two literals in tests follow ("0.7 GB" in the first e2e test, the OpenIDEA row in `limits.test.tsx`). `FactoryLimits*` need 8 rows in the table (both plan windows kept).
- 37: giving up a waiting start is `run_stop` with the waiting id, found in `run_place_list` by owner `you`, name and place. My notice has the key `run.notStarted:${name}`; use the same key, or it is said twice.
- Owner of `manage.module.css`: no file that imports it uses these classes any more: `bar dayBar estimate landing legend meterLine meters peak peakMark reserved used`. Search once more before removing them.

## Host sentences
None new.

## Not checked
Everything visual: both themes, 1440/1100/900, long Chinese words in the fields' units, the bars' motion, focus in WebKit after Save with the mouse, and whether 25 px rows hold the 22 px fields without moving.

## Addition: saved uncommitted files in Clean Up
- `Usage.tsx`: `CleanupDialog` has the choice as package 04 wrote it, off each time it opens and shown only with `oldSavedBytes`. Checked, its size counts in the button and the action is `{ type: "cleanUp", oldSaved: true }`; unchecked, it stays `{ type: "cleanUp" }`, so `manage.test.tsx` needs no change unless the generated type requires `oldSaved`.
- New `PathText.tsx`: a reason in a preview or receipt that ends in a path shows it on a line of its own. The middle is cut, the last two names stay, and the whole path is in the tooltip, on the keyboard's focus too. It goes by the form of the text (a colon, then a path), so all lines of 04 that end in `{folder}` get it, and receipts under Versions as well.
- `PartName.tsx`: over a cut name, the tooltip of a place now has all of it (task and title), not only the cut name.
- New `CleanupDialog.test.tsx`: the four cases of 04, the path in the receipt, and how a path is found. One new text in `27.en.json` and `27.zh.json`.
- Needs from 01: `CleanupReceipt.oldSavedBytes` and `cleanUp.oldSaved`, then the regenerated bindings. `Usage.tsx` and the new test do not type check before that.
- For 22: "Saved uncommitted files" is in `hostSentences.ts` by now. In a translation of the reasons the path must stay last, after a colon.
- Browser test, on the scene `FactoryCleanUp` of 43 (in place of the short one in its report), at 1440 and 900 wide, by keyboard only: "Saved uncommitted files" under Left alone, the choice off by default (2.3 GB, 2.8 GB when chosen), the path cut in its middle and whole on focus, Cancel focused on opening, focus back on Clean Up…, and 200 MB of 700 MB left after the choice was carried out; the hover of the path has its own short test. For this the dialog changed: Cancel now has `autoFocus` (as in `board/TurnedOff.tsx`), so Enter right after opening removes nothing; Clean Up is still the accent button and Enter on the checkbox still runs it, as in every dialog. That is in `CleanupDialog.test.tsx` too, with the action itself. Not run.
- Not checked, as nothing was run: how the cut path looks in the dialog's 560 px and in both themes.

## Addition: the limits popup at an anchor (asked by 41)
- `state.ts` (24's file, assigned for this): `ManageState.anchor`, `showPopup(popup, anchor?)`, and new `showLimits(at?)`. `activate.ts`: `factory.limits.open` takes `{ anchor? }` and calls `showLimits`. The rule "asked again from the same link, it closes" is in `showLimits` and not in the action, so that the unit tests can use it. It also focuses the link first, so the popup always has it to give the focus back to.
- `LimitsPopup.tsx`: with an anchor it opens below it, at its end, and the shared `Popup` puts it above when there is no room, keeps it in the window and lets it scroll. Without one it stands at the ring as before. "Change…" and "By Day and Task" leave the focus on the link, or on the ring when the link is gone.
- Tests: `limits.test.tsx` ("at a link of a page"): Escape, Close, the second press, and the ring again after it. `e2e/factory-limits.spec.ts`: the Limits link in `TaskUsage` at 1440 × 900, 900 × 900 and 1100 × 460, with the link low and high in its page: in the window, never over the link, on the side with room.
- Not checked, as nothing was run: how it looks beside the link in both themes.
