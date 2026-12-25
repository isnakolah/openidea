# D. One page for a task and its ticket (packages 17-23, 41, 42)

Read only: nothing was compiled, tested or opened. "Done" means the code is on disk and, unless said otherwise, a test for it is on disk; no test was run. Paths: `F/` = `src/features/factory/`.

## Counts

| Check | Total | Done | Done but untested | Partly | Missing | Deliberate | Integrator |
|---|---|---|---|---|---|---|---|
| 1. INVENTORY: 19 artboards, 95 element rows (App. A section 2), 17 rows of section 5, 12 of section 7, 20 of section 10 | 163 | 157 | 1 | 3 | 0 | 2 | 0 |
| 2. Briefs: 112 checklist lines, 22 addendum lines | 134 | 128 | 1 | 3 | 0 | 2 | 0 |
| 3. Requests in the nine reports (91 list lines) and HANDOFFS lines from these packages (30) | 121 | see below | | 1 (gap 5) | 0 | | see below |

How to read these:
- The totals are counted from the files. In checks 1 and 2, "done" is the total less the lines with a finding: every line was read against the code, but no line-by-line evidence list was kept. The 20 items of section 10 are traps, not elements; they were read for unhandled ones, not proven one by one.
- Check 3 is not split. Many of its lines are remarks or test expectations, not requests. Every request for a code change to another package was looked up: all are on disk except gap 5. What is left for the integrator is listed under the gaps.
- One gap can touch several lines, and gaps 2 and 6 were found outside the lists, so gaps and "partly" do not add up.

Asked for separately:
- **Manual "link ticket" control:** none in `src/`, `e2e/` or `docs/`. Tickets are found by the engine (`crates/ide-factory/src/engine/review.rs:71-125`), and e2e asserts that no such menu item exists. "Links to Other Tasks…" (`F/task/LinksPage.tsx`, `AddLink`) stays: it links a task to a task.
- **Newest first:** history and activity both, with unit and e2e tests.
- **Resizing:** the canvas shows a handle only on table columns. `F/shared/DocTable.tsx` has it by mouse and arrow keys, with Reset Widths; unit and e2e tests.
- **Keyboard and focus:** code and e2e tests are on disk for Escape order, back, views, menus, Details, chat. Not run.
- **Small widths:** container steps at 760/640/540/440/400 are in the CSS; e2e checks overflow at 900/760/640. Not run.

## Gaps

| # | Rank | Check | Item (source) | Verdict | Evidence | Package | Exact work to order |
|---|---|---|---|---|---|---|---|
| 1 | wrong behaviour | 1, 2 | A mention shows the person's name, not the Jira login (pkg-17:48; INVENTORY App. A section 2 D "Inline", section 7 row 12) | partly | Only `F/task/TicketCard.tsx:222` passes `people`. Not passed: the closed preview `TicketCard.tsx:216`; comments and replies in `F/shared/CommentCard.tsx:173, 321, 561, 579`. The host sends `@login` (`crates/ide-jira/src/wiki.rs:715`), so Jira comments show "@noor.bakr" | 18 (preview), 22 (comments) | `TicketCard.tsx:216`: add `people={dossier ? peopleOf(dossier) : undefined}`. Comments: give `CommentCardView` optional `people` and `files`; for a Jira comment fill them in `CommentThread` from the ticket the page has already read (`peopleOf(dossier)`, `dossier.attachments`; do not start another read); pass both to the four `WrittenText`. Memoise the map: `WrittenText` memoises on it. Tests: a comment and a reply with `@noor.bakr` show "@Noor Bakr" and an unknown login stays (`CommentCard.test.tsx`); the closed preview shows the name (`TicketCard.test.tsx`) |
| 2 | wrong behaviour | 2 | Same line, for logins that are e-mail addresses | partly | `REFS` in `F/shared/message-blocks.ts:89-92` stops at the second "@": for "@jdoe@example.org" it captures "jdoe" (pattern tried alone in node). `peopleOf` is keyed by the full login, and `crates/ide-jira/src/model.rs:22` gives `jdoe@example.org` as the example of a login. So the name is never found, even in the open ticket | 17 | In `REFS`, let the login take an optional domain: `(\w(?:[\w.:+-]*\w)?(?:@\w[\w-]*(?:\.\w[\w-]*)+)?)`. No lookbehind. Test in `MessageText.test.tsx` beside "mentions people by their name…": "Ask @jdoe@example.org." with that login in `people` shows the name and keeps the full stop; "noor@example.org" stays text |
| 3 | wrong behaviour | 2 | More has "Open CRT-733 in Jira" (pkg-18, checklist line "More") | partly | `F/task/menu.ts:163` offers it only with `detail.ticket?.url`. The header uses `jiraUrlOf(page, dossier)` (`TaskHeader.tsx:240`, `pageOf.ts:35`), which also knows the read ticket and `card.external`. The entry can be missing while the key beside it opens Jira | 18 | `taskMenu(detail, factory, jiraUrl: string \| null)`: build the entry from `key` and `jiraUrl`; `TaskHeader.tsx:210` passes what `jiraUrlOf` gives. Test: a task with `ticket: null` and a Jira `card.external` has the entry and opens that address; without any address it has none |
| 4 | missing test | 1, 2 | "See What Changed", "Watch It Live", "Play the Recording" in More (pkg-18, checklist line "Try It Yourself…"; INVENTORY App. A section 5; report 21 "For package 18") | done but untested | Entries at `F/task/menu.ts:137-160`. No unit or e2e test names any of the three in the task's menu; only "Try It Yourself" has one (`e2e/factory-task.spec.ts:139`). Their old tests left `Activity.test.tsx` | 18 | New `F/task/menu.test.ts` for `taskMenu`: each entry appears only with its condition (landing or candidate; `liveOf`; an available recording) and runs its action. Put the test of gap 3 here too |
| 5 | cosmetic | 3 | Host text goes through `worded` (HANDOFFS:206 says every place is done) | partly | Raw still: `F/manage/Skills.tsx:54`, shown at `:580`; `F/task/Activity.tsx:170-171`, the reasons `jira` and `pullRequest`. In Chinese they stay English | 22 | `Skills.tsx:580`: `title={error === null ? "Reading the skills…" : worded(error)}`. `Activity.tsx:170-171`: `worded(jira)`, `worded(pullRequest)`. Test in `Activity.test.tsx`: a known host sentence as the reason is shown in the chosen language |
| 6 | cosmetic | 2 | Own CSS uses `--border-content` (PLAN.md:712) | partly | `var(--border)` left in `F/shared/Message.module.css:124, 290, 660` and `F/shared/WriteBox.module.css:208`; in light it is paler than the lines around it | 22 (Message), 23 (WriteBox) | Replace the four by `var(--border-content)`. No test |

