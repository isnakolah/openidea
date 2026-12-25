# E: Factory and Health (packages 24, 25, 26, 27, 28, 29, 43)

Read-only. Nothing was built, run, tested or seen on screen. "Done" means: the code is on disk and reads right. `F/` = `src/features/factory/`, `M/` = `F/manage/`, `E/` = `crates/ide-factory/src/`, `H/` = `crates/ide-host/src/factory/`.

## Counts

| Check | Total | Done | Done but untested | Partly | Missing | Deliberate | Integrator |
|---|---|---|---|---|---|---|---|
| 1a. INVENTORY artboards (lines 33-57) | 20 | 20 | see below | 0 | 0 | 0 | 0 |
| 1b. App. B element rows (§0, §1.1-1.12) | 132 | 129 | see below | 2 (E1, E2) | 0 | 1 | 0 |
| 1c. App. B "Every place that opens" | 14 | 14 | see below | 0 | 0 | 0 | 0 |
| 1d. App. B §3 backend needs | 19 | 16 | see below | 2 (E1, E2 again) | 0 | 1 | 0 |
| 1e. App. B §6 "design leaves out, app has" | 8 | 7 | see below | 1 (E2) | 0 | 0 | 0 |
| 2. Checklist lines (24: 14, 25: 16, 26: 16, 27: 16, 28: 14, 29: 12, 43: 9) | 97 | 95 | see below | 2 (E1: 24 and 25) | 0 | 0 | 0 |
| 3. HANDOFFS lines whose source is one of these packages | 15 | 14 | see below | 0 | 0 | 0 | 1 (line 111, E4) |

- "Done" is what is left after the rows named here. An artboard counts as done although E1 touches its tooltip; that is counted in 1b.
- "Done but untested" was not tallied row by row, so there is no number. No checklist line that asks for a test was found without one, by test name.
- Addenda were read and compared with the code, but not counted one by one. The same goes for the "For package NN" and "For the integrator" items of the seven reports: most repeat the HANDOFFS lines.
- Read whole: the pages in `M/`, `FactoryView.test.tsx`, and the e2e specs `factory-sections`, `factory-team`, `factory-health`, `factory-rules`. `factory-limits.spec.ts` was read from line 268 on, the rest by test name. Most other unit tests were matched by name only.
- Rust for this area (rules, limits, look-back) was checked by symbol and test name, not line by line; that is part A.
- §7 traps (23) and §5 "tests that will break" (35) were read as background and not counted.

No gap of rank "blocks the build" was found. Only a compiler can confirm that.

## Gaps

