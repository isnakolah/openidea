# Fix round 2: status

Paths are under ``; `F/` is `src/features/factory/`.

**Checked:** unit tests of `F/{shared,task,board,place,sample,manage}`, `src/features/jira`, `src/styles`, the contrast test, icons, `StatusMark` and `jiraStatus`: 1967 passed in the last run. The enlarged drawings were looked at outside the app (Quick Look).
**Not checked:** no typecheck, lint, format, knip, e2e or app. Nobody has seen the marks on a real screen, in either theme or at 900 px.

## The fault
`F/shared/StatusChip.module.css:10-15` (removed): the To Do mark was no icon but a CSS box with `border: 1.5px dashed` and `border-radius: 50%`. History drew it at 10 px (`HistoryWords.tsx:63`), cards at 9 px. A browser chooses the dashes of a border itself, side by side; at that size only one or two fit on a side, so pieces of a square remain. This is read from the code; I did not reproduce it in WebKit.

Two more dashed circles had the same fault and are solid now: the cost mark in `F/task/Details.module.css` (`.spent`) and "not met yet" in `F/task/ReviewPage.module.css` (`.unmet`).

## What is there now
| State | Shape | Colour token | Also used for |
|---|---|---|---|
| Planned | empty circle | `--fg-muted` | Jira: to do |
| Building | half-filled circle | `--info` | Jira: in progress; a draft pull request |
| Testing | flask | `--status-testing` (new) | Jira names with test, QA, verify |
| In review | eye | `--status-review` (new) | Jira names with review; an open pull request |
| Needs you | solid bell | `--warning` | |
| Stuck | solid triangle with "!" | `--warning` | |
| Set aside | pause in a circle | `--fg-muted` | |
| Failed | cross | `--danger` | changes asked for, rejected, sent back |
| Done | filled circle with a check | `--success` | merged, approved |
| Not known | circle with a dot | `--fg-muted` | a Jira name nobody can place; an abandoned or closed pull request |

- `src/ui/StatusMark.tsx`: the one component. 12, 14 or 16 px; alone or with its word; `quiet` for dense rows; `past` for what it was. Only the icon has the colour.
- `src/ui/openidea/status/*.svg`: a drawing of its own for each size, so nothing is scaled. Circles have whole-pixel edges and a 1.5 px line; the cross is 2 px. `icons.tsx` picks the drawing of the exact size (`atSize`).
- `src/platform/jiraStatus.ts`: a Jira status goes by its category; without one, by a table of English and Chinese names; else "not known".
- `F/shared/TaskStatus.tsx`: `TaskStatus`, `JiraStatus` and the header's `StatusChip`. It replaces `shared/StatusChip.*` and `StateTag`.

## Decisions to show the person
1. The bell means "needs you", not a hand or a question mark: the cards and badges already say it with a bell.
2. A task whose check failed shows the red cross and keeps its word: "Testing".
3. The header's status has no box behind it any more.
4. Words are never coloured or bold beside a mark. The board's column heads keep their bold plain word, as in the canvas picture.
5. In "A → B", A is grey with its grey icon and B has the colour.

## Contrast (calculated)
| | Dark: island / raised / selected | Light: island / raised / selected |
|---|---|---|
| to do | 5.37 / 4.86 / 3.03 | 4.93 / 4.64 / 3.68 |
| in progress | 5.27 / 4.77 / **2.97** | 4.55 / 4.28 / 3.39 |
| testing `#3bb0ba`, `#0b7c88` | 6.72 / 6.08 / 3.79 | 4.94 / 4.64 / 3.68 |
| in review `#b78cf2`, `#8250c4` | 6.67 / 6.04 / 3.76 | 5.39 / 5.07 / 4.02 |
| warning | 6.84 / 6.19 / 3.85 | 4.54 / 4.27 / 3.39 |
| failed | 6.80 / 6.15 / 3.83 | 4.56 / 4.29 / 3.40 |
| done | 6.79 / 6.14 / 3.83 | 4.54 / 4.27 / 3.39 |

The selected column is no longer what is drawn: see "Second part". This table has the two Islands themes only; Solarized is lower, also there. The new tokens are also set for high contrast (`#62d5e0`, `#cdaaff`) and for the colour themes (their cyan and violet).