### Left for the integrator (expected, not gaps)

- Regenerate `src/bindings.ts`: it has none of `jiraDeleteComment`, `commentPostNow`, `takeFromTeam`, `overviewAsk`. Until then the area does not type-check.
- Merge `text/NN.*.json` with the rename and remove files. By hand: drop "#" from the other languages' values of 17's renames; add "。" to the Chinese texts named in reports 18 and 41. "Set It Aside" (`en.json:8893`) and "More for This Comment" (`en.json:5746`) are still in the catalog.
- `e2e/factory.spec.ts:95`: "4 of 6, 1 failed" becomes "4 of 6 pass, 1 failed".
- `F/manage/limits.test.tsx:149` expects "#45"; it may need the ticket's key (HANDOFFS:29).
- Run `oxfmt`; several reports say their files were formatted by hand.

## Deliberately not done

| Item | Decision | Where |
|---|---|---|
| File chip tooltip "Attached in Jira. Opens here" | The file opens in Jira or the browser, so it says "Open it where it is attached" | report 18; HANDOFFS:101 |
| Strip "No longer yours in Jira" | Said once, in the overview | report 18; HANDOFFS:107 |
| "Open the Merge" in the strip while the question waits | The question has it | HANDOFFS:101 |
| History line for "Pull request approved"; who merged; an epic's status when nobody read it | The data is not kept | report 20; HANDOFFS:79 |
| Chip "OrderService.cs planned" | Left out | HANDOFFS:89 |
| Check by the Lead before words go to Jira | Posted at once, with Undo | PLAN; HANDOFFS:89 |
| Overview while the Lead rewrites it | The old lines stay | HANDOFFS:71 |
| Quick chips below 480 px | Hidden | report 19 |
| Name "Set It Aside" from the canvas | "Set Aside" everywhere | report 18; HANDOFFS:125 |
| Section for limits on the task's Usage page | A popup, as on the canvas | HANDOFFS:171; report 41 |
| Masking secrets in the diff viewer, Checks code view and Coverage | Known limit: whole files are read on the person's own machine; patches are masked | HANDOFFS:171; report 41 |
| Some short host sentences in Chinese | Stay English: agents' own words would match them | HANDOFFS:96 |
| Counts that differ from the pictures (2 comments for 1, 8 for 7) | Follow from the sample's data | HANDOFFS:197 |

## Unsure

| What | What settles it |
|---|---|
| Types, all unit, e2e and Rust tests of the area | Run them after the bindings and texts are in |
| Both themes, long Chinese texts, widths between the tested steps | Look at the scenes in the app |
| Focus return, the chat's hand-over to the activity as one movement, holding the reading position | WebKit, in the real app (`MotionChat`, `MotionAttach`) |
| Scene `TicketLong` (`F/sample/ticket.ts:424`) presses "Show All" in a list row; report 18 said it waits 2 s for nothing | Open the scene. If no row has that button, remove `unfold` |
| `MotionTicket` is opened only by the general scene test (`e2e/factory.spec.ts:18`); its movement has no test | A look by the tester, or a test like those of the other motion scenes |
| How a mention in an Azure DevOps comment reads: the host passes the text as it comes (`crates/ide-host/src/factory/comments.rs`, `of_thread`), and no code handles an `@<id>` form | A real pull request comment with a mention |
