# 29 record-sections

Nothing was run: no type check, tests, formatter, lint or browser.

## Files
- New: `src/features/factory/manage/{records.tsx,records.module.css}`. `records.tsx` has what the four sections share: a row that opens, the task link, notices, and where the focus goes.
- Changed: `manage/{Edits,Versions,Skills,Sources,Memory}.tsx`, `manage/manage.test.tsx`.
- Text: `29.en.json`, `29.zh.json`, `29.rename.json` (3), `29.remove.json` (22). The three renamed keys are also in both text files, so merging twice does no harm.

## Checklist
All lines are done, with these choices:
- Sources says "Read again about every 15 minutes", not the canvas's "every minute": 15 is what the host does.
- The pull request column is drawn only when a version came by a pull request.
- Attaching an edit has no Undo: the host can't take it back. Turning a skill on has none when that turned off another skill of the same name.
- "at least 40" is said when all 40 remembered uses are in the last 7 days. A skill used only by name says "not counted": the host does not count those uses.
- Your edits reads every open task, one after the other. Before, only the open task and tasks already read were shown.
- The explanations of the answers to "Where does this edit belong?" are tooltips now.
- The skills of the project and your own are one table, the project's first. Where each is from is behind its row.
- In Settings the two views have no `PageHead` (`page` prop), as the settings page has its own title.

## For the integrator
- Merge the texts before running tests. The plural keys `factory.skills.times`, `factory.sources.new` and `factory.sources.changes` belong in `locales/<locale>.json`, not in `locales/text`.
- Gone: `showWorkspaceOf` (`Versions.tsx`), and the exports `taskFor`, `editOf` (`Edits.tsx`) and `Difference` (`Sources.tsx`). Nothing in `src/` or `e2e/` imports them.
- `manage.module.css`: `.choices`, `.readAt` and `.stack` have no user in my files now. A search also found no user for `.bar .full .legend .meterLine .meters .peak .peakMark .reserved .warning .wide`; check after 25 to 28 are in.
- `manage.test.tsx`: the frame's three expectations are in (`editInDialog("limits")`, two times `"health"`). The tests of `RetroSection` are unchanged; if 25 changes or removes it, they follow 25.

## For package 43
Worth a picture in both themes, wide and with the page under 560 and 440 px: a question with a suggested task, a row open in each section, a name conflict and an update in Skills, a failed and a not signed in source.

## Host sentences
None new.

## Not checked
Types, tests, formatting, lint, knip. Not seen on screen: both themes, the narrow widths, an edit travelling to "On a task", rows opening, and the focus after an action.