With the red-green setting on, "done" is blue like "in progress"; the shapes still differ.

## Places changed
- **Board:** column heads; cards (the Jira status, and "Needs you" without a question); Set aside; the plan's list; standup rows.
- **Task page:** the header; Status and Jira status in the side panel; the menu that moves a ticket (shapes only, a menu draws its icons grey); linked tickets; "Where the work is"; history in the activity and beside the page; linked tasks.
- **Elsewhere in the factory:** the Lead's record of a decision ("Where", one place in `shared/Message.tsx`); list items about a task in messages; the head of "Needs you"; All Live; Sources; Memory.
- **Jira:** the ticket card's figure and the ticket tab's status list.

## Found and left
| Place | Why |
|---|---|
| `F/shared/NeedsBadge.tsx` (outline bell, amber bold) | A button that names a question, not a state |
| Notices, status bar and its tooltips, the text of a copied standup | Sentences |
| The words at the right of a standup row | They say more than the state ("Sent back twice"); the mark is at the left |
| The plan's "After …", "Held", "Next" | Reasons; the state shows where there is none |
| The closed Done strip | Its count and name only, as in the canvas |
| Search Everywhere, Health lists, the run list | I found no task state drawn there |
| Design comments, checks, flows, access | Other kinds of state |

## Tests
New: `src/ui/StatusMark.test.tsx`, `src/platform/jiraStatus.test.ts`, `F/shared/TaskStatus.test.tsx`. The last one also scans the factory: it fails when a file outside a short list uses a state's word, or puts a Jira status between two tags, without the component. It finds these patterns, not every possible one.
Changed: `HistoryWords`, `historyLines`, `Details` and `Board` tests, `ticketData.test.ts` (its colour helper is gone), and the contrast test (both new tokens).

## Scenes
`Statuses` and `StatusesLight` (`F/sample/Statuses.tsx`), both in `SCREENS`. Every state at each size, on the island, a card and a selected row, in the header, in history, and Jira by name alone.

## For testers
1. `/?factory=Statuses` and `/?factory=StatusesLight` at 100% zoom: no broken or clipped shape; each is told apart without its colour.
2. `/?factory=TaskHistoryJira`: "To Do → In Progress", the marks level with the text.
3. `/?factory=JiraTickets`, `/?factory=TicketFollowed`, `/?factory=Morning`, `/?factory=AllLive`.
4. The header at 900 px with the Lead open, and with a long Jira status.
5. The Jira ticket tab: its current step has an accent line instead of a filled row.

## For the integrator
1. Merge `text3/status.{en,zh}.json`: one text, "{word}, a check failed". `textCatalog.test.ts` reports it until then. No rename or remove.
2. Formatter: several of my import lines and one line in `jira/ticket/TicketCard.tsx` are too long.
3. `pnpm gen:theme-docs` for `--status-testing` and `--status-review`.
4. Typecheck, lint, knip. e2e: `factory`, `factory-task`, `factory-ticket`, `factory-activity`.

## For others
Nothing is needed. `task/Details.tsx`, `task/HistoryWords.tsx` and `shared/Message.tsx` hold changes of the "decisions" coder and mine side by side.

## Host sentences
None.

## For the docs
- Each state has one shape and one colour everywhere, for the team's tasks and for Jira.
- A Jira status takes its mark from its category in Jira; names with "review" or "test" get those marks.
- `DESIGN.md` could name `StatusMark` among the components; I did not edit it.

# Second part: the agents feature, and selected rows

**Checked:** unit tests of `src/features/agents`, `src/features/jira`, `src/ui`, `src/styles`, `src/workbench/contributions`, `F/{shared,place,sample,manage,board,task}`, the contrast test and `jiraStatus`: 5053 passed, 3 failed. None of the 3 is in this area: `offer is not defined` in `F/sample/scenes/setup.ts` (another coder was editing it at that minute; it failed `F/sample/client.test.ts` and `F/task/DecisionRow.test.tsx`; both passed when I ran them again), and five "another model" sentences without texts (`F/shared/hostWords.test.ts`).
**Not checked:** as in the first part: no typecheck, lint, format, knip, e2e or app; not seen on a screen.

