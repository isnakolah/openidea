# 43 · Sample data and scenes: the Factory view and the setup page

Nothing was run: no build, type check, test, lint, format or browser. By reading only, with a small script: no import cycle in `sample/`, every name my files import from `sample/` exists, and `e2e/factory.spec.ts` opens 165 scenes with no name twice. The new files need the formatter.

## Files
In `src/features/factory/sample/`:
- New: `rules.ts` (rules, proposals, the look back), `factory.ts` (the snapshot of Work › Factory and what it answers), `scenes/factory.ts` (`factoryScenes`), `scenes/setupPage.ts` (`setupPageScenes`). Not in the brief's list: `factory.ts`, `setupPlan.ts` (what is found while the project is read, and the plan), `setupWay.ts` (reading, corrections, start, undo).
- Changed: `health.ts`, `limits.ts`, `talk.ts`, `scenes/setup.ts` (follow-up of package 32: `Enable` and `Rebuild` are gone, `Activation` is a project from an idea). Left as they were: `manage.ts`, `lead.ts`, `lead.test.ts`, `setup.ts`, `scenes/manage.ts`, `scenes/lead.ts`, `kindsTwo.module.css`.
- `e2e/factory.spec.ts`: five new areas in `SCREENS`; `Enable` and `Rebuild` are out of `setup`; its other tests are unchanged.
- No text fragments: the sample adds no text that goes through the catalog.

## Scenes
Dark at 15:12 unless the name says Light. Specs: H `factory-health`, R `factory-rules`, L `factory-limits`, T `factory-team`, S `factory-sections`, M `motion`, P `factory-setup`, Q `factory-setup-plan`. Every scene is also opened by `factory.spec.ts`.

| Scene | Spec | Holds |
|---|---|---|
| Factory | H R S | Health, nothing open: suggestions edge, permission, waiting; both repairs; 7 rules in effect; a look back at #33 to #46 |
| FactoryOpen | H | The same with the row `edge` open |
| FactoryLight | H | Factory in Light |
| FactoryApplied | H | The check was agreed to and is the first rule; the notice with Undo |
| FactoryRules, FactoryRulesLight | R | The rules in view; in Light the one about guests is open |
| FactoryManyRules | R | 14 rules, the tablet rule open |
| FactoryAsk | R | The rule about guests in the box, with a draft |
| FactoryProposal, FactoryProposalLight | R | New words for the rule about guests, the row open, the talk about it; Light without the Lead's window |
| FactoryNewRule | none | A proposal for a rule that does not exist yet. Extra, not in the brief |
| FactoryReword | R | The payments rule being reworded |
| FactoryLimits, FactoryLimitsLight | L | Limits with the agents' own numbers, places, costs, days, record |
| FactoryLimitsNarrow | L S | The same, `width` 900, the Lead's window open as in the picture |
| FactoryLimitsEdit | L | The limits as fields |
| FactoryFull | L S | Memory at its limit; three starts wait, the first is the person's |
| FactoryTeam, FactoryTeamEdit | T | Lead, 3 Builders, Committer, 2 Testers, Reviewer; what the Lead decided lately |
| FactoryAccess | T | One access active, two ended, one refused, one taken back, and the standing permission from Health |
| FactoryCleanUp | see "For package 27" | The Clean Up dialog with "Saved uncommitted files" (a long path) and the offer of old ones; #46 has a receipt with that line |
| FactoryUpgraded | none | See below |
| CommitHealth | H | The row `ignore` first and open, 4 suggestions |
| MotionHealth | M | The row `edge` open; Add the Check works |
| MotionHealthAsk | R | The draft in the focused box. Sent: the Lead has it, 0.9 s later the answer and the proposal |
| SetupFind | P | Search Everywhere with "factory" |
| SetupSettings | P | Settings › Software Factory, not a factory |
| SetupStart | P | The start page; the button reads the project from the first step |
| SetupReading | P Q | Step 5 of 8, Card deposits there. Goes on every 700 ms, not under reduced motion; Stop and Go On work |
| SetupReady, SetupReadyLight | P Q | The plan: 3 team cards, 6 of others, 38 finished, all 9 facts |
| SetupCard | Q | The popover of Card deposits |
| SetupStarted | P | The running board a moment after the start, which can be undone |
| SetupUndoLight | P | The same with "Undo the start?" open |
| SetupNoGit | P | No repository, 214 files in the first commit; then 4 cards |
| SetupRemote | P | On shop-server, no agent there |
| SetupTool | Q | .NET 9 is missing, its popover open; trying again passes |
| SetupFailing | Q | 2 of 311 tests fail, the repair is first in the plan, its popover open |
| SetupNothing | P Q | No open work; the Lead's question makes the first card |
| SetupNarrow | P | The plan without the Lead's window, `width` 1000 |

