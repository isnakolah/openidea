# G. Board, Lead window, notices, names, borders, motion (packages 14, 15, 16, 30, 31, 40)

Read on disk only. Nothing was built, run or looked at on a screen.

## Counts

| Check | Total | Done | Done but untested | Partly | Missing | Deliberate | Integrator | Unsure |
|---|---|---|---|---|---|---|---|---|
| 1. INVENTORY: Notices (5), Motion (13), Appendix E rows A1, A4, B2, B3, C, D1-D8, backend needs, traps, the 4 texts of B4 | 208 | 189 | 2 | 8 | 3 | 5 | 0 | 1 |
| 2. Brief checklists, tests and motion lines (92) and addenda (8) | 100 | 89 | 4 | 2 | 0 | 5 | 0 | 0 |
| 3. Hand-offs from the six reports and HANDOFFS.md, doubles counted once | 39 | 30 | 0 | 2 | 1 | 0 | 6 | 0 |

How to read these numbers:
- "Done" means the code is there and reads right. "Done but untested" holds only the cases where I looked for a test and found none. For the 46 rows of B3 I checked the code of each file for a leftover number, but did not look up a test for each row, so more of them may be untested.
- Motion rows of other packages (18, 21-23, 25, 26, 37, 39) were checked only for this: the named parts, groups and folds are in the code, and the scene exists. Their behaviour was not traced.
- Gaps 3, 4 and 7 are behaviour holes that are no row of the inventory, so they are in the table but not in the counts of check 1. Gap 5 covers three rows.
- Appendix E §3 (files touched) and §4 (tests that will break) are lists for the coder and are not counted.
- Not checked: how anything looks, both themes, real overflow, WebKit, timing.

The person's wishes:
- Jira key everywhere: holds on the factory's pages, except gaps 1-3, 5-7, 9 and 10.
- Questions on the cards, other actions behind the three dots: yes.
- Lines between columns; Done collapsed, scrolls sideways when opened: yes, tested in `e2e/factory-board.spec.ts:42`.
- No manual "link ticket" control: none found. "Links to Other Tasks…" links tasks, not tickets.
- Board, cards and card menus by keyboard: yes, tested in `Board.test.tsx` and e2e.
- Small widths: rules are in the CSS and e2e covers 900 px for the board, the Lead window and the notice. None of these tests has been run.
- Motion: every motion artboard has a scene and named parts. Reduced motion is covered by `src/ui/motion` and the rule in `global.css:32-51`.

## Gaps

