# 31 lead-window

Nothing was run: no type check, no test, no browser.

## Changed
`src/features/factory/board/`: Lead.tsx, lead.module.css, Lead.test.tsx, Dock.tsx, dock.module.css, Dock.test.tsx, HealthLine.tsx, Status.tsx, sessions.ts, sessions.test.ts
`src/features/factory/place/`: About.tsx, context.ts, context.test.ts, Conversation.tsx, source.tsx, rows.ts, talk.ts, AllLive.tsx, WorktreeBar.tsx, WorktreeBar.test.tsx, place.module.css, place.test.ts
`e2e/factory-lead.spec.ts`

New: `place/workPlaces.ts`, `place/workPlaces.test.ts`, `place/planning.ts` (is a setup open while there is no factory).
Texts: `text/31.{en,zh,rename,remove}.json`.

The files left as they are have a line each under "Follow-ups".

## Not done, and why
- **"The team works on it"** is in `task/TicketPage.tsx`, not in my files.

## For the integrator
1. Add `startWorkPlaces` from `./place/workPlaces` to the start-up list in `src/features/factory/index.ts`. Without it Run, Build and the branch never follow the tab.
2. My code imports files that were not on disk when I wrote it: `manage/health/state` (25: `useHealth`, `useHealthPage`) and `setup/plan/PlanLead` (33). It also needs `Setup.acceptedMs`, `TalkAbout.place`, `TalkAbout.of` and `RuleProposal.message` in the regenerated bindings.
3. `factory.lead.suggestions` belongs with the other `factory.*` keys in `src/platform/locales/en.json` and `zh.json`; the rest of my fragment goes into `locales/text/`.
4. "from Health" and "About “{name}”: " are also in 22's fragment, with the same values.
5. "Back to {task}" and "Can't open {name}" are new keys. The old "Back to #{task}" and "Can't open #{id}" are still used by `task/TaskHeader.tsx:103`, `task/open.ts:65` and `task/TaskPage.tsx:211`, so they are not in my rename list.
6. "One suggestion waits in Health." and "{count} suggestions wait in Health." stay: `shared/hostSentences.ts` uses them.
7. The slide of the tool windows is done, see "Follow-ups" (this replaces the `MotionGroup` proposed here before).
8. e2e: `MotionLead`, `MotionAsk`, `CommitAsk` (42) and `FactoryAsk` (43) did not exist yet; those four tests are written from the pictures. The older tests now ask for reduced motion.

## For package 26
Send the name of the suggestion or rule as `about.quote.label`, and its id as `about.of`. "Show in Health" finds a proposal by `proposal.message`, else by `about.of`.

## For the owner of `task/TicketPage.tsx`
Line 555: ``tx`The team works on it as #${id}` `` becomes `tx("The team works on it")`; `TicketPage.test.tsx:60` and `:65` follow.

## Seen
- `board/waits.ts` (30) gives the plain name in `Wait.ref` and `blocking: false` for a Committer's question; the dock counts, tags and orders by that. Such a question shows only its own three answers, as in CommitAsk.png: no "Later", no "Other…".
- The status bar's "4 tasks" has the Agents icon of the pictures in place of the spinner and the clock.

New host sentences: none.

## Could not be checked
- Whether the words visibly travel from the box (`from: "lead-box"`), and how the dock's rows move.
- Both themes and the widths 1440, 1100 and 900 in a real window.
- `workPlaces.ts` finds the folder of a task nobody is on by the names the host gives (`factory/<id>`, `factory-<id>`, the ticket key, `pr-<number>`) in `<project>.worktrees`. A workflow with other branch and folder names is found only once the task's details are loaded.

# Follow-ups