The plan carries out: hand over, leave alone, do first, order (with `undoFirst` and `toTeam`), same as, not part of this, take off, add, commands, Try It, followed files, limits, team, finish, the Lead's question, and the Undo of each. Health carries out every answer and its Undo, `ignore` too.

`FactoryUpgraded` holds the board's tasks plus one marked done and one held for memory, pages without overview or commit groups, one Committer, no start and no setup, rules without a name, waiting starts without `state`. Package 46 read it and found it right. Its notice is now the real one of `board/updated.ts`: the scene answers `upgraded()` once with a made-up path, and the notice shows about two seconds later.

## Different from the brief or the pictures
- The sample day stays 22 December for all scenes, so some days and dates differ from the canvas by a day or two (spend "since 16 December", canvas 17).
- Left Alone says "2 folders", the canvas 3: the page does not count the folder the person is in.
- In the Factory scenes #44 and #48 stand in Building, as the picture's "3 of 3 Builders" needs. The board scenes have them elsewhere.
- The Lead's words before the start follow the host's sentences where the canvas differs ("Planned as #1. I write its checks once you start.", "2 tests fail today, so they come first.").

## For package 15 (`sample/client.ts`)
Nothing is needed for my scenes: they answer through `answers`. The general client still lacks these, so a scene without its own answers does not do them: the setup edits `order` and `correct`, a card made from `answerQuestion`, `first` that also hands the card over, a reading that goes on, a factory after `activate`, and the actions `setTeam`, `setDelegation` and `cleanUp`. `setupWay.ts` and `factory.ts` have the code to move there if wanted.

## For package 27 (`e2e/factory-limits.spec.ts`)
```ts
test("the cleanup says what was saved and offers the old files", async ({ page }) => {
  const done = await open(page, "FactoryCleanUp");
  const question = page.getByRole("dialog", { name: "Clean up finished work?" });
  await expect(question).toContainText("Saved uncommitted files");
  await expect(question.getByRole("checkbox", { name: /^Also remove saved uncommitted files/ })).not.toBeChecked();
  done();
});
```

## For package 29
No new scenes for your sections. `FactoryAccess` has a row in each state; own edits (with a suggested task) and a skill update are in every `Factory…` scene, one click away. A failed and a not signed in source are not: the older scene `Sources` is the place for them.

## For package 42
- `CommitHealth` is mine and is spread after yours. `CommitTeam` and `CommitRules` are yours: `ordersFactory(health)` and `factoryAnswers` in `sample/factory.ts`, `sevenDays()` in `sample/health.ts`; fields with `useSection.setState({ editing: "team" })` after the section is open.
- `e2e/factory.spec.ts` opens your 11 Commit, 20 one-page and 8 Motion scenes by name.

## For the integrator
- After package 32's removal nothing in `src/` or `e2e/` uses the scenes `Enable` and `Rebuild`, the removed store fields or the removed files. `historyReading` in `sample/setup.ts` stays: only `setup/setup.test.tsx` uses it now, so look at it if knip complains.
- Asked for by package 46: `upgraded` in `sample/client.ts` (answers `null`) and in the list of `sample/client.test.ts`, both package 15's files. `client.ts` needs `commands.factoryUpgraded`, so regenerate the bindings first.
- `src/bindings.ts` was not regenerated: the types come from the Rust contracts.
- For `client.test.ts`: `setupPlan.ts` imports `factory.ts` for the team and the delegation.
- `mine()` in `setupWay.ts` answers only while its scene is the current one.

## Not checked
Everything on screen: both themes, the widths, focus, scrolling to the rules, the popovers that scenes open, the timing of the reading and of the Lead's answer. No spec was run against these scenes.