| # | Rank | Check | Item (source) | Verdict | Evidence | Package | Exact work to order |
|---|---|---|---|---|---|---|---|
| 1 | wrong behaviour | 1 | Merge commits name the ticket key, without the factory's number (PLAN.md:926, decision 22; INVENTORY B4). No brief carries it, so nobody was asked | missing | `crates/ide-host/src/factory/landing.rs:113` still writes `{title} (#{task})`. On a Git host `(#52)` reads as pull request 52 | 11 | `landing.rs`, `integrate`: take `record.ticket.as_ref().map(\|t\| t.key.clone())` in the same read as the title (`:61-71`). Write `{title} (CRT-733)` with a ticket, `{title}` without. Leave the `mark` line as it is (`landed_before` reads it). Test: the message with and without a ticket has no `(#` |
| 2 | wrong behaviour | 1 | Pull request text without the factory's number (same decision) | missing | `crates/ide-factory/src/engine/review.rs:283-286` ends with "software factory (task #{}{candidate})." | 02 | `engine/review.rs`, `text`: end with "Built and tested by the {title} software factory." and add " (candidate B)" only when there is a candidate. The ticket already stands in the title and in "Ticket: …". Test in `engine/tests.rs`: body with and without a ticket has no `task #` |
| 3 | wrong behaviour | 1 | Host notices use the ticket's name (B2, B4) | partly | `src/features/factory/index.ts:36` gives `worded` alone; `src/workbench/notificationStore.ts:417-420` `backendText` adds no names. Without a window, `runner.rs:456-471` `announce` sends the raw text to the system notification. The question text can hold `#52` (`engine/decide.rs:88`) | 15, 16, 08 | (a) `index.ts`: `provideNoticeWords((s) => withNames(worded(s) === s ? txTemplate(s) : worded(s)))`, so that a text the factory does not know is still translated. Test in `index.test.ts`: "#52 …" becomes "CRT-733 …". (b) `runner.rs` `announce`: before `notify::show`, replace `#N` of a known task that has a ticket by its key (helper beside `prompts::numbered`). Test the helper: known with ticket, known without, unknown |
| 4 | wrong behaviour | 1 | One notice per question (A4, `board/notify.ts`) | partly | `runner.rs:1157` sends every `EffectKind::Notify` to the open windows, also with `decision: Some`. The page shows its own warning with "Answer" for the same question (`board/notify.ts:145-171`), and its own "The Lead is not answering" (`:177-191`) beside the host's (`engine.rs:883`). The host's has no key, so both stand in the bar ("1 of 2"), and it also appears while the Lead's window is open, where the page keeps quiet on purpose. It was so before the round | 08 with 16 | `runner.rs`: pass `decision.is_some()` to `announce`. When it is true and a window has the project open, emit nothing and return; without a window keep the system notification. Give the "Lead is not answering" effect the same treatment (a flag on the effect with `#[serde(default)]`). Test: with a window a question emits no `IdeEvent::Notify`; a "Version 4" notice still does |
| 5 | wrong behaviour | 1 | Refusals show the name (A4: `shared/decide.ts:35`, `task/open.ts:63`, `place/source.tsx:82`; B4: `IdeError` text may hold `#N`) | partly | `worded(...)` without `withNames`: `shared/decide.ts:40`, `task/open.ts:68`, `place/source.tsx:95`, `board/Team.tsx:387` (drawn plain at `:466`). Engine errors do hold numbers, for example `engine/decide.rs:598, 601, 968` | 22 (`decide.ts`), 18, 31, 40 | Wrap each in `withNames(…)` after `worded`, as `store.ts` `refused` does. Test in `shared/decide.test.ts`: an error "Nobody works on #52 now." is shown with "CRT-733". |
| 6 | missing feature | 1 | "{ref}: {answer}. The Lead has it." after an answer on a card (INVENTORY A4; PLAN.md item 29: "The notice comes without Undo") | missing | No sender in `src/features/factory` outside `sample/`; `shared/decide.ts:18-31` returns "done" silently. No brief has it as a checklist line | 30 | Send it where the board answers: `board/menu.ts` `answer` and `shared/NeedsBadge.tsx`, on outcome "done", level info, no Undo: ``tx`${taskName(task)}: ${answerWord(label)}. The Lead has it.` ``. Not from the Lead window's dock, where the next question shows it. New key in `30.en.json` and `30.zh.json`. Test in `menu.test.ts` and `NeedsBadge.test.tsx` |
| 7 | wrong behaviour | person's wish | Jira key in the Game views. The search order covers all of `src/`; no package owns them | missing | `src/features/game/PlayView.tsx:273`, `RoundView.tsx:60`, `PinsWindow.tsx:51`, `Versions.tsx:47` draw `#${task}` | nobody (suggest 40) | `RoundView` and `PinsWindow` have `detail.card`: show `card.ticket ?? "#" + card.id`. `PlayView` and `Versions` have only the number: use `detail.card` when it is that task, else keep the number. Features may not import each other, so do not import `shared/names`. Change the four keys from `#{…}` to `{…}`. Leave `store.ts:343`, which is read by an agent. Test in `trial.test.tsx` with a card that has a ticket |
| 8 | wrong behaviour (fails a unit test, so CI) | 3 | `--border-content` in the theme template (report 14, "for the integrator"; HANDOFFS.md:22) | missing | `crates/ide-host/src/bin/openidea-plugin/theme-template/themes/harbor-night.theme.json:26` goes from `--border` to `--border-popup`; `plugins/themes.md` has no `--border-content`. `scripts/theme/theme.test.ts:52` asks for every token | integrator | Add `"--border-content": "#2a333f",` after line 26, then `pnpm gen:theme-docs` |
| 9 | cosmetic | 1 | A reference is not written twice (B3 `place/Conversation.tsx:100`: "must also look for the name") | partly | `place/Conversation.tsx:140` looks only for `#52`. A message that says "CRT-733" gets the reference again, and `#5` is found inside `#52` | 31 | Use the check of `design/HistoryView.tsx:12-18` (number or name, no digit after it): move `names` to `shared/names.ts` and use it in both. Test in `Lead.test.tsx`: a message with "CRT-733" has no second reference |
| 10 | cosmetic | 1 | What is sent to the Lead carries the ticket (B3 `place/context.ts:64`: "ignores `card.ticket`") | partly | `place/context.ts` `pageOfTask` sends `ticket: mirror?.key ?? null`; the label is right | 31 | Use `ticketOf(card)` from `shared/ticketSummary.ts`. Test in `context.test.ts`: a team task with a ticket sends its key |
| 11 | cosmetic | 1 | Factory lines use `--border-content` (INVENTORY C) | partly | `shared/Message.module.css:124, 290, 660` and `shared/WriteBox.module.css:208` still have `var(--border)` | 22 (`Message`), 23 (`WriteBox`) | Replace the four by `var(--border-content)` |
| 12 | cosmetic | 1 | Hourglass where something is waited for (D8 names `manage/healthWords.ts:21`) | partly | `manage/healthWords.ts:20` `waiting: { icon: "clock" }` and `manage/healthNumbers.ts:211` "Wait for a Tester" with `clock` | 25 | Both to `"hourglass"` |
| 13 | cosmetic | 2 | A notice of one sentence ends with a full stop (contract C17) | partly | `setup/activate.ts:114` "The review is saved"; `task/open.ts:147` and `task/checksActions.ts:93` "The files of … could not be opened here" | 32, 18, 41 | Add the full stop and rename the keys in the package's `.rename.json` |
| 14 | missing test | 3 | e2e without motion (report 14; HANDOFFS.md:22) | partly | `playwright.config.ts` got only `motion.spec.ts`. No reduced motion in: `factory`, `factory-{browser,changes,checks,commit,design,documents,flows,review,standup,ticket,usage}`, `statusNews`, `notificationBalloonLayout`. A leaving copy or a sliding window can make them fail at random | integrator | Set `contextOptions: { reducedMotion: "reduce" }` in the shared `use` of `playwright.config.ts`. Exempt `motion.spec.ts` with `test.use({ contextOptions: { reducedMotion: "no-preference" } })`. The specs that set motion themselves keep it |
| 15 | missing test | 2 | Under 4 ms of work for 200 named things (brief 14) | partly | `e2e/motion.spec.ts` guards 16 ms; report 14 says 4 ms was not measured | 14 or testers | Measure once in Chromium and WebKit and write the number in the report. Tighten the guard if it holds |

