# FD: the Follow tab

## Not done, or different from the plan and the boards

- **Nothing was run**: no typecheck, lint, format, test or app. The layout was never seen on a screen.
- **Nobody at work: the button is "Open #53"**, not "Start #53". There is no action that starts planned work now.
- **The Take Over icon is `role-person`**: there is no hand in `icons.tsx`. "Back to My Work" has `hide`, tokens and the narrow steps button have `layers`.
- **`WriteBox`, `DecisionLine` and `MotionGroup` are not used**: the message box is one line, and a `DecisionLine` is too wide for the 264 px list. Decisions there are one cut line with the reason in the tooltip and an undo icon. A new step appears without motion.
- **"212 earlier lines"**: lines above the last 300 are shown in place. For lines the host did not keep it is plain text, and a button to the console only when the run is one of the IDE.
- **"Write to the Lead" opens the Lead's own talk box.** Words to the Committer go through `askInTask` ("The Lead passes it on").
- **"Read" needs a delivery.** A message without one shows its time.
- **Only the hand holds the picture**: wheel, touch, keys, dragging the scrollbar, or selecting text. A scroll the picture makes itself never does.
- **The newest step is Live**: turning forward to it goes back to now (FC's store).
- **No made-up numbers**: tokens are the sum of the task's sessions and are missing where that is unknown.
- **A project that can only be read** (`isFixed`) shows everything and has no control that changes something.
- The reason and next step of a member are cut after two lines.

## Files (all new)

In `src/features/factory/follow/`: `FollowTab.tsx`, `Who.tsx`, `Everyone.tsx`, `Task.tsx`, `Stage.tsx`, `Rail.tsx`, `Foot.tsx`, `Note.tsx`, `Away.tsx`, `Say.tsx`, `Nobody.tsx`, `stepIn.ts`, `follow.module.css`, `bodies/{Read,Lines,Run,Tests,Build,Page,Commits,Plan}.tsx`; tests `FollowTab.test.tsx`, `Rail.test.tsx`, `stepIn.test.ts`, `bodies/bodies.test.tsx`.
Also `src/features/factory/sample/scenes/follow.ts`, `e2e/factory-follow.spec.ts`, `text/FD.{en,zh}.json`.

## Contracts

S5, S6 and S11 followed. `FollowTab({ input })` never calls `leaveFollow()`. The lock is there only for `hasSecret(step)`; `isWithheld` shows the head and an empty body; `notKept` is shown quietly where the body would be (asked for in FB.md and FC.md). `partsOf` is passed to `followRows`; rows without a number open their task.

## Needed from others

- **Integrator, `src/features/factory/sample/scene.ts`**: `import { followScenes } from "./scenes/follow";` and `followScenes,` in `sceneGroups`.
- **Integrator, `e2e/factory.spec.ts`**, `SCREENS`, area `follow`, together with those of FE and FF:
  `FollowTeam FollowTeamLight FollowEdit FollowEditLight FollowRun FollowTests FollowBehind FollowCommitter FollowTester FollowTesterDark FollowReviewer FollowAsks FollowHeld FollowAway FollowWaits FollowFailed FollowNobody FollowNarrow`
- **FF**: the action `run.takeOverAt` with `{ root }`, enabled only while a member has a run there. It is in `features/run/index.ts` already.
- **Wish**: an icon `hand` in `src/ui/icons.tsx`, then `Stage.tsx`, Take Over: `icon="hand"`.

## Found in others' code

Nothing wrong. `followStart.ts`, `followBeside.ts` and my `follow.ts` each build #52 at work with Builder 5; they could share one.

## Tests (all unrun)

- `bodies.test.tsx`: each kind of step, notes under their lines, output as text (markup, links, terminal codes), 512 lines, the lock only with a secret, waiting and not kept texts, what holds the picture.
- `FollowTab.test.tsx`: controls by role and standing, each note, keys and none while writing, focus and caret while 3 steps come, away, Everyone, nobody.
- `Rail.test.tsx`: order, 2,000 steps, arrow keys, undo, read or not. `stepIn.test.ts`: each action.
- `e2e/factory-follow.spec.ts`: the flows of the plan, and every scene at 1440 and 900 px without a control outside.

## Least sure of

1. The CSS: written without a look. Check the head at 560 to 860 px, long Chinese texts in the note bar, and the list over the picture in a narrow tab.
2. `FollowTab.test.tsx`: the mocks of both clients, the names "Builder" and "Builder 5" (`calledIn` adds the number when there are two), and calls that settle after a test.
3. e2e "reading holds": the window is 400 px high so that the change has something to scroll.
4. `useAway` in `Task.tsx` sets state while drawing; it is guarded, but look for a loop if the scene FollowAway hangs.
5. The focus goes back into the tab only when the pressed control vanished and the person did not press elsewhere since.
6. The list with more than 200 rows: the place after Earlier Steps, since heights are estimated.

## For the integrator

1. Merge the text fragments, add the scenes, run the formatter (some lines are longer than 120).
2. `pnpm typecheck`, then `pnpm vitest run src/features/factory/follow src/features/factory/sample`.
3. `pnpm e2e e2e/factory-follow.spec.ts`.
4. "Open the File", "Catch Up" and "{count} new" are not in my fragment: 3G and FE have them. "Stop Following" is translated as Jira's 停止关注 in today's catalog; FC's fragment has 停止跟随, which must win.

## Manual test

1. Follow a Builder at work. Scroll up in a change: the foot says Held, then "n new"; End goes back to now.
2. Select text while steps come: the selection stays.
3. M, write, move the caret back, wait for steps: caret and words stay. Enter sends it; the list shows "Goes with the next step", then "Read".
4. Stop at Its Next Step, then Hand It Back. Try both with a Tester and a Reviewer; the Committer and the Lead have no stop.
5. Answer a question in place. Undo a decision in the list.
6. Leave for more than 10 minutes with 4 new steps: "While you were away" has at most four lines, and Close keeps it closed.
7. A command that prints a key: hidden, with a lock on that line. One without a key: no lock and no word of it.
8. 900 px wide, both Islands themes, English and Chinese: nothing lies outside; Steps opens the list, Escape closes it, the next Escape goes back to your work.
9. A task with several hundred steps: the list scrolls smoothly, Earlier Steps does not move what you read.

## For the docs

0 is Everyone, 1 to 9 the tasks. ← and → turn the steps, Space holds or goes on, End goes to now, M writes to who works, Escape goes back. Following does not disturb the work: only Stop, Write, answers and Take Over reach the team. Output is text, and nothing in it can be pressed.
