# Only your own tickets, and trackers you can leave out

Nothing was run: no build, no tests, no formatter. `src/bindings.ts` has to be regenerated first.

## What each tracker is asked

| Tracker | Before | Now |
| --- | --- | --- |
| GitHub, full read and every 15 minutes | `gh repo view` and `user`, then up to 5 pages of all issues and 5 of all pull requests, 100 each: up to 12 calls | `user`, then 3 searches of at most 100: `involves:<login> is:open`, `involves:<login> is:closed updated:>=<30 days ago>`, `review-requested:<login> is:pr is:open`. Then `pulls/{n}` for the person's own open pull requests only, at most 20. Without a sign-in: no search at all |
| Azure DevOps, same | 2 lists of 50: every active and every completed pull request. Work items of the first 40. Details and comments of their own open ones | 4 lists of 50: created by them (`creatorId`) and reviewed by them (`reviewerId`), active and completed. The rest as before, for these only. Work items also bring who has them and who made them, in the same request |
| Jira | 2 searches and 1 count | The same (not in scope) |
| Azure DevOps, every 3 minutes, for the cards | The newest 100 active and 100 completed pull requests of everybody, per repository | The same, but nothing when Azure DevOps is left out |

GitHub's repository is the one of `origin`, never `gh`'s own choice.

## The repeated read of Azure DevOps

- **Tried**: only the person's four lists, and up to 20 single lookups for the cards, in place of the two lists of everybody's.
- **Undone**: for one repository the requests rose from 2 to between 4 and 24 per reading, and matches by title were lost.
- **Remains**: the two lists every 3 minutes, matched as before, and the docs that now say "every 3 minutes".

## What "related" means

One place: `TicketFact::is_related` in `crates/ide-factory/src/setup/evidence.rs`. A ticket is the person's or related when
`mine` is set or `ties` is not empty. A tie is Assigned, Author, Reviewer, Involved (mentioned or commented; GitHub's search
does not say which) or Following (Jira). A ticket nobody has, and nobody related them to, is not theirs. The cards, the
finished ones too, and the counts use this test. A setup that was not started yet reads its trackers again once (`EDITION` 2).

Jira's count now takes followed tickets as theirs, because they are on the board: "2 of 31", where it was "1 of 31".
GitHub and Azure DevOps have no total, so the fact says "GitHub, 4 for you".

## Leaving a tracker out

- **In setup**: the fact Tickets has a button on each tracker, also while it waits to be read. It uses the existing `Skip`: the
  tickets are forgotten and their cards leave the plan. A card that also has a branch or a conversation stays through that. The
  notice has Undo, and the popover has a way back, which reads the tracker.
- **In a running factory**: Settings, Sources, one button per tracker. Its cards are set aside with "You left GitHub out" when no
  work was begun. Cards with work, a pull request or a review, and finished ones, stay. No task is deleted. Bringing the tracker
  back takes exactly those cards back. A card the person set aside themselves stays aside.
- **Not asked any more**: full read, single refresh (refused with "You left it out"), the Jira mirror, the pull request mirror,
  review requests and the reviews followed. An answer that was on its way is dropped.
- **Still asked**: the team's own pull requests (`watch_reviews`), comments on begun tasks (`comments::read_all`), and what the
  person opens themselves.

Actions: `factory.source.leaveOut`, `factory.source.bringBack`, `factory.setup.source.leaveOut`, `factory.setup.source.bringBack`.

## IPC changed: yes

- New command `factory_leave_out_source(source, out)`. I wrote its line in `src-tauri/tests/commands.snap` by hand.
- New `SetupEdit` variant `bringBack { source }`.
- `AdoWorkItem` has `assignedTo` and `createdBy`.

TypeScript does not compile until `pnpm gen:bindings` has run.

## Files

- `crates/ide-factory/src`: `setup/{evidence,cards,board,facts}.rs`, `setup.rs`, `model.rs`, `engine.rs`, new `engine/sources.rs`
- `crates/ide-host/src`: `factory/discovery.rs`, `factory/discovery/{trackers,look,repository}.rs`, `factory/{mirror,runner}.rs`,
  `ops/factory.rs`, and the test server `factory/review/stand_in.rs`
- `crates/ide-github/src/lib.rs` (`login`), `crates/ide-azure-devops/src/{api,model}.rs`
- `src/features/factory`: `manage/{Sources.tsx,activate.ts,records.module.css}`, new `manage/sourceActions.ts`, new
  `shared/trackers.ts`, `shared/hostSentences.ts`, `client.ts`, `sample/{client,setup,setupWay}.ts`, `setup/activate.ts`,
  `setup/plan/{FactPopover.tsx,PlanPopover.tsx,corrections.ts}`, `setup/page/factList.ts`
- `en.json`, `zh.json`; docs `start`, `known-limits` and `index` in both languages

## Tests

- Rust, new: the three searches and what is looked up after them; nothing asked without a login; `origin`'s repository; whose a
  work item is; the four Azure lists against the test server; the search parameters; the related test with finished ones of
  others; skip and bring back; cards set aside and brought back; a left-out tracker is refused and passed over; the runner asks
  Azure DevOps nothing while it is left out.
- Rust, changed: the GitHub mapping (new arguments), Jira's ties, the Jira count (2, 29, 31), a GitHub ticket that needed a tie, the
  work item parser. The test server now honours `creatorId` and `reviewerId` and keeps the paths it was asked.
- TypeScript, new: the Sources button, the setup popover, the way back during a reading, the fact without a total.

## Look at these first

1. `gh api search/issues?q=…` with `+` and `%3E%3D` in the endpoint, and that the answer has `items` with `number`, `user`,
   `assignees`, `pull_request.merged_at` and `state_reason`. Written from GitHub's documentation, never called.
2. A sign-in through a GitHub App may get 422 for a search without `is:issue` or `is:pr`. A normal `gh auth login` should not.
   Any failed search makes the whole source Failed.
3. A renamed repository: the search takes the name in `origin` as it is. SSH aliases are known only as `github.com-…`; an Enterprise server only
   as `github.…`. Others now count as "not on GitHub".
4. The id in `System.AssignedTo` may differ from the signed-in id. Then the sign-in name decides, which is empty on some servers.
5. The runner test `azure_devops_is_asked_nothing_while_it_is_left_out`: I could not see whether `mirror_jira` runs whole in that setup.
6. Unused imports in `trackers.rs` and `discovery.rs`; formatting everywhere (`cargo fmt`, `pnpm format`).
7. The new 24px column in Sources at 440px and narrower.

## To try by hand

1. Set up a project on GitHub: only your tickets come, none of others in Done, and it is quick.
2. Leave GitHub out while it is still read, then use Undo.
3. In a running factory leave Jira out. Cards without work go, the one with a branch stays. Wait two minutes, bring it back.
4. Both buttons with the keyboard: the focus stays on the button.
5. Sign out with `gh auth logout`: the source says "Not signed in to GitHub here".

## Worth knowing

- Other people's finished tickets that an earlier start put in Done stay there.
- Commits of other people still make finished cards; they come from Git, not from a tracker.
- A review request from GitHub has no branch on its card, because only the person's own pull requests are looked up.