## Deliberately not done

- "Raised from Medium 6 min ago by …": "The board reads no history per card … the tooltip says 'High priority in Jira'" (PLAN.md, section "can't be built", item 7).
- Undo of an answer: "the team may already act on it. The notice comes without Undo" (same list, item 29). The notice itself is gap 6.
- No notice for a comment that arrives: "the card's blue line and the news are enough" (PLAN.md, decision 31). None for "Copied" on the board (brief 16).
- "#51 is back in Planned." and "{ref} is first in Planned." as notices: not in any brief. The order is said to screen readers and Take Back shows the card. I found no written decision, so they count in the row marked "partly".
- `Factory-Task:` trailer: gone by the owner's decision (PLAN.md, section 7).
- `openFactory` keeps an accepted setup's scene: "there is no `openFactory` in `src/`" (report 15).
- Hand to Team has Undo although brief 30 says without: changed by the orchestrator after `takeFromTeam` was added (HANDOFFS.md, lines on 02, 18, 30).
- The either-way question is amber on the card, not soft: "matches the picture CommitAsk" (HANDOFFS.md, "30 corrected by the orchestrator").
- "Links…" keeps the name "Links to Other Tasks…" (report 30).
- No task names in pickers of NewTask and PlanForm: "neither form has a task picker" (report 40).
- `sample/kindsTwo.module.css` keeps `var(--border)`: "fixture page, leave or switch" (INVENTORY C). `place/worktreeBar.module.css:8` has it only as a fallback.
- `BrowserView.module.css:110` keeps its own `@keyframes live` (report 40); it has a reduced-motion rule.

## Unsure

- Agent session title `#{task} {title}` (`runner.rs:1427`). The factory's own rows use the name, but any place that lists the raw session title shows the number. Settled by: opening the agent list with a running Builder, or a decision whether the title takes the key.
- Limit notice when starts already wait as the project opens, or begin to wait in the first 2 s: `startAnnouncing` calls `announce(factory, null)`, which skips `limitReached`, and the next change sees "already waiting". Then the notice never comes until the line was empty once. The brief asks only for the change from empty to not empty. Settled by: a decision; the fix is to treat `before === null` as an empty line.
- At 224 px and less per column the three dots of a card show only on hover or focus (`card.module.css:319`). The menu also opens with a right click and Shift+F10. Settled by: a look at 900 px with the Lead window open.
- Whether anything overflows with long German or Chinese texts, and how the lines look in both Solarized themes. Settled by: running the e2e specs and a look.
