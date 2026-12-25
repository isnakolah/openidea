# fix2 models

**State:** frontend done, own vitest files run. Rust was written by reading only: never compiled, no Rust test was run. No app, e2e, typecheck or lint was run.

## Cause
- `default_team()` in `crates/ide-factory/src/setup.rs` names the 5.6 generation for every role and nothing compared that with the account.
- `open_session` and `perform` in `crates/ide-host/src/factory/runner.rs` treated a model restriction error like an outage: the same model was tried again, three times for each task. When the error came inside a turn, the fallbacks were never reached.
- `KNOWN` in `src/features/factory/manage/team.ts` was a fixed list of four. An id could be typed into the menu's search field, but nothing said so.

## Where the list comes from
- Host command `factory_models(again)` (trusted) in `crates/ide-host/src/ops/factory.rs`, on `crates/ide-host/src/factory/models.rs`. It reads the agent chat's own catalog through the new `AgentManager::models_now`.
- For Claude: Claude Code is started once and gets the `initialize` and `get_settings` control requests. No prompt and no session, so no tokens. Any network call is Claude Code's own.
- Cached 15 minutes per project and launch settings, and kept on disk (`models.json`). After a failure it is not asked again for 30 s. Dropped when a start is refused a model (`forget_models`); the refresh button asks at once.
- Offline: the last answer is used and marked `failed`. With no earlier answer the menu shows `KNOWN` and one line says the check failed.
- **Not verified:** that Claude Code's list leaves out restricted models. If it does not, the first refused start corrects it: the refused model is remembered and taken off the list.

## What changed
1. Menu: the account's models newest first; a model that is not there stays, with a warning mark; "Other…" becomes a field (Enter keeps, Esc restores; focus returns to the menu). `KNOWN` gained `claude-opus-5-5`.
2. "Set All To…" and a refresh button in the head of the team's table. All roles on Claude, Committer included, are set in the draft; one Save.
3. Warnings: count and tooltip on the Team entry, one note on the board with "Choose a Model", one line in the setup's team step.
4. New team: `models::fit` (pure) keeps each preferred model when it is there, else newest of the family, else first fallback there, else newest of all. `Setup.modelPicks` says which and why; the setup shows that in a tooltip.
5. Refused model: remembered for the team (`Book.refused_models`), never started again; the role's next fallback goes on at once. With none left the work waits, the person gets one notice for the whole team, and no "failed three times" question. It is lifted when the person names the model anew, or on refresh when the agent lists it.

## Tests
Run, passing: `shared/models` 9, `manage/TeamPage` 30, `manage/FactoryView` 22, `manage/manage` 68, `manage/drafts` 14, `manage/hostText` 4, `board/Notes` 3, `board/Board` 49, `board/notify` 14, `setup/Review` 2, `setup/setup` 27, `setup/hostText` 3, `sample/client` 25, `sample/scenes` 2 (all under `src/features/factory/`).

**Failing until the texts are merged:** `shared/hostWords.test.ts`, 2 of 66: "has English and Chinese for each" and "says that the account does not have a model". The second passed in a temporary copy with my Chinese texts loaded. After the merge both should pass, but "has English and Chinese for each" was not tried that way.

Written, never run: 5 in `crates/ide-factory/src/models.rs`, 3 in `engine/tests.rs`, 1 each in `setup/tests.rs`, `runner.rs`, `ide-host/src/factory/models.rs` and `ide-agent/src/native/claude/settings.rs`.

## New host sentences (rules added to `hostSentences.ts`)
- `The team needs another model` / `{who}: {model} is not available for your account. Choose another one in Factory › Team.`
- `Waits for another model: {model} is not available for your account` (with a full stop as a card's line)
- `The usual model is not available for your account.`
- `Ready. Starts when the Builder has a model of your account.`
- Not in the rules: `{model} is not available for this account. Name another model` (error to the Lead), `Your model is not available here. You go on with another one.` (to the agent).

## For others
- **lead:** read `FactorySnapshot.modelTrouble: ModelTrouble[]`, each `{ role, model, instead: string | null, sinceMs }`. The Lead can't answer when an entry has `role === "lead" && instead === null`; `leadNeedsModel(factory)` in `src/features/factory/shared/models.ts` says so. Way out: `executeAction("factory.manage.open", { section: "team" })`. Your `lead_failed` also gets the message, which is then "Waits for another model: …".
- **create:** the New Factory Project dialog is untouched; its team gets fitted models through the same review.

## For the integrator
- `pnpm gen:bindings`: new `FactoryModels`, `FactoryModel`, `ModelTrouble`, `ModelPick`, `ModelPickReason`, `commands.factoryModels`, `FactorySnapshot.modelTrouble`, `Setup.modelPicks`, `AgentConfigValue.resolved`. Typecheck fails before that. Afterwards, fixtures that build a whole snapshot may need `modelTrouble: []`.
- Merge `text3/models.*`. `src-tauri/tests/commands.snap` has the new line. `cargo fmt` is needed (long lines in `models.rs`, `discovery.rs`).
- Look first when compiling: closures borrowing `c.state` in `engine/team.rs` (`set`, `keep_to_allowed`); the `Stopped` / `IdeError` conversions in `with_a_model` in `runner.rs`; the `known` closure in `models::fit`; `Agents { factory }` literals in `committer.rs` and `own.rs`.
- `src/features/factory/setup/Review.tsx` has an oxlint exception for a focusable `<span>`; check the rule name.
- `runner.rs`, `engine.rs`, `discovery.rs` and `client.ts` also hold other coders' edits.
- A discovery test on a computer with Claude Code installed may now start it once.

## For the tester
Scenes, all in `SCREENS` of `e2e/factory.spec.ts`: `FactoryModels`, `FactoryModelsLight`, `FactoryModelOther`, `FactoryModelsUnknown`, `FactoryModelsUnknownNarrow` (900 px), `ModelMissing`, `ModelMissingLight`, `ActivationModels`. Only their construction was tested; nobody has looked at them.
In the app, with an account that lacks one of the default models:
1. Start a new factory: the team step names models the account has, with the reason in the tooltip.
2. Factory › Team › Edit: open a model menu, try "Other…" with Enter and with Esc, then "Set All To…" and Save.
3. Save a model id that does not exist for the Builder, with no fallback, and start a task: one notice, the board's note, no retries. Choose a real model: the task goes on.
4. Do the same for the Lead and write to it.
5. Go offline and press refresh: one line, the menu still works.

## Facts for the docs
A new team uses the newest models your account has. Factory › Team lists them, accepts any other id, and marks what is not available. A model your account refuses is not tried again; the role's next choice is used, and without one the work waits for you.

## Design decisions
1. Differs from the task: the "Couldn't check…" line with its retry stands under the table, not in the menu; one line serves all menus, and refresh in the head is hidden meanwhile.
2. The board's note also appears when a fallback stands in; its second sentence differs.
3. The Committer never waits: it ends on the agent's own "sonnet".
4. While the Lead has no model, the "not answering" note and notification stay away; the model notice says it.
5. "Set All To…" also removes the chosen model from each role's fallbacks.

## Limits
- No agent gives this error a type, so its words are read (`models::refused`). A new wording would count as an ordinary failure again.
- No table of prices, context sizes or effort by model id was found in `src` or `crates`, so nothing was copied for Opus 5.5.
- Ids of another form (such as a cloud provider's) are compared as plain text.

## For the translation table
"available for your account" = 你的账号无法使用 (negated); "next choice" (fallback) = 备选模型; "Set All To…" = 全部设为….
