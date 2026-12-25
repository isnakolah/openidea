# 26 health-rules

Nothing was built, tested, formatted or type checked. Only reading, `grep`, and small scripts that edited my own files and compared text keys and class names. The new tests have never run.

## Files

Changed: `src/features/factory/manage/Retro.tsx` (times, sizes and cost come from `health/retros.ts`; the first column is "Size", was "Work"; `RetroSection` and `RetroPane` still exported).

New, from the brief, in `src/features/factory/manage/health/`: `Rules.tsx`, `Proposals.tsx`, `WordDiff.tsx`, `words.ts`, `TalkBox.tsx`, `LookingBack.tsx`, `rules.module.css`, `Rules.test.tsx`, `words.test.ts`, `TalkBox.test.tsx`; and `e2e/factory-rules.spec.ts`.

New, not in the brief, same folder: `Part.tsx`, `RuleText.tsx`, `ruleWords.ts`, `ruleRows.ts`, `retros.ts`, `Proposals.test.tsx`.

Texts: `text/26.{en,zh,rename,remove}.json`. Nothing to rename or remove.

**`Part.tsx` serves both.** 25's `RowList.tsx` passes `title`, `fact` (translated) and children; all three are props of it. Its `<section aria-label>` and focusable `h2` are what 25's `handOn` looks for. No change needed.

## Checklist

Every line is written. Different from the brief or the pictures:
- The heading over the second side is "New wording" (sentence case, as `DESIGN.md` says for headings); the command is "Use the New Wording".
- Reworded or removed rules that are settings: the row and the field say that the words do not change the setting (addendum 03).
- "It has stopped #50 once" and "Large tasks sent back" of the canvas are not shown: the host sends no such numbers. A rule shows "n tasks have run under it" or before / since.

## Hand-offs done

- 31: the box sends `about.quote.label` = the name, `about.quote.text` = the exact words, `about.of` = the id, `about.place` = `"health"`, for a rule, a proposal and a suggestion. Tested in `TalkBox.test.tsx`. 22's "from Health" and "About “…”" heads read the same fields.
- 03: a refused take-back shows the host's sentence. 14: the placeholder is exactly the one the motion spec looks for. 25: `Proposals` uses `FoldRow` with `becomes`.

## For the integrator

- 01's bindings first: `HealthRule.name/group/text/ranUnder/rewordedMs`, `RuleProposal`, `TalkAbout.place/of`, and the actions are not in `src/bindings.ts` yet.
- Five keys are plural or named messages and go into `src/platform/locales/en.json` and `zh.json`, not `locales/text/`: `factory.rules.ran`, `factory.rules.on`, `factory.lookBack.fact`, `factory.lookBack.nothing`, `factory.lookBack.found`.
- Same key in two fragments with equal values: "Adds a rule for every task", "Ask the Lead About It", "Ask the Lead About It: {name}", "More: {name}" (25), "Lead is reading it" (31).
- "Tasks" is in `text/zh.json` but not in `text/en.json`. It was so before this round; I left it.
- `manage.module.css`: none of the unused classes that 27 and 29 name are mine. `Retro.tsx` uses the same nine classes as before: `answers grow lines muted pane proposal table times two`.
- Run the formatter.

## For 43 (sample scenes)

- `e2e/factory-rules.spec.ts` needs `FactoryRules`, `FactoryRulesLight`, `FactoryManyRules`, `FactoryAsk`, `FactoryProposal`, `FactoryProposalLight`, `FactoryReword`, `MotionHealthAsk`, with the rule names of the canvas (`logic/health.js`, `RULES` and `MORE_RULES`), 5 to 8 rules in `FactoryRules`, and addresses under `example.test`.
- Stores: `useHealthPage.setState({ open | about | draft })` from `manage/health/state`; `useWording.setState({ rule, text })` from `manage/health/ruleRows` for `FactoryReword`. Open rules are local state: `FactoryManyRules` clicks the row "Try it on the small tablet".
- `FactoryAsk` and `MotionHealthAsk`: about "Start with what the guest notices", draft as on the canvas. `FactoryProposal` and `FactoryProposalLight`: the proposal "New wording: Start with what the guest notices" is there and open, with both added and removed words.
- `MotionHealthAsk`: after `askLead` the message needs a delivery `queued` or `pickedUp`, then about 0.9 s later an answer (`replyTo` = the message) and the proposal. Today `sample/client.ts` gives no delivery while the Lead works, so "Lead is reading it" would not show.

## For 15 (or whoever has `sample/client.ts`)

- An accepted new rule gets the id `rule-<proposal id>` there. In the engine it keeps the proposal's id, and the row only travels to "In effect" when the ids are equal. Use `id: proposal.id`, and in `reopenRule` filter by `proposal.id`.

## For 40

- The link "Earlier Look-Backs" runs `factory.plan.retro`. The note in the Plan that the newest one is in Health is yours.

New host sentences: none.

## Not checked

- That it compiles, that any test passes, and how it looks: both themes, 1440, 1100 and 900 px, the motion, and the Chinese page.
- A wording that is being changed stays when the project is switched (`resetHealthPage` does not know it). It is tied to the rule's id, so it shows nowhere else.