## The three places
| Place | What it draws now |
|---|---|
| Agents list (`src/features/agents/place/AgentRowBody.tsx`) | A task's mark before its word at the right: "Testing", "Done". Where the row says "Waiting" or "Version 3" there, the mark stands alone in front and its name and tooltip are the state. A failed check is the red cross, with "Testing, a check failed" as the tooltip. |
| Ticket picker (`src/features/agents/sessions/TicketPicker.tsx`) | Search results: key, summary, then mark and status at the right. A long summary is cut first. Typing a status still finds the ticket. |
| Session details (`src/features/agents/sessions/SessionDetails.tsx`), also over the chat in Sessions | "Story · (mark) Jira: Review"; for a linked issue, its title and "(mark) open". |

How it gets there: `AgentRow.state` in `src/workbench/contributions/agents.ts` (filled by `F/place/rows.ts`), `SelectOption.status` in `src/ui/Select.tsx`, and `category` in `TicketSearchResult` and `TicketFacts` (filled by the Jira feature). No feature imports another.

Not marked: a row that asks for the person ("asks you", with how long) and the Lead's row have no word of a task's state; they keep the agent's mark.

## Selected rows
On a row with `aria-selected="true"` the mark and its word take the row's foreground, as the agents list already does with its muted text. The shape says the state there. New token `--status-on-selected`: `--fg-strong`, but a colour of its own in Solarized, whose foreground is only 2.88 and 2.78 on its selection.

| Theme | selected | selected, no focus | strong selection | selected tab |
|---|---|---|---|---|
| Islands Dark | 7.50 | 9.36 | 6.32 | 9.32 |
| Islands Light | 15.67 | 17.47 | 13.93 | 17.58 |
| High contrast | 10.99 | 12.26 | 8.39 | 10.99 |
| Solarized Light (`#002b36`) | 9.70 | 11.06 | 9.70 | 9.70 |
| Solarized Dark (`#fdf6e3`) | 8.14 | 10.40 | 8.14 | 8.14 |

**Correction to the first part:** I said only one value was under 3:1. I had not calculated Solarized. In Solarized Light, on a row that is *not* selected, three marks are just under it: testing 2.93, warning 2.98, done 2.97. These are the palette's own cyan, yellow and green; I left them.
A selected board card has `aria-current`, not `aria-selected`, so its mark keeps its colour.

## Session marks beside task marks: for a decision
Colours agree: amber waits for you, red failed, green finished. Shapes do not:

| A session shows | It looks like in the task marks | Suggestion |
|---|---|---|
| Needs you: amber triangle (agents list, title bar, phone) | "Stuck" (amber triangle); "Needs you" is a bell | Use the bell in both |
| Needs you in Sessions: amber ring with a dot (`markWaiting`) | "Not known" is a grey ring with a dot | Use the bell |
| Waiting for something else: empty grey ring, 8 px | "Planned" (empty grey ring) | Another shape, such as a clock |
| Failed: red disc with "!" | "Failed" is a red cross | Can stay |
| Finished: green disc with a check, greyed once seen | "Done" is the same shape | Can stay; a finished task's row has both, at its two ends |
| Working: grey spinner. Paused: two bars | "Set aside" is two bars in a ring | Can stay |
| Finished, not looked at: accent (blue) dot on the check | Blue is "in progress" | Small; can stay |

Also found and left: the work list of a swarm (`src/features/agents/SwarmOverview.tsx`) has states of its own ("in review", "done") as words. It is neither a factory task nor a ticket.