## 1. Tool windows slide in and out
New `src/workbench/toolwindows/areaMotion.ts` and `areaMotion.test.tsx`; three lines in `ToolWindows.tsx`.
- **Not `MotionGroup` with `mo(…, "panel")`, as this report proposed first.** That could not work: a closed tool window stays mounted and only gets `hidden`, and the engine lets only things leave that are gone from the page. A group around the grid would also have measured and moved everything in the editor, the board too. And the engine picks the edge from the position, which is wrong for a bottom window under the editor.
- Used from package 14: `ghost`, `lookOf`, `TIME`, `EASE`, `EASE_LEAVE`, `handBusy`, `watchHand`, `calm`.
- Opening: 220 ms from behind the window's own edge. Closing: hidden at once as before, and a picture of it leaves in 140 ms. The editor takes its new size at once, as before.
- Reduced motion: an 80 ms fade in, gone at once.
- Not moved: the first render, a loaded layout, another window in the same place, a peeked window (it has its own motion), what a maximized window hides, late registrations, and anything within 500 ms of a drag, scroll, resize or typing.
- A window with more than 5000 elements goes without a picture.
- **For the integrator:** for 220 ms after opening, a tool window's position (not its size) is still on its way. An e2e test that reads `boundingBox()` or takes a screenshot right then can fail. If some do, set `contextOptions: { reducedMotion: "reduce" }` in `playwright.config.ts`; `e2e/motion.spec.ts` then needs `no-preference`. `factory-lead.spec.ts` sets its own.

## 2. The 15 files once more
Changed:
- `board/Dock.test.tsx`: the Committer's question and both "Not blocking" tooltips.
- `board/Status.tsx`: the Agents icon beside "4 tasks", as in the pictures.
- `place/About.tsx`: the quote over the box showed `#52` raw; now it shows the name, in its tooltip too. What is sent keeps `#52`. Test in `Lead.test.tsx`.

Needs none:
- `board/leadAsk.ts`: hands the quote on and draws nothing; the raw `#52` must stay for the Lead.
- `board/status.module.css`: tokens only, no borders; the folder already gives way in a narrow window.
- `board/Status.test.tsx`: checks words and counts, which did not change; an icon has no name a test could ask for.
- `place/about.module.css`: tokens only, no borders; long names end in an ellipsis; the close button shows on hover, focus and touch.
- `place/Compose.tsx`: only passes the factory to `NewTalk`; no text, name or button of its own.
- `place/held.ts`: read-only folders by path; nothing is drawn or named.
- `place/held.test.ts`: `held.ts` did not change.
- `place/seen.ts`: keeps the words the pages give it; the names are put in by those pages.
- `place/views.ts`: titles of views only ("Overview", "Live"), none names a task.
- `place/worktreeBar.module.css`: tokens only. Its line is the one of the editor tabs, so `--border-editor-tabs` is right, not `--border-content`. The branch gives way first in a narrow window; focus has the global ring.
- `shared/reveal.ts`: scrolls at once and must not be animated; no text.

"Both themes" and the widths were judged from the tokens, the CSS and the pictures, not on a screen.

## 3. From packages 36 and 30
- `workPlaces.ts`: every place carries `branch`, the project too. Git's own list goes before what the record says, so a checkout shows. It is read 250 ms after a change (was 1 s). `branch` is null only until Git has answered, without Git, or on a detached HEAD.
- `Dock.tsx`: a Committer's question has the tooltip "It is left out until you answer. The work goes on" (text in 30's fragment); other waits that do not block keep theirs.

## 4. From package 22
- `Message.tsx` now draws "from Health" and "About “…”: …", so `place/Conversation.tsx` no longer shows the quote of such a message a second time. It uses its own `isFromHealth`, because 22 does not export one. Test in `Lead.test.tsx`.

## 5. From package 18
- Deleted `place/TaskTools.tsx`: nothing in `src/` or `e2e/` imported it. It had no CSS or test of its own, and its only text, "More About This Task", stays because `task/TaskHeader.tsx` uses it, so `31.remove.json` stays empty.

## 6. The name of "Make {project} a Factory" (package 32)
- `board/Lead.tsx` uses 32's `makeTitle` and `useProjectName` (`setup/page/names.ts`) with the same action, `factory.setup.enable`. "Set Up a Software Factory…" is in `31.remove.json`; package 40 changed `board/Plan.tsx`, the only other user of that key, the same way and does not list it. For 24: `manage/ManageTab.tsx:32` still says "Enable Factory" for the same action.
