# FE: the line, the look, the key, the place

## Not done, or different from the plan

- **Nothing was run**: no typecheck, lint, format, test or app. All tests below are unrun.
- **The browser spec does not cover two things**: following is started with the action `factory.follow.open` and not from the icon on the card (FF's button and spec do that), and ⌃⌥F is run as the action `agents.toggleFollow`, because the shortcut differs with the keymap.
- **The kind's component is `FollowPane`**, a small wrapper that loads FD's `FollowTab` lazily. It knows whether the tab is in front: the line goes then, the look is closed, leaving holds the picture (`leaveFollow`). Coming back when nothing new happened is Live again.
- **The place reads the live target, not the tab's input.** S6 says the input is renewed by `follow()`; renewing it needs `openInput`, which would bring the tab to the front. `placeOfInput` is as in S6; `workPlaces.ts` hands it the store's target while the Follow tab is in front.
- **Added to `contributions/follow.ts`**: `provideWindowFollow(has)` and `windowFollows()`. The factory can't import the agents feature, and `takes()` needs to know whether the chat has something to follow. "Something" is: a followed session that works or has its line open, or a session that can be paused or handed back.
- **Added to `contributions/stage.ts`**: `StageLineSlot`, which asks each line's `first` hook in a component of its own. `ToolWindows.tsx` renders it. With a followed task the chat's line does not show until Stop Following, also in the Follow tab.
- **⌃⌥[ and ⌃⌥] outside the tab open the look** and show that step there; the first press goes from what the look showed. The boards say "the same from anywhere" and not where it is seen.
- **⌃⌥P acts on the followed task only**: never on the Lead, the Committer, a paused factory, or while Everyone is followed. Then the key does nothing; it does not fall through to the chat's agent. The notice names who was stopped and has "Hand It Back".
- **The line has no live region for steps** (the board has `role="status"`): with a step every 2 s a screen reader would never stop. Only waiting, failed, held and done are announced.
- **Everyone in the line**: "1 needs you, 3 working", no look.
- **The line says "What you follow" to screen readers**, not "Following": in Chinese that text is Jira's 关注中.
- **`keepsState: true`** on the kind: the tab limit would close the tab and so stop following.
- **`factory.follow.open` is hidden** in Search Everywhere; "Follow" is found there as `agents.toggleFollow`, with the shortcut.
- The look is `min(248px, 40vh)` high, so a small window keeps room for the file.

## The second start of wave 3

My files were compared after the note in WAVE3.md: nothing in them was written by another coder, and nothing is doubled.

## Files

New: `src/features/factory/follow/{FollowLine,Look,FollowPane}.tsx`, `line.module.css`, `{activate,go,key,look,lineModel,newest}.ts`; `src/workbench/contributions/follow.ts`; `src/ui/openidea/general/follow.svg`; `src/features/factory/sample/scenes/followBeside.ts`; tests below.

Changed: `src/ui/icons.tsx` (`follow`), `src/workbench/contributions.ts` (one line), `src/workbench/contributions/stage.ts`, `src/workbench/toolwindows/ToolWindows.tsx`, `src/features/agents/follow/index.ts`, `src/features/agents/lead.ts`, `src/features/factory/place/workPlaces.ts` and its test.

Texts: `text/FE.{en,zh,remove}.json` (16 new, 2 removed). `tx` of "Follow {name}" uses the existing "Follow {called}": keep it. Keymaps are untouched.

## Contracts

S6 and the scenes of S11 followed, with the differences above. `startFollowStore()` is called by `activateFollow` (reports/FC.md). FF already calls `activateFollow` in `U/index.ts`.

## Needed from others

- **Integrator, `src/features/factory/sample/scene.ts`**: `import { followBesideScenes } from "./scenes/followBeside";` and `followBesideScenes,` in `sceneGroups`.
- **Integrator, `e2e/factory.spec.ts`**, area `follow` in `SCREENS`: `FollowBeside FollowBesideLight FollowModel`.
- **FD**: nothing. `FollowTab` goes back with `agents.toggleFollow` and stops with `factory.follow.stop`, which both work as it expects. It must not call `leaveFollow()` itself; it does not today.

## Found in others' code

- `sample/scenes/followStart.ts` (FF) and `followBeside.ts` each build #52 at work with Builder 5 (`inWork`, `builder`). They could share one; I left FF's file alone.

## Tests (all unrun)

- `contributions/follow.test.ts`, `contributions/stage.test.tsx`
- `agents/follow/keys.test.ts`: the four actions with and without a follower, and as before without one
- `factory/follow/key.test.ts`: chat at work × task followed × tab in front; there and back; steps from anywhere; who is stopped; the actions; "Follow CRT-733" until the task is done
- `factory/follow/lineModel.test.ts`, `factory/follow/FollowLine.test.tsx`
- `place/workPlaces.test.ts`: task, Everyone, Lead, a task in payments, a task without a folder, and back to the tab before
- `e2e/factory-follow-line.spec.ts`: typing while 5 steps come (caret, scroll, tabs, windows, title bar), the look by keyboard, there and back, stop and Undo, opening again, two windows, 900 px

## Least sure of

1. `e2e`: `getByRole("tab", …)` for editor tabs, the text of the title bar's place, and reading what was kept in a second scene (both scenes must have the same project root).
2. Whether the Lead's own session in the Agents window counts as "the chat has something to follow". While the Lead works there and nothing is followed, ⌃⌥F and ⌃⌥P are the chat's.
3. `keys.test.ts` mocks `controller`, `live` and `pacer`; an import I did not see may need one more mock.
4. `FollowPane` puts off leaving by a microtask, so that StrictMode's double mount and a move to another pane do not hold the picture.

## For the integrator

1. Merge the fragments with `FE.remove.json`, then `pnpm vitest run src/features/factory/follow src/features/factory/place src/features/agents/follow src/features/agents/pause.test.ts src/workbench/contributions src/platform/keymaps`.
2. `pnpm e2e e2e/factory-follow-line.spec.ts` once the scenes are in `scene.ts`.

## Manual test

1. Follow a task at work, go back to a file and type: caret, scroll, tab, Run and the branch in the title bar stay; the line changes and counts.
2. Take a Look and close it with the keyboard; the focus stays on the button.
3. ⌃⌥F there and back; ⌃⌥[ from the file opens the look one step back.
4. ⌃⌥P: the notice names who stops. Hand it back from the notice.
5. Stop Following from the line and by closing the tab; Undo brings back the line, no tab.
6. Open the file the member is changing in its worktree: the line's tooltip says so, the editor does not change.
7. Reload: the line is back, Behind. Two windows follow different tasks.
8. A project without a factory: the chat's follow, its line and its keys are as before.
9. Both Islands themes, 900 px.

## For the docs

Follow stays under your work as one line while you do something else. The key is the one of the chat's follow: it goes to what you follow and back. With nothing followed it takes the task in front, else Everyone. "2 new" are the steps since you looked.
