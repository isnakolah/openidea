# The Follow switch: what changed

Follow is off until the user switches it on, and off again after a restart. Nothing here was compiled or tested.

## Changes

| File | What |
| --- | --- |
| `src/features/agents/follow/followStore.ts`, `followState.ts` | `on`, the switch, false at first. `goesAlong`: the steps turn by themselves only with the switch on, or inside a Live view. `switchOff` |
| `src/features/agents/follow/pacer.ts` | `startFollowing` goes to the newest step and on. With the switch off a step that is clicked shows once and holds |
| `src/features/agents/follow/controller.ts` | No longer starts following by itself (table below) |
| `src/features/agents/follow/who.ts` | New. Who the one switch is for: the team or a session. One is followed at a time |
| `src/features/agents/follow/FollowSwitch.tsx`, `.module.css` | New. The status bar item: icon button, face of who is followed, arrow with the menu |
| `src/features/agents/follow/index.ts` | Registers the item. `agents.toggleFollow` (`⌃⌥F`) is on and off. New action `agents.followWho` opens the menu from the keyboard; it has no shortcut |
| `src/features/agents/follow/StepLine.tsx`, `steps.ts` | **Stop Following** on the line. Without a caption: the title from the call, no "Editing X" that repeats it; a joined step is named after its latest call |
| `src/features/agents/sessions/LeadMarks.tsx` | "Go to Claude" when no steps are ahead; `⌃⌥F` is no longer shown there |
| `src/workbench/contributions/follow.ts` | A follower also says who works, who can be chosen, and how it stops |
| `src/workbench/StatusBar.tsx`, `.module.css` | The switch ranks before the notice |
| `src/features/factory/follow/store.ts`, `key.ts` | The choice (the Lead at first) apart from whether it is followed. Done or gone: the Lead again |
| `src/features/factory/follow/FollowTab.tsx`, `Who.tsx`, `FollowLine.tsx`, `FollowPane.tsx`, `activate.ts` | `Esc` and **Back to My Work** leave the tab and keep following. Closing the tab still ends it |
| `src/features/factory/follow/Task.tsx` | No empty line when a step has no words and no next step |
| `src/features/factory/shared/FollowButton.tsx`, `task/Activity.tsx`, `TaskHeader.tsx`, `menu.ts` | The Follow buttons no longer show `⌃⌥F`, which does something else now |
| `docs/en` and `docs/zh`, `guide/software-factory/board.mdx` | How following starts |

`StepPage.tsx` needed no change: it never showed a caption.

## The two later items

- **Step count on a browser tab:** `args.step`, `stepOf`, the `step` field and the "3/6" on Claude's chip are gone, with their two tests and the text "step {done} of {total}". The chip says "Claude" and what it does.
- **"The user follows it" in texts for the agent:** cut in `src/features/http-client/api/tools.ts` (two places) and `upkeep.ts` (two places). They still say to use `send_request`.

## What used to start following by itself

| Where | Now |
| --- | --- |
| The store's first state, and its reset | Off |
| `stand()`: a session begins or is docked | Only with the switch on, or in a Live view |
| A new message in the session | The same |
| New steps opened the line | The same |
| Leaving a Live view | With the switch off the line closes |
| Opening the file of the step one had left | Only with the switch on |
| Team Follow took up what was followed before a restart | Only the choice comes back. Going to another project and back in the same window still resumes |
| `⌃⌥F` followed the task in front, or everyone | Follows the choice, the Lead at first |

The Live view still turns its steps without the switch: the user opened it to watch.
While Follow is off and a session works, that agent's calls do not bring up Run, Terminal, Commit or the browser either.

## Where it sits

Left end of the status bar, id `agents.follow`. `orderStatusItems` puts it first whatever the priorities, then the notice, then the rest. It keeps its width (`flex: none`) when the bar is narrow.
With nobody at work it is disabled, and its tooltip says "No agent is working". A paused factory counts as nobody.

## New strings (en and zh)

"Follow the Lead", "Who to Follow", "No agent is working", "Go to Claude", and the description of `agents.toggleFollow` ("Takes you along with an agent while it works, until you switch it off."). Removed: its old description, "step {done} of {total}".

## Tests

- New: `FollowSwitch.test.tsx`.
- Added to: `followStore`, `controller`, `inPlace`, `StepLine`, `steps`, `keys` (agents); `key`, `store` (factory); `contributions/follow`, `Workbench` (order in the bar).
- Changed because the behaviour changed: tests that assumed following is on now switch it on; `⌃⌥F` tests of the factory; "comes back behind over a reload" (now: follows nobody, keeps the choice); a followed task that is done or gone (now: the Lead); `Esc` in `FollowTab.test.tsx`.
- e2e: `agentFollow` (presses the switch; one new test with Follow off), `factory-follow-line` (one new test of the switch; `Esc` in place of the key), `statusNews` (the notice stands after the switch, no longer at x < 10).

## For the builder, first

1. Typecheck `who.ts`, `FollowSwitch.tsx`, `factory/follow/key.ts`, `store.ts`.
2. `FollowSwitch.test.tsx` and the e2e test of the switch look for the picture of who is followed by role `img`.
3. `min-width: 40px` in `StatusBar.module.css` is reckoned, not measured. With the face shown the item is wider, and the bar does not count that.
4. The gap between the switch and the notice in `statusNews.spec.ts` (under 12 px) is a guess.
5. The e2e tests press `Esc` right after the Follow tab opens: they need the focus to be in it.
6. `textCatalog.test.ts`, then prettier.

## By hand

- A chat at work, Follow off: nothing opens over several messages. Switch on, look around, Go Back, switch off.
- The team: the Lead, a Builder until its task is done, then the Lead again. Restart: off, the choice kept.
- Narrow window with a notice; Islands Dark; the menu with the keyboard only, and where the focus lands.
- An agent that prepares a commit while Follow is off: is it noticed?

## Open

- **A commit an agent prepares** no longer opens the Commit tool window while Follow is off. The session is marked as waiting. The modal commit dialog and the Push dialog still open, because they ask for an answer.
- **Light edit windows** have no switch: they show only their own items. Windows with one conversation have no status item either.
- **Closing the Follow tab** ends the following, as before. With a switch in the bar it could as well keep going as the line.