| # | Rank | Check | Item (source) | Verdict | Evidence (file:line) | Package | Exact work to order |
|---|---|---|---|---|---|---|---|
| E1 | missing feature | 1, 2 | Section tooltip "3 suggestions wait, 7 rules in effect" (INVENTORY:639, :914; pkg-24:56; pkg-25:58; canvas `design/work-board/canvas-source/logic/factory.js`) | partly | `M/Health.tsx:265-266` gives only `factory.view.suggestions`, or the title. `FactorySnapshot.rulesInEffect` is sent (`E/engine/view.rs:416`) and filled in the samples, but no page reads it. No text for it in `text/*.json`. | 25 | In `registerHealth`, build `tip` from `healthWaiting` and `rulesInEffect`: "N suggestions wait" / "1 suggestion waits" / "Nothing to suggest", then ", K rules in effect" ("1 rule in effect"). Leave the second part out when `rulesInEffect` is undefined (older host). Add plural keys in en and zh. Leave the tab's own tooltip (`M/activate.ts:170`, INVENTORY:629) as it is. Tests: `Health.test.tsx` with 3/7, 1/1, 0/7 and an undefined count; one assertion in `e2e/factory-sections.spec.ts`. |
| E2 | missing feature | 1 | Look-back proposals "join 'The Lead suggests'" (INVENTORY:616, and the look-back row of §3) | partly | `M/Health.tsx:203-224` shows rule proposals and suggestions only. `E/engine/view.rs:414` does not count look-back proposals. `M/health/LookingBack.tsx:140` says the suggestions are "under Earlier Look-Backs", while the Plan says "The newest one is in Health" (`F/board/Plan.tsx`, `Retrospective`): the two point at each other. They can be answered only in the Plan tab (`M/Retro.tsx:62-74`). Also, "Look Back Now" (`factory_retro_make`, `crates/ide-host/src/ops/factory.rs:375`) does not tell the Lead; the automatic one does (`E/engine/goal.rs`, `look_back`). No written decision was found. | 26, with 03 for the count | Show the open proposals (`approved === null`) of the newest look-back as rows under "The Lead suggests": title, why, tasks, Approve and Decline through the same action as `M/Retro.tsx`. Count them in `health_waiting`, and in `F/sample/factory.ts` and `F/sample/client.ts:1214`. Change `factory.lookBack.found` in en and zh to say they are above. An answer given in Health or in the Plan must show in both. Tests: a Rust test of the count beside `E/engine/tests.rs:2596`; `LookingBack`/`Health` unit test for approve, decline and the empty state. If the owner prefers them in the Plan only, record that decision and change the Plan's sentence instead. |
| E3 | wrong behaviour | extra | Builders and Testers have two counts that must agree (pkg-27:278, the trap) | partly | Settings › Limits › Change… saves with plain `setLimits` (`M/state.ts:123`). The Limits page and the popup use `changeLimits`, which also writes the team's count (`M/changeLimits.ts:27`). After 3 to 2 Builders in Settings, Limits says 2 and the engine starts 2, but Team still shows 3 and 3 members stay (`wanted`, `E/engine/team.rs:63`, takes the higher). | 27 | In `editInDialog`, limits branch, save through `changeLimits(factory, limits)`. `changeLimits.ts` imports `change` from `state.ts`, so avoid the import cycle: load it in the save (`await import("./changeLimits")`), or move `change` to its own file. Test in `manage.test.tsx`: with team and limits at 3, saving 2 in the dialog sends `setLimits` and `setTeam` with 2; a refused `setTeam` puts the limits back. |
| E4 | cosmetic | 3 | Unused classes in `manage.module.css` (HANDOFFS:111, "remove after 25-29 are all in") | integrator | 20 classes that no importer uses, first line of each: `landing` 21, `meters` 61, `warning` 82, `stack` 206, `wide` 281, `target` 285, `person` 293, `meterLine` 308, `bar` 316, `used` 339, `full` 344, `reserved` 348, `peak` 352, `legend` 358, `peakMark` 378, `estimate` 385, `dayBar` 393, `choices` 616, `skill` 680, `readAt` 789 | integrator | Delete these rules, with their nested and media or container variants. Search each name once more first: other coders may still edit. No importer reads this module with a computed name. |
| E5 | cosmetic | extra | Keyboard use: names of the narrow icon rail | partly | At 700 px or less the sections are icons only and the name is in the tooltip. The buttons have `tooltipAttrs` without `data-tooltip-focus` (`M/FactoryView.tsx:108`), so the keyboard's focus shows no name. A screen reader has it. The tabs of the view row are the same for their count text (`F/board/WorkBar.tsx:143`). | 24 | Add `data-tooltip-focus=""` to both buttons. Keep their `aria-description` and `aria-label`; do not use `keyTip` there, because it would replace the description. Test in the narrow case of `e2e/factory-sections.spec.ts`: Arrow Down on the rail shows the tooltip with the section's name. |
| E6 | cosmetic | extra | Focus stays where it was (area task: "focus returned") | partly | Buttons that become `disabled` while they work can lose the focus: `M/TeamPage.tsx:590` (Save: after a refused save Esc and ⌘↵ would not reach the page's `onKeyDown`), `M/health/LookingBack.tsx:157`, `M/WaitingStarts.tsx:36,47` (only the popup puts it back), `M/Retro.tsx:67,72`. `M/health/Proposals.tsx:63` already uses `aria-disabled`. Read from the code, not seen. | 28, 26, 27 | Use `aria-disabled` while busy and ignore presses then, as `Proposals.tsx` does. Keep `disabled` for what is never possible (`fixed`, `!finished`). Tests: `TeamPage.test.tsx`, a refused save leaves the focus on Save and Escape leaves the edit; the same focus check for Look Back Now. |
| E7 | cosmetic | extra | Guide text names a button that is not on the page | partly | `docs/en/guide/software-factory/limits.mdx:15` and `docs/zh/guide/software-factory/limits.mdx:12` say "Change…" ("更改…") edits the limits in the table. The page's button is "Edit" (`M/Usage.tsx`, `Limits`). | 44 | Write **Edit** in en, and **编辑** in zh. |
| E8 | cosmetic | extra | Dead exports | partly | `broughtBy` (`M/Sources.tsx:68`) is used only in its own file. `loadSkills` (`M/Skills.tsx:48`) and `DiffFile` (`M/parts.tsx:133`) are too, and were exported before this round. | 29 | Remove `export` from the three. |

## Deliberately not done

| Item | Decision | Where |
|---|---|---|
| "It has stopped #50 once", "Large tasks sent back" on rules | "left out (host sends no such numbers)" | HANDOFFS:157, reports/26 |
| Reasons in the tiles: "for a missed edge", "in a long test run" | "say only what the host counts; … are not sent" | reports/25 "Different from the brief" |
| In effect before Fixed by itself | "'Fixed by itself' stands before 'In effect' (pictures; the brief's text said the reverse)" | HANDOFFS:106 |
| Peak today for Builders and Testers | "the host has no such number" | reports/27, HANDOFFS:111 |
| Plan at 90% or more in red | "a plan at 90% or more is amber" | HANDOFFS:111 |
| Older days in By day | "By day lists the last 7 days only. Older days are no longer shown on the page." | reports/27 |
| Dialogs for delegation and access | "delegation and access commands open sections, not dialogs" | HANDOFFS:59 |
| A Retrospective section | "Retrospective is no section any more: Health has 'Looking back', the Plan tab keeps earlier ones" | PLAN §7, decision 14. It does not mention the proposals (E2). |
| "Works on" in Team at 560 px of page or less | "is not shown. The picture cuts these columns in half." | reports/28 |
| One save for Team | "Save sends team, then delegation, then limits; a refused step says what was saved" | HANDOFFS:115 |
| "Left Alone" says 2 folders, canvas 3 | "the page does not count the folder the person is in" | reports/43 |

By day and "Works on" remove something people could see before: name both in the final report.

## Unsure

1. **Unsaved edits are dropped without a word** when another section is opened. `FactoryView.test.tsx` asserts it ("leaves them with the section"), so it is meant by the coder. No owner decision was found. Settled by: the owner.
2. **Tooltips on cells without focus** are for the mouse only: a role's responsibility (`M/TeamPage.tsx:76`), exact times (`M/TeamPage.tsx:408`, `M/Versions.tsx:210`, `M/Edits.tsx:390`), the reason in Skills (`M/Skills.tsx:289`), the tiles of Health (`M/health/Tiles.tsx:15,31`). Package 27 made all of its page reachable by keyboard; the other pages did not. Settled by: deciding whether package 27's rule holds for the whole view.
3. **`registerHealth` subscribes to the store and never unsubscribes** (`M/Health.tsx`, `useFactory.subscribe`). Harmless if the feature is activated once per window. Settled by: checking whether `activate()` can run twice.
4. **Team at 900 px with the Lead's window open**: HANDOFFS:115 asks testers to look. Settled by: a screenshot.
