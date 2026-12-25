# FF: one way in, and what went

## Not done, or different from the plan

- **Nothing was run**: no typecheck, lint, format, test, browser spec or app. Every test below is unrun.
- **The catalogs still hold the old texts.** Until `FF.remove.json` is applied, the test "has no words left of the live views of before" (`board/followStart.test.tsx`) fails, and so does `textCatalog.test.ts`. The sample text in `AgentsFrame.test.tsx` fails it too (below).
- **"Watching", "Watch Again" and "Stop Watching" for Jira have keys of their own** (`factory.follow.*`): the .NET counters use the same English words with another Chinese one (监视).
- **The icon on a card shows on hover and while the focus is in the card.** It is not a tab stop (`tabIndex -1`): the keyboard has "Follow" in the card's menu. It hides while that menu holds the focus.
- **Sentences of the Lead**: the icon stands behind a task's name in the Lead panel only (`FollowNamed` in `shared/ui.tsx`), not in Health, Skills, Designs or a task's Activity, which use the same links.
- **A task that changed hands** has its icon only while somebody is on the task.
- **`run.takeOverAt`** is hidden from Search Everywhere: it needs a place as its argument, `{ root }`.
- **The Coin scene** opens Follow for task #7, for which the sample has no steps.
- **No plain "Follow" for a done task** anywhere, but the action itself would open one (see FE below).

## After the double start

Nothing of the stopped coder was left doubled in my files. Its notes were checked: `overviewLines.ts` and its tests, `onePage.ts` and `takeBack` through `onlyHere` are changed now; `run.takeOverAt` already found runs without a tab; "Stop Following" stays in the catalog.

## Files

New: `src/features/factory/shared/FollowButton.tsx` (not in the plan), `sample/scenes/followStart.ts`, `board/followStart.test.tsx`, `src/features/run/takeOverAt.test.ts`, `e2e/factory-follow-start.spec.ts`.
Deleted: `place/AllLive.tsx`.
Changed in `src/features/factory`: `index.ts`, `place/{views.ts,source.tsx,place.module.css}`, `board/{activate,menu,notify}.ts`, `board/{Card,Team,Lead,WorkBar}.tsx`, `task/{TaskPage,TaskHeader,Details,Activity,HistoryRow,OverviewText}.tsx`, `task/{places,open,menu,ticket}.ts`, `sample/scenes/{task,coin}.ts`.
Changed in `src/features/run`: `owner.ts`, `index.ts`, `PlacedRuns.tsx`. Docs: `docs/{en,zh}/guide/software-factory/board.mdx`.
**Changed although not listed as mine**: `board/card.module.css`, `task/Activity.module.css`, `task/task.module.css`, `task/overviewLines.ts` and its test, `sample/scenes/onePage.ts`, `shared/ui.tsx`, `shared/ui.module.css`.

2F's `startRepositoryFolders()` and its mock are in `index.ts` and `index.test.ts`. 2C's `task` argument in `Details.tsx` (`openEndpoint`, `openProjectFile`) is there.

## Saved data

- A saved tab of kind `factory.live` opens Work and closes itself.
- A task tab saved with `view: "live"` opens the overview (`tabOf` in `task/places.ts`).

## Needed from others

- **Integrator, `src/features/factory/sample/scene.ts`**: `import { followStartScenes } from "./scenes/followStart";` and `followStartScenes,` in `sceneGroups`. Without it `e2e/factory-follow-start.spec.ts` fails.
- **Integrator, `e2e/factory.spec.ts`**: in `SCREENS` remove `AllLive AllLiveDark ` from `task`; add `FollowStart FollowStartLight FollowStartTask FollowStartTaskLight` to the area `follow`; line 75 `getByText("Following")` → `getByText("Watching")`.
- **Integrator, `src/features/agents/place/AgentsFrame.test.tsx`**: the sample text "All Live" → "Everyone at Work" (three places).
- **Integrator, catalogs**: `FF.{en,zh}.json`, then `FF.remove.json`. "Live" and "Stop Following" stay.
- **FE, `follow/activate.ts`, `factory.follow.open`** (a member's run of a done task offers Follow in the run list without it): after `when: "factoryOpen",` add
  ```ts
  enabled: ({ arg }) => {
    const { target } = wanted(arg);
    if (target.type !== "task") return true;
    const { factory } = useFactory.getState();
    const card = factory?.cards.find((c) => c.id === target.task);
    return !!factory && !!card && isFollowable(factory, card);
  },
  ```
  Check first that following a task until it is done, and opening it from the line afterwards, does not go through this action.

## Tests (all unrun)

- `board/followStart.test.tsx`: card, Team page, Lead's head, names in what the Lead says, the saved All Live tab, no old words
- `board/{menu,notify}.test.ts`, `task/{menu,open,places,overviewLines}.test.ts`, `task/{Activity,OverviewText,TicketPage}.test.tsx`, `place/place.test.ts`
- `run/takeOverAt.test.ts`, `run/chooserRunning.test.tsx`
- `e2e/factory-follow-start.spec.ts`; changed: `agentsPlace`, `factory-ticket`, `factory-overview`

No test of their own: the button in the head of a task and the link in Details (the first is in the browser spec).

## Least sure of

1. `shared/ui.tsx` now imports `follow/rows` and `FollowButton`. I saw no import cycle, but did not check with a tool.
2. `Activity.test.tsx`, the hand-over line: it expects a status line at 14:52 whose text starts with "Status Testing".
3. `board/menu.test.ts`: which cards of the scene `Main` have somebody on them (#49, #45, #44) and that #53 has nobody.
4. `followStart.test.tsx`: the number of buttons on the Team page, and the mocked editor service for the saved tab.
5. Browser spec: the editor tab's name starting with "Follow", "Follow Builder 5", and the card's icon at 900 px.

## Manual test

1. Hover a card somebody is on, press the icon: Follow opens, the card does not.
2. The same from the card's menu (Shift+F10), the head of the task and its More when narrow, "Tester is running…" in Activity, a row of Team, the Lead's head, a task the Lead names, the run list.
3. A hand-over in Activity opens the work as it was then.
4. A Jira ticket you watch: "Watching" on the card, "Stop Watching" and "Watch Again" on its page, no Follow.
5. Start with a window saved while All Live was open: Work opens, no empty tab.
6. A question that holds nothing up: the notice has Follow.
7. Both Islands themes and 900 px.
