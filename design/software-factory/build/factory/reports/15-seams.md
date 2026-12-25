# 15 seams

Nothing was run: no type check, tests, formatter, lint or browser.

## Files
- New: 8 icon pairs (`src/ui/openidea/general/{hourglass,expand,gauge,idea,pulse,doneSmall,failedSmall}`, `agents/roleCommitter`), `src/ui/RoleFace.tsx` + `.module.css`, `src/features/factory/shared/names.ts` + test, `src/workbench/contributions/workPlaces.ts` + test.
- Changed: `src/ui/icons.tsx`, `src/workbench/contributions.ts` (re-export), `src/features/factory/{index.ts,client.ts,store.ts,store.test.ts}`, `shared/RoleFace.tsx` (now a re-export) + test, `sample/{client.ts,client.test.ts,current.ts,scene.ts,people.ts}`.
- Deleted: `shared/RoleFace.module.css` (moved to `src/ui`).
- Not changed: `ticketSummary.ts` and its test.
- Text: `15.en.json`, `15.zh.json` (one key, "Committer"). Nothing to rename or remove.

## Not done
- "`openFactory` keeps the scene of an accepted setup": there is no `openFactory` in `src/` or in the briefs. Instead the sample's `activate` keeps the setup and sets `acceptedMs`.

## For the integrator
- Regenerate `src/bindings.ts` first. `client.ts`, `names.ts` and the sample use the new types, commands and actions.
- `sample/scene.ts` imports `./scenes/{onePage,commit,motion,factory,setupPage,run}`, which did not exist when I finished (42, 43, 37). Until they do, no sample scene opens and tests that import `scene.ts` fail.
- Import the faces from `@/ui/RoleFace`; `src/ui/index.ts` was not mine.
- `Scene` has four more optional fields. `answers`: a method there can hand on with `this.act!(action)`. `replies`: the Lead's words, 300 ms later. `light`: opens in the light theme. `width`: only a hint, the test sets the window size.
- `ticketComment` now returns the comment. I added `ticketCommentDelete(key, id)`, which the brief did not list, for undo on a ticket without a card.
- Older remote server: `setupLook` and `undoStartPreview` fall back to neutral answers when the command is missing. The other new calls reject as before.
- Sample limits: an included file stays in `sheet.adding`; `commitPlan` makes one commit of all paths; `setupTry` always passes; the setup edits `correct`, `answer`, `unsure`, `propose`, `skip`, `addSource` and `setKind` change nothing.
- Behaviour change in the sample: `setupEdit` now applies the other edits and raises the revision; it used to return the setup unchanged.
- Two cards with one key: the lower number keeps "CRT-733", the later one is "CRT-733 #57".

## Host sentences
None new.

## Not checked
Types, tests, formatting, knip; the icons and the Committer's face on screen in both themes; the fallback against a real older server.

## Added later (nothing was run)
- `sample/client.ts` `refreshSources`: a reading starts at once and ends 300 ms later, then the window reads the board again. Sources and `outside` get a new `lastMs`; the cards do not change, so the board can say "Read. Nothing new.". A scene that shows Jira out of reach keeps its problem, unless its `jiraDown` is set to `null`. One named source is only read again, without the board's reading. Without a factory it is refused. `answers` still overrides it. Two tests in `client.test.ts`.
- `names.ts`: not changed. `nameOf` never returned "Conversation"; it returns the number, "#64", which is also what `ref()` in the canvas gives a card without a ticket (`logic/data.js`, used by `board.js`). The canvas writes "Conversation" only on the setup board (`logic/setup.js`), beside the title. New test: two conversations with one title are "#64" and "#65".
- **Request to 30:** the "Conversation" comes from `cardName` in `board/model.ts`. Replace its uses with `nameOf` (`Card.tsx`, `waits.ts`, `menu.ts`, `Board.tsx`, `model.ts`), delete it, and expect "#72" in `model.test.ts` line 159.
- `index.ts`: `activate()` calls `startWorkPlaces()` of 31 after `activateDesign()`; it stops with the others.
- `ticketHistory(key)` (for 20) in `client.ts` and `sample/client.ts`, with 20's lines. The host command exists: `jira_activity(base_url, key, limit) -> Vec<JiraActivity>` in `crates/ide-host/src/ops/jira.rs`, newest first, at most 200, open to remote windows, and it was already committed on the development branch before this change (not on the main branch, so a server built from there does not have it). There is no fallback on purpose, as an empty list would look like a ticket without a history: a failure rejects, and 20's `jiraHistory.ts` then says that Jira's part is missing. An older server sends only the earlier kinds of events. The new kinds (`priority`, `created`, `attachment`, `link`) are in Rust but not yet in `src/bindings.ts`: regenerate it. The sample gives `answers.ticketHistory`, else an empty list; with `jiraDown` it rejects. One new test in `sample/client.test.ts`; the host call itself has no test.
- Seen, not mine: `task/TicketPage.test.tsx` lines 14 and 46 use `forgetJira` from `./jiraHistory`, which exports `forgetJiraHistory`. That test fails until its owner (or 20) makes the names agree.
- Sample `commentPostNow` (for 23): a reply that is posted clears the draft waiting on that comment ("replyWaits" becomes "answered"); a post to Jira now fails while the scene has `jiraDown`, and a failed post, also through `answers.act`, leaves the draft. One new test covers both.
- For 22: `"committer"` is in `ROLES` of `shared/ui.tsx` (17's file, this one addition), so `Avatar` draws its face; `refused` in `store.ts` asks `worded` first and `txTemplate` for what that does not know (errors of Git or Jira), then puts the names in. No import cycle: `hostWords` does not reach `store.ts`. Tests in `RoleFace.test.tsx` and `store.test.ts`.
- For 18: icon pair `src/ui/openidea/general/collapse(.svg,_dark.svg)`, registered as `collapse` beside `expand` in `icons.tsx`; path as in the canvas (`icons.mjs`), same grid and stroke as `expand`. Not seen on screen.
- Sample `takeFromTeam` (for 02, 18, 30): puts the card and its page back as they were before `handToTeam`; new messages, comments, links and ticket moves stay. It refuses with the engine's two sentences: "The team has begun #{n}. ..." once a member has it, it left Planned, a question about it was asked or the person posted a comment; "Nothing shows how #{n} was ..." when it was not handed over or is back already. Not modelled: a new pull request, a workspace, a move by the Lead. Three tests in `sample/client.test.ts`. Needs the regenerated bindings.
- For 27: `TaskRef` in `shared/ui.tsx` (17's file) shows the task's title on keyboard focus too (`data-tooltip-focus`) and gives it to screen readers as `aria-description`; its name stays "CRT-733". New `shared/TaskRef.test.tsx`.
- `TicketRef` in `shared/ui.tsx` does the same for a Jira key written in a text: the title comes from the board's card, else from the ticket as it was read last (`useKnownTicket` of `task/jira.ts`). Nothing is requested for it; without a title there is no tooltip. New `shared/TicketRef.test.tsx`.
- For 16: `activate()` in `index.ts` starts with `provideNoticeWords(worded)`, so the host's notices are in the person's language; deactivating takes it away again, last of all. New `src/features/factory/index.test.ts` (the other parts of the feature are mocked there).
- For 26: in the sample an accepted new rule keeps the proposal's id, as `add` in `engine/rules.rs` does, so its row travels to "In effect"; also as there, its source is `lesson` and it is "suggested by the Lead" only without a message of the person's. Such a rule is removed with `forgetLesson`, which `sample/health.ts` (43) answers for repairs only, so `client.ts` removes it and puts it back. Test updated.
