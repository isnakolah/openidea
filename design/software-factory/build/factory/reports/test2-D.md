# Test round 2, track D: the Factory view (and scene FactoryUpgraded)

## Tested
- Sample page on `localhost:1462`, frozen commit `63532dbca`, in **Chromium**. The WebKit browser for Playwright is not installed, so look, line breaks and clipping are not proven in WebKit.
- The `Factory…` scenes, `MotionHealth`, `MotionHealthAsk`, `CommitTeam`, `CommitRules`, `CommitHealth`, `FactoryUpgraded`, and `Retro` (for look-back proposals). Not every scene in every theme and width.
- All eight sections with the arrow keys at 1440, 1100 and 900, both themes. No sideways scroll, no overlap of rail, header and content, no uncaught errors, no row moved on hover.
- Unsaved edits (limits, team, rule wording), conflicts, leave dialog, limits input, Health accept/refuse/undo, Access revoke/undo, Chinese.

Behaved as expected: drafts survive section and Work-view switches; the rail marks them; Save and Discard (with Undo) work; a field changed meanwhile is named and Save is off until Keep Mine / Take the New Values; closing asks once with focus on Cancel; its Save saved two sections.

## Not tested
- Desktop app, real host, motion and Reduce Motion, window close and project switch.
- Approve/Decline/undo of a look-back proposal: the sample answers "The sample does not do this".
- FactoryUpgraded: "Undo the Start…" off with its reason, and a layout or keymap saved by the previous version.

Pictures are in `scratch/test2/D/` (short names below).

## Bugs

**1. blocks. Esc on an open drop-down in Team's edit form throws away the whole form.**
Scene `Factory`, 1440, dark; every time.
Steps: Team and delegation → Edit → set Builder "At once" to 4 → open "Effort" of Tester → Esc.
Expected: only the menu closes, as in Limits and use.
Actual: menu and form close, all changes and the unsaved mark are gone, "Your changes are discarded." The Undo in that notice lasts about 12 s; after that the changes are lost. Same with Model, Fallback, How many, Larger than, Finished work, Review date (7 of 7 tried).
Pictures: `esc1-menu-open.png`, `esc2-all-gone.png`.

**2. wrong. Edit on Team and delegation drops the keyboard focus.**
`Factory`, 1440; every time.
Steps: Tab or focus to Edit → Enter.
Expected: focus on the first field (Limits and use does this).
Actual: focus on the Work view's container; the next Tabs go to Board, Standup, Design, Browser…; the 11th reaches the form.
Picture: `team-edit-focus.png`.

**3. wrong. Limits and use says "3 starts wait" but not which, and offers nothing to do.**
`FactoryFull` (also `FactoryUpgraded`, "2 starts wait"), 1440 dark, 900 light; every time.
Expected: the names, Start Now, Do Not Start, on this page.
Actual: only the orange words in the Memory row; hover and click give nothing more. Names and both buttons exist only in the status-bar Limits popup. The notice's "Open Limits" leads to the page without them.
Pictures: `full-row-clicked.png` (page), `full-status.png` (popup).

**4. wrong. Access given stays English in Chinese: "Edit", "Run".**
`Factory` set to `zh`, 1440 dark; every row.
Expected: 编辑, 运行. Actual: "Run chromium", "Edit src/shared/Clock.cs" under the column 内容.
Picture: `zh-3.png`.

**5. wrong. Sources at 900: the "Add Source…" button reads "A…".**
`Factory`, 900, both themes; every time (the button is 45 px wide).
Also: the heading of the next column is "What it re…" with nothing under it, and the subtitle is "Where the factor…".
Picture: `sec-900-dark-7.png`.

**6. rough. Health at 900 cuts titles and reduces rules to fragments.**
`Factory`, `FactoryManyRules`, 900, Lead window open; every time.
"Asks you for the same per…", "Finished work waits for a Te…", "The Tester could not run th…", tiles "Wait for a Te…", "5 for the same …". In "In effect" the rule's text shrinks to single characters after the title ("|", "'", "A", "D..").
Pictures: `sec-900-dark-0.png`, `sc-FactoryManyRules-900-dark.png`.