## Tests
New: `src/features/agents/place/AgentRowBody.test.tsx`. Added to: `F/place/place.test.ts` (each row's state), `src/features/agents/session/TagTicketPickers.test.tsx` (picker), `src/features/agents/sessions/Sessions.test.tsx` (details), `contrast.test.ts` (3:1 on five selected backgrounds in every built-in theme), `StatusMark.test.tsx`.

## For testers
1. The agents list with tasks: `/?factory=Morning`. Arrow through it: the mark of the selected row turns to the text colour. At the narrowest window the title is cut, not the state.
2. `/?factory=Statuses`: "Selected rows".
3. Ticket picker with a long summary and a long status.

## For the integrator
No new text. `pnpm gen:theme-docs` also for `--status-on-selected`. Format `SessionDetails.tsx`, `TicketPicker.tsx`, `F/place/rows.ts`, `contributions/agents.ts`. e2e of Sessions and the agents window too.

# Third part: the session marks, as decided

This replaces the table "Session marks beside task marks" above.

**Checked:** unit tests of `src/features/agents`, `src/features/jira`, `src/ui`, `src/styles`, `F/{shared,place,sample}` and the contrast test: 3826 passed, 3 failed, none in this area. Two are texts of others that are not merged (`F/shared/hostWords.test.ts`). One was a class missing in `F/manage/Delegation.tsx`, another coder's; `src/styles` passed whole a minute later.
`textCatalog.test.ts` still fails: among others for my one text of the first part, until it is merged.
**Not checked:** typecheck, lint, format, knip, e2e, app. Not seen on a screen.

## What a session shows now
| Meaning | Mark | Before |
|---|---|---|
| Needs you | amber bell (`StatusMark` `needsYou`) | amber triangle; in Sessions an amber ring with a dot |
| Waits for something else | grey hourglass (`StatusMark` `waiting`, new; the existing `hourglass` icon) | empty grey ring |
| Finished, not looked at | blue dot on the check, unchanged | |
| Working, paused, failed, finished | unchanged | |

The hourglass is the 16 px drawing scaled to 14, as everywhere else it is used; it has no drawing of its own for 12 and 14.

**Bell, in `src/features/agents/`:** `place/AgentRowBody.tsx` (agents list, folded list, title bar's current session), `sessions/SessionRow.tsx` (list and cards of Sessions), `sessions/SessionWidget.tsx` (title bar). The same state had the triangle in more places, so I changed those too: `PhoneTaskList.tsx`, `PhoneConversation.tsx`, `AgentsStatus.tsx`, `session/SessionHeader.tsx` ("Needs you: Commit", "Needs you: Push"), `SessionEditor.tsx`, `SwarmPanel.tsx`, `ParallelComparisonEditor.tsx`, `AutomationInspector.tsx`, `session/toolEntries.tsx` (a subagent).
**Hourglass:** `place/AgentRowBody.tsx`.

**Triangle left on purpose:** real warnings (settings pages, notices, attachments, "changed the repository outside the Commit window"), and the permission request in the conversation (`session/QuestionForm.tsx`): it is the request itself, not the state of a session. Among states the triangle now means only "stuck".
**Dots left:** open tabs on the phone and comparison attempts show an amber dot with its words (`TaskStatusMark.tsx`, `AttemptStatusBadge`).

Names: every `aria-label` and tooltip that was there is kept. The mark in Sessions was hidden from screen readers; it is now named "Needs you". No new text.

## Contrast (calculated)
| | bell on the island | bell on the row's amber tint | hourglass on the island | either on a selected row | either on a selected row that asks (amber tint) |
|---|---|---|---|---|---|
| Islands Dark | 6.84 | 4.80 | 5.37 | 7.50 | 9.33 |
| Islands Light | 4.54 | 4.24 | 4.93 | 15.67 | 19.61 |
| High contrast | 12.92 | 8.22 | 10.59 | 10.99 | 13.37 |
| Solarized Light | **2.98** | **2.65** | 4.13 | 9.70 | 12.39 |
| Solarized Dark | 4.68 | 4.08 | 4.75 | 8.14 | 12.13 |

Under 3:1 only in Solarized Light, with that palette's own yellow. On a selected row the bell takes the row's foreground, like every mark; the words "asks you" beside it stay amber. The picked row of the folded list (`aria-current`) follows the same rule.

## Tests and scenes
Changed: `AgentRowBody.test.tsx` (bell and hourglass), `StatusMark.test.tsx`. The scenes `Statuses` and `StatusesLight` have a "Waiting" row. No e2e expectation names an old shape: they read `data-mark` (`asks`, `waiting`), which is unchanged, so I edited no spec.

## For the integrator: e2e to run
`agentsDock`, `agentsPlace`, `agentsContextMenu`, `agentTaskStatusAlignment` (measures the marks' centres), `agentAutomations`, `agentParallelComparison`, `agentSessionSwarm`, `mobileAgentTasks`, `factory`. Format the files named above and check for imports no longer used.

## For testers
1. Agents list with one session asking and one waiting: bell, hourglass; pick each of them.
2. Sessions: a session with a question, in the list and as a card; the bell level with the first line of the title.
3. Title bar with somebody needing you.
