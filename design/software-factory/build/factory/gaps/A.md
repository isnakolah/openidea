# A: the Rust engine (packages 01, 02, 03, 04, 06)

Read-only. Nothing was compiled and no test was run, so "done" means: the code is on disk and reads right, and a test for it exists where one was asked.

## Counts

| Check | Total | Done | Done but untested | Partly | Missing | Deliberate | Integrator / final report |
|---|---|---|---|---|---|---|---|
| 1. INVENTORY, engine part (App. A §7: 12, App. B §3: 19, App. C §3: 2 of 14, App. D §C: 7 of 10, App. E §2: 6) | 46 | 40 | 1 | 1 | 0 | 4 | 0 |
| 2. Checklists, tests and addenda (01: 22, 02: 19, 03: 14, 04: 11, 06: 15) | 81 | 80 | 1 | 0 | 0 | 0 | 0 |
| 3. HANDOFFS lines whose source is 01, 02, 03, 04 or 06 | 37 | 29 | 0 | 1 | 0 | 0 | 4 |

- Check 3 adds up with 3 lines that were only sampled: the host sentences for package 22 (lines 8, 19, 36). Only six sentences were looked up, and all six are in `hostSentences.ts`. The others were not checked.
- App. C: the other 12 rows belong to 12 and 13. App. D: C.7, C.10 and C.11 belong to 07 and 08. C.6 was checked only for the agreed command (`files::commands`). None of these is counted.
- Tests were matched to the checklists by name. About twenty bodies were read, not all.
- The "For package NN" sections of the five reports repeat the HANDOFFS lines and are not counted twice.

Exhaustive matches and literals (scripts over ide-factory, ide-host, ide-core, ide-run, ide-dap, ide-jira, ide-agent, src-tauri):
- `match` over `Role`, `FactoryAction`, `EffectKind`, `SetupEdit`, `ErrorData`, the health, talk and commit enums: no match without its new arms. `commits.rs:82` has a guard arm.
- Struct literals: none of this round's changed structs lacks a field. Literals inside macros were skipped.
- TypeScript: every `Record<Role, …>` has `committer` (`RoleFace.tsx`, `Conversation.tsx`, `team.ts` twice, `people.ts`, `ActivityBox.tsx`, `standing.ts`, `Review.tsx`, `BrowserView.tsx`). `healthWords.ts` has `leftOut` and `ignore`. `jira/ticket/activity.ts` has all new kinds and ends in `satisfies never`.

No gap of rank "blocks the build" was found. Only a compiler can confirm that.

## Gaps

| # | Rank | Check | Item (source) | Verdict | Evidence (file:line) | Package | Exact work to order |
|---|---|---|---|---|---|---|---|
| A1 | wrong behaviour | 1 | The person's own work as a card (INVENTORY App. D §C.4, §C.5; `HandToTeam` starts from `own.commit`, PLAN.md:567) | partly | `card.own` is written once, at the start (`engine/start.rs:122`), and only cleared later (`start.rs:200`). `engine/worked.rs` `found` handles tickets with a key only. `hand_over_own` (`start.rs:185`) takes the stored `own.commit`. | 02 (`engine/worked.rs`), 08 (`H/worked.rs`, `H/runner.rs`) | See "Work for A1" below. |
| A2 | missing test | 2, 3 | `person_start` against a running factory (brief 04, HANDOFFS line 9: "write one") | done but untested | Its only test is `gate.rs` `without_a_factory_the_person_waits_for_nothing`. `runner.rs:3051` uses `gate::start_now`, but for an agent's start. Order and one-time pass are tested in `line.rs` only. | 04 or integrator | In `H/gate.rs` or `H/runner.rs` tests, with the `Shop` harness: (a) at a full limit with an agent's start waiting, `person_start` is shown first with `yours`, `config` and `place`; (b) `start_now` with its id returns `Some(Room)`, and the agent's start still waits; (c) cancelling gives `Cancelled` and leaves no line in `usage.queue`; (d) pausing the factory while it waits gives `None`. |
| A3 | cosmetic | 1 | Board menu of an own card (App. D §C.4) | partly | `board/menu.ts` `outsideMenu` offers Set Aside to nobody and "Stop Following" to followed tickets only. The same card's page has Set Aside (`task/menu.ts` `taskMenu`). | 30 | In `outsideMenu`, when `card.own` is set, add the "Set Aside" item of the normal menu (`putAside(card.id, …)`, disabled when `fixed`). Test in the menu's test file: an own card has it, an assigned ticket has not. |
| A4 | cosmetic | 3 | `try` as a temporary kind (HANDOFFS, 08: "never written now (remove)") | integrator | `H/resources.rs:43` `TEMPORARY`; the test at `resources.rs:1726` still expects a `try` copy to go. `saved.rs` has no such kind. | integrator | Remove `"try"` from `TEMPORARY`. In `saved_files_stay_and_only_old_temporary_copies_go` use another kind (`commit`) for the second copy, and add a `try` copy to those that stay. |
| A5 | cosmetic | 3 | `FactoryService::start_now` | done, unused | `H/mod.rs:394` has no caller; the command calls `gate::start_now` itself (`ops/factory.rs:310`). The 08 addendum kept it because "package 01's command calls it". | integrator | Delete the method, or let the command call it. |