**7. rough. Team and delegation cuts its own explanations, also at 1440.**
Every time. 1440: the Committer's "Chosen by the model" ("Chosen by …" while editing), "for one attempt, when the work need…". 900: "you approve…", "then nothing new starts u…", "and a…", "a test goes with the co…". Only a mouse hover shows the rest.
Pictures: `sec-1100-dark-2.png`, `sec-900-light-2.png`, `sc-CommitRules-1440-dark.png`.

**8. rough. An opened "New rule" suggestion has about 200 px of empty space.**
`FactoryNewRule`, 1440, both themes; every time, also after closing and reopening. Not at 900.
Expected: the answers right under the two lines of text. Actual: a 250 px tall block with a green bar running down it.
Picture: `newrule-late.png`.

**9. rough. "Looking back" shows cut raw model ids.**
`Factory`, `FactoryRulesLight`, 1440; every time. "claude-opu…", "claude-sonn…" (`Retro`: "Sonnet…"), beside free space. The rest of the IDE says "Opus 5.6".
Picture: `x-FactoryReword.png`.

**10. rough. Other text cut at 1440.**
Tile "5 for the same per…"; Access given "Edit src/layout/Shell.r…", "1 file changed, its tests …" while the table is 730 px wide; look-back title "Keep one Tester free while a High card is being b…"; Skills tile "Nobody had to star…" (`Retro`).
Pictures: `sec-1440-light-3.png`, `retro-health.png`.

**11. rough. An accepted check becomes a rule whose name breaks mid-sentence.**
`Factory` → Add the Check (also `FactoryApplied`); every time.
Actual: name "Add a check to every new…", line "task: “Tested at each edge of a range it changes”."
Picture: `applied.png`.

**12. rough. At 900 "unsaved" and "something waits" are the same dot in the rail.**
`FactoryUnsavedNarrow`; every time. Health (3 suggestions), Your edits (1) and Limits (unsaved) all show a like dot; only the corner differs.
Picture: `FactoryUnsavedNarrow.png`.

**13. rough. A broken file pattern is saved without a word.**
Team → Edit → "Never goes in" → `[abc, *.pem` → Save.
Expected: told that `[abc` is not closed. Actual: saved. `**` is accepted too. (`/etc/passwd` and `..\x` are refused.)

**14. rough. "Show Who Is at Work" shows no tooltip on keyboard focus.**
Team and delegation, Tab to the icon button; hover does show it.
Picture: `who-focus.png`.

**15. rough. "Stop Doing That" answers "Stopped. Nobody is told this any more."**
`Factory`, Fixed by itself. The sentence does not say what stopped.

## Sample data only (the scenes disagree with themselves)
- Add One says "Three Testers from now on", yet Limits and Team still show 2, so "every number that must change" can't be checked.
- `FactoryUpgraded`: Health lists 6 suggestions; rail, Factory tab and Lead say 3. `Retro`: 3 listed, no count anywhere. The host's code does count look-back proposals (`crates/ide-factory/src/engine/view.rs:414`).
- The Team page opened by "Show Who Is at Work" says Lead Fable 5.2 and Builders Sonnet 5.6 (four at work); the Factory's table says Opus 5.6 and 3 at once.
- English left in Chinese that comes from sample text: cleanup lines ("Build caches", "Nothing used them for a day"), role tooltips except the Committer's, access "until this run ends" and "2 of 5 checks so far", rules, repair text, task titles.

## Suggestions
- **Say which keys discard.** Esc in a wording box or a limits field also throws the draft away (the button's tooltip says so). Keeping a draft that was left and reopened, and closing only the form, would avoid losing typed text to one key.
- **Put the waiting starts under the limits table** (bug 3), with the same two buttons as the popup.
- **Offer Undo after Approve and Decline of a look-back proposal.** By the source (`manage/health/LookBackRows.tsx`) the notice has none, while the heading promises "can be taken back". Not exercised.
