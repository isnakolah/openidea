# fix1-samples

Run: unit tests only. Not run (not allowed): e2e, typecheck, lint, formatter, cargo. So every change to `e2e/`, `playwright.config.ts` and Rust is untested.

## Rows

- **S1 closed.** Every sample scene is opened by a browser test. `e2e/factory.spec.ts` SCREENS got the 13 of the row and 8 more the audit missed (activity). New `src/features/factory/sample/scenes.test.ts` fails when a scene is in no e2e spec. Unit test passes; the screens themselves were not opened.
- **S2 closed.** `sample/scene.ts` has one list `sceneGroups`; the same test fails on a name that occurs twice. The doubled design scenes are gone.
- **S3 closed.** Deleted scenes nobody opened or that equalled another: TaskBuilding, TaskDone, TaskHistory, TaskSmall's `panel` option, DesignBookSmall, DesignChangeSmall, DesignChooseSmall, HealthApplied. Hidden `Task` and `TaskFailed` are now builders `lateInReview()` and `lateFailed()`. `Flow`/`FlowLight` are not a gap: `usage.ts` wraps those of `flows.ts`, which tests use.
- **TicketLong `unfold`: not a gap.** The comment rows are `<li>` in `task/Activity.tsx`, and long comments draw "Show All"; an e2e test depends on it. Kept.
- **G8 closed.** `--border-content` added to `crates/ide-host/src/bin/openidea-plugin/theme-template/themes/harbor-night.theme.json`. `scripts/theme/theme.test.ts` passes.
- **G14 closed, not run.** `playwright.config.ts` sets `reducedMotion: "reduce"`. `motion`, `mobileGestures`, `keptTabSpinner` and `smoothCaret` specs ask for `no-preference`, because they check real animation.
- **E4 closed.** The 20 unused classes are out of `manage/manage.module.css`.
- **T4 closed when merged.** `text2/samples.remove.json`.
- **T5 closed.** One entry, `Show All {count}`.

## Made-up names in tests

[removed]

## Text catalog

`i18n.test.ts`, `webkitCompatibility.test.ts` pass. `textCatalog.test.ts` fails in 14 tests until the fragments are merged; the tree was still changing.

Changed in `src/platform/i18n.test.ts`: five entries that are the same in both languages, and the parameter check now compares each name once and skips the words of a plural.

Other areas, as of my last run:
- **Unknown message keys:** `manage/Health.tsx:267,269` (health), `task/Activity.tsx:176` (activity).
- **No Chinese and in no fragment yet:** manage (`Changed.tsx`, `closing.ts`, `merge.ts`, `saving.ts`, `team.ts`, `FactoryView.tsx:95`, `Usage.tsx:564`, `health/Rules.tsx`), activity (`historyLines.ts`, `workHistory.ts`, `Activity.tsx:594`), `task/checksActions.ts:93`, run (`PlacedRuns.tsx:52,53`, `executors.ts:16,36`, `index.ts:1259`), `browser/EmbeddedPage.tsx:83`, `game/{PinsWindow.tsx:51,PlayView.tsx:273,RoundView.tsx:60,Versions.tsx:50}` (check the last four against `board.rename.json`).
- **Stale and in no `remove` fragment yet:** `Built {when}, in {ref}, by {who}`, `Failed {when}, in {ref}, built by {who}`, and "Run a configuration (hold Shift to debug)…" also in es, fr, ko, pl, pt, ru, tr, zh-TW (run); `The files of {task} could not be opened here`; `Hide the Threads`, `Show the Threads`; and the old history lines (`No comments on it.`, `{what}, by you`, `{what}, from here`, `The ticket was created`, `You created the ticket`, `**{who}** created the ticket`, `{what} **{from}** → **{to}**`, `{what} **{to}**`, `Jira **{status}**`, `Pull request **{id}** opened`, `Pull request **{id}** merged into {branch}`, `You answered **{answer}**`) (activity).
- `shared/names.ts` builds a lookbehind in a `new RegExp` string, which the WebKit check does not see. The project rule forbids it.

## The integrator must

1. Merge `text2/`. `scratch/impl3/merge-text.mjs` accepts only numbered fragments in `text`, so adapt it. Several areas remove the same keys as `samples.remove.json`; that is fine.
2. In `src/platform/locales/textCatalog.test.ts` add to `UNTRANSLATED`: `history`, `check`, `Initial commit`, `indeterminate`; to `UNCHECKED_FILES`: `src/features/factory/task/commit/testSheet.ts`.
3. Run `cargo test -p ide-azure-devops -p ide-jira -p ide-browser -p ide-workspace` and the `factory::review` tests of `ide-host`.
4. Run `cargo fmt --all` and the frontend formatter: shorter names may fit on fewer lines.
5. Run `pnpm gen:theme-docs` (no change expected), typecheck, lint, and all of `e2e/` because of the motion setting.
6. Re-run `scenes.test.ts` last. A scene somebody adds later must go into SCREENS.
7. When activity removes the old history lines, drop their entries from SAME_AS_ENGLISH in `i18n.test.ts`.

## Testers

The newly opened screens in `e2e/factory.spec.ts`, and every spec that waits for an animation.

## For the translation table

`Show All {count}` → 显示全部 {count} 条.

## For the docs

Nothing.
