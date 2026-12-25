# FC: what the window knows (client, store, pace, rows, sentences, sample)

## Not done, or different from the plan

- **Nothing was run.** No typecheck, lint, format or test. A few lines are over 120 characters: run the formatter.
- **Nothing calls it yet.** The store works only after `startFollowStore()`; FE has to call it (text below).
- **No scenes and no Playwright spec**: FC owns no board. The scenes are FD's, FE's and FF's; the story and the switches for them are in `sample/follow.ts`.
- **"left 3 files out" needs one thing from FB.** A light step has no field for it. `did()` reads it from `of` on a `Commits` step: `{ done: files in commits, all: all files sorted }`. Without it the sentence is "Made 2 commits". (`evidenceOf` still gives "2 commits".)
- **Extra fields in `FollowState`**: `shown` (the step in the picture; in Live it is where the pace has come to) and `seenMs` (when the person last looked, for "While you were away"). Stored is only `{ target, seen, atMs }`, as the contract says.
- **`FollowRow.number` is `number | null`**: `null` after nine, and for planned work that is about to start (the board's "#53" row). For such a row `isFollowable` is false: a press opens the task, and it has no face at the top.
- **A parent**: `follow({ type: "task", task: parent })` becomes `{ type: "everyone", partsOf: parent }`. Pass `partsOf` to `followRows`. `parts` and `partOf` are not in the bindings; `rows.ts` has a small type `Parted` for them.
- **"n new" counts what was not seen**, not what lies after the step in view. Going back from Live is Behind with 0 new: show Catch Up without a count.
- **"quiet for 6 min" is not said while a step runs**: a long test run is not silence. Nor for the Lead.
- **A refused model is "failed" only when nothing takes its place** (`instead` is null and the member does not work) or the member does not answer. When the team goes on with another model, the state stays Live.
- **A question of the Lead about no task** has no row and no "asks" state: S5 only speaks of a task's decision.
- **Everyone's order inside a group is the newest task first** (highest number), so no step moves a row.
- **A window that was hidden for 10 min with 4 new steps** comes back Behind instead of jumping to the newest. S5 does not speak of this case; the design's "back after 25 minutes" needs it.
- The board's own sentences ("Places an order at 22:30") can't be made from verb and object: the sample says "Runs shop order --at 22:30".

## Files (all new)

`src/features/factory/follow/`: `types.ts`, `kind.ts`, `client.ts`, `pace.ts`, `model.ts`, `rows.ts`, `sentences.ts`, `hostDoing.ts`, `store.ts`, `testing.ts` (steps for tests), and tests. `src/features/factory/sample/follow.ts` and test. Texts: `scratch/impl4/text/FC.en.json`, `FC.zh.json` (137 each; the keys with `factory.` go to `locales/{en,zh}.json`, the others to `locales/text/`).

No earlier report (1A to 1G) asks for a change in these files.

## The typed client

`follow/client.ts` calls `factory_follow { target, request, onEvent }`, `factory_steps { task, before, limit }`, `factory_step { task, step }`, `factory_step_picture { task, step }` by name. After `pnpm gen:bindings`: use `call(commands.factoryFollow(...))` and so on there, and make `types.ts` re-exports of `@/platform/ipc`. Enum values are camelCase (`handOver`, `kept`).

## For FD and FE

| Need | Use |
|---|---|
| Step and body in the picture | `stepInView(state)`, `state.bodies.get(step.id)`; no body with `step.body === "kept"` means it is still loading |
| Live, Behind, new | `isBehind(state)`, `newSteps(state).length` |
| Scroll, select, press | `hold()`, `showStep(id)`; the newest step is Live again |
| `{ task, step }`, `{ task, atMs }` | `follow(target)`, then `showStep(step)` or `showMoment(atMs)`; both wait for the first steps |
| Leaving the tab, for whatever reason | `leaveFollow()`: holds, and lets a done task go |
| The look, the narrow list | `setLook(open)`, `setList(open)`; closing the look lets a done task go |
| Earlier steps in the list | `state.more`, `loadEarlier()` |
| While you were away | `wasAway(state, now())`, `awayRows(steps, seen)` → `{ step, failed }`; the words are `did(step, tx)` |
| A row of the list | `said(step, tx)`; red with `isFailed(step)` |
| Who did a step | `memberOf(factory, step)`, also for the Committer and for somebody who left |
| "Two starts are ahead of it" | `aheadOf(factory, start)` |
| Silence in the line | `quietOf(step, member.sinceMs)` |
| Pictures | `followClient().picture(task, step)`; the sample's is an SVG |
| "Nobody is working" | only when Everyone is shown: an idle Lead gives "nobody" for a missing card too |

- `state.now` is filled only while Everyone is followed. For the faces at the top while one task is followed, pass its last step: `followRows(factory, steps.slice(-1))`; the others show what their card says.
- Sample: `tellSteps({ 52: 7 })` sets how far a story is told (5 without it), `tellNext(52)` does the next step. Members: Builder-5, Committer, Tester-2, Reviewer-1 on #52; the others as in `sample/board.ts`. Follow #52 only in a scene whose card has `people` or a member at work.

## Changes needed in others' files

- **FE, `follow/activate.ts`**: `import { startFollowStore } from "./store";`, call it in `activateFollow` and its result when that ends.
- **3F, `shared/hostSentences.ts`**: as in "Hooks": `import { HOST_DOING } from "../follow/hostDoing";` and `...HOST_DOING,`.
- **FB**: `of` on a `Commits` step as above; `count` on a failed `Build` step as its number of errors gives "The build failed, 2 errors". The English of `words.rs` must be the patterns of `hostDoing.ts`, else `hostWords.test.ts` fails.
- **FF**: "Stop Following" is 停止关注 in Chinese today, the word for Jira. My fragment changes it to 停止跟随: merge it over the old one.

## Contracts

S5, S7 (window), S10, S11 (story) followed, with the additions above. S6: `kind.ts`, `rows.ts`.

## Tests (all unrun)

`pace`, `model` (the S5 table), `rows`, `sentences` (every verb in both tenses), `hostDoing`, `imports` (the four files name nothing that moves the window), `store` (pace, hold, turn, bodies, gap, reload, done, gone, other project, older host), `sample/follow`. `hostDoing.test.ts` and `textCatalog.test.ts` pass only once the fragments are merged.

Least sure of: `store.test.ts`, which mixes fake timers with promises and shares `useRemote`.

## For the integrator

1. Merge the fragments, then `pnpm vitest run src/features/factory/follow src/features/factory/sample/follow.test.ts`.
2. `pnpm knip` complains until FD, FE and FF are in.
3. "Runs {command}" fits any text that starts with "Runs", so a member's own words with that beginning get a Chinese first word on a card.
4. Try Follow against an older `openidea-server`: it should say that the host has to be updated.

## Manual test (with FD and FE)

Follow a task at work; hold a step and count what comes; Catch Up; reload the window: the line is back as Behind and no tab opens; cut the connection of a remote host: "Reconnecting" with the picture still there, then it goes on; open another project: nothing of the first is left; go back: it is.

## For the docs

A step stands at least 1.8 s. What is followed belongs to the window and is kept for each project. After 10 minutes away with 4 or more new steps, at most four lines say what happened.

## Second pass, after FB (nothing run)

- **Older host**: `isOlderHost` goes by the words `command … is not available remotely` anywhere in the message, whatever the kind. New `client.test.ts`.
- **Who is asked**: "Asks you", "Asks the Lead", "Asks Tester 2", and the same for the past. Differs from FB's text: the Lead has a sentence of its own, and a member is called by the window's word for it.
- **Texts held back**: `isWithheld(step)` and `hasSecret(step)` in `follow/model.ts`. Such a step is said by its verb and, for a file, the name from its path ("Edits OrderService.cs", "Runs a command"); a held-back question is "Asks a question". When it is written again with its texts, they and its body are taken.
- **For FD**: show the lock and "Hidden: it looks like a key" only for `hasSecret(step)`, never for `step.hidden` alone. For `isWithheld(step)` show kind, path, numbers and state, and no sentence about content.
- **A step written again** replaces the earlier one and is not counted as new (test). Found while checking: the body of a step that was already over was never loaded again, so an edit joined to it later kept the old diff. It is loaded again now (test).
- **Types**: names, `null`s and enum values of `types.ts` compared with `steps/model.rs` by a script: all the same; times are `number`. `StepNote.path` is `""` for a note on the whole change.
- Six new texts in the fragments: 137 each now.
- Limits: once FB gives up after 10 s, a step looks held back for good; the window can't tell the two apart. A secret file that comes without a name would look held back too, but FB sends its name.