### Work for A1

What goes wrong today, read from the code:
- The person commits more after the start, then uses Hand to Team: the team starts from the old commit, and the notice names the old number of commits.
- Their pull request is merged: the card stays in Review. `merged_pull_request` (`on_word.rs:208`) leaves out every `is_mirror()` card.
- "2 comments to answer" stays on the card for good, because `own.threads` is never read again (`board/Card.tsx` `commentsOf`).

To order:
1. `engine/worked.rs`: `SeenBranch` gets `commit: Option<String>`, `ahead: u32` (commits not on the project's branch) and `uncommitted: u32`.
2. `H/worked.rs` `branches`: fill them from Git, `uncommitted` from the branch's worktree.
3. `engine/worked.rs` `found`: for each open card with `own`, find its branch by `own.branch` and update `commit`, `commits`, `uncommitted` and `last_ms`. A source that is `None` changes nothing. `changes` must answer true for such a difference.
4. A pull request in `seen.pull_requests` with the number `own.pull_request` that is merged closes the card through `on_word::close(…, Some(pr))`.
5. `own.threads`: read it again in the runner for the person's open pull requests (as `discovery/trackers.rs` `own_pulls` does), or hide the count on the card once it can't be current.
6. `HandToTeam` on an own card: the host reads the branches once before the action, so a commit made a minute ago counts.
7. Tests: in `engine/worked.rs`, a newer commit updates the card and the hand-over starts from it; a merged pull request closes it; an unread source changes nothing. In `H/worked.rs`, ahead and uncommitted from a temporary repository.

If this is too much for the round, do 1 to 3 and 6. They stop the team from starting on old work.

## Deliberately not done

- "Raised from Medium 6 min ago by …" (App. E §2.2): "The board reads no history per card. The History tab has it; the tooltip says 'High priority in Jira'." PLAN.md:859
- Undo of an answer (App. E §2.4): "the team may already act on it. The notice comes without Undo." PLAN.md:893. The other half, Undo of Hand to Team, is built (`TakeFromTeam`, `engine/handed.rs`).
- The reason on a number tile, "4 for a missed edge" (App. B §3): "the record has the count of the same reason, not its name in two words." PLAN.md:866
- A criterion's origin as a field (App. A §7 no. 10): the inventory allows "field on `TaskCheck`, or accept word matching". No field was added; brief 19:67 asks for "added by the Lead only when sure".
- Look-back proposals beside the suggestions of Health (App. B §3): they still go to the Lead. See Unsure 1: no written decision was found.
- `name`, `group`, `earlier`, `reworded_ms` on `Kept.words` and not on `Rule` and `Lesson`: HANDOFFS line 21, report 03:11.
- Old lines of an overview stay while the Lead rewrites them: HANDOFFS, 19 → integrator ("Host gap for the final report").
- A row for `recovered/` under "What uses it": HANDOFFS, 04 ("Not built this round").

## Unsure

1. Look-back proposals (`retro`) go to the Lead, who may carry them out without the person. It is counted as deliberate, but I found no sentence that decides it. The orchestrator can settle it.
2. Whether everything compiles. Settled by `cargo check --workspace --all-targets` and `pnpm typecheck` after the bindings are generated.
3. A Jira ticket's card shows the total of its comments ("3 in Jira", not marked as waiting), not those to answer. It reads as a choice; no decision names it. Settled by the canvas of the board card.
