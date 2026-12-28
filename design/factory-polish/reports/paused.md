# The pause banner moved into the Lead's line

Written, not run: no typecheck, lint, format, unit test, e2e or capture has been done.

## What the banner said, and where it is now

"Tooltip" is the tooltip of the state word and of the Resume button. The same text is the Resume button's description for a
screen reader, in a `role="status"` element as the banner was.

| Text | When | Now |
| --- | --- | --- |
| The factory is paused. | always | "paused" in the line; the sentence in the tooltip |
| Every step so far is saved. | no reason was given | tooltip |
| The reason (a reached limit, or one given on the command line) | a reason was given | in the line after "paused", cut with an ellipsis; whole in the tooltip |
| No agent was at work. | nobody had a task | tooltip |
| Stopped: N agents. | agents on a task stopped | tooltip |
| N agents are ending their step. | a paused agent's session still runs | the word is "pausing"; the number is in the tooltip |
| Still running: N runs. | the person's own runs go on | tooltip |
| Stop button for those runs | the same | icon button before Resume |
| Resume button | always | the Resume icon button the line already had |

These were never in the banner:

- "Everyone stops at the next safe point. Every step so far is saved." is the description of the Pause action. It is now also
  the tooltip's first sentence while the word is "pausing".
- "Every step so far is saved. Builders go on where they stopped." is on the empty Follow page. Unchanged.
- "The factory is paused. {why}" is a sentence of the host for other places. Unchanged.

## Where the state shows

- **Lead's window open:** its line.
- **Lead's window hidden (the minimize button hides it whole), or showing another conversation or a search:** the banner was the
  only place with both the state and Resume. The same dot, word, reason and buttons now stand in the row of the Work tab's
  views, before More Pages. They go when the Lead's line is back. In a row under 760 px the reason is only in the tooltip.
- **Other pages under that row** (Plan, Design, Factory, Team, Browser): the same sign. The banner was not on these.
- **Task pages, Follow, the status bar:** they had signs of their own and are unchanged. The status bar says "Factory paused"
  without a Resume button.
- **Computer out of reach:** the line says "paused" without details; the banner was not shown then either.
- **Another tool runs the project:** the line says it without Resume; there is no sign over the page.

## Files

- `src/features/factory/board/`: `Paused.tsx` (now the state, the buttons and the sign), `pausedState.ts` (new: what to say, and
  whether the Lead's line is on screen), `goesOn.ts` (new: where the keyboard goes, taken out of `Notes.tsx`), `Lead.tsx`,
  `Notes.tsx`, `WorkBar.tsx`, `GoingHome.tsx` (a comment), `lead.module.css`, `work.module.css`
- `src/platform/locales/text/en.json`, `zh.json`: "pausing" and "Pausing" added; nothing became unused
- `docs/en` and `docs/zh`: `guide/software-factory/board.mdx`, section Pause

The Resume and Pause actions, their ids and shortcuts are unchanged. Nothing in `capture/` looks for the banner. The pictures
of the `Paused` scene will differ.

## Tests

- New `Paused.test.tsx`: paused with and without a reason, pausing, nobody at work, runs and Stop, focus on Resume, a Lead that
  does not answer, window hidden and back, and the cases without a sign.
- `Notes.test.tsx`: the banner's tests moved to the new file; one test that the notes say nothing of a pause.
- `Board.test.tsx`: the focus test uses the sign's Resume.
- `e2e/factory-board.spec.ts`: two tests changed, one added for the hidden window.

## Look at first

1. `Paused.test.tsx`: the members' states in the sample decide the expected counts, and the line and the sign are told apart by
   `ToolWindowShownProvider`.
2. The type of the attributes spread on `IconButton` in `Paused.tsx`.
3. e2e: the locator `[data-toolwindow=agents] header` must match the line only, and the paused scene must have no running
   agent session, or the word is "pausing".
4. The sign may show for a frame when the Work tab is drawn before the Lead's window.
5. `prettier` on the new files and the two docs pages.

## Try by hand

1. Pause with agents at work: "pausing", then "paused". Point at the word and at Resume.
2. Reach a limit, or run `openidea-server factory pause --reason "Release day"`: the reason is in the line. Make the window narrow.
3. Hide the Lead's window: the sign is in the row of views. Resume from it with the keyboard; focus goes to a card or the view.
4. Start a run, pause, and stop the run from the line.
5. Pick another conversation in the Agents window: the sign appears.
