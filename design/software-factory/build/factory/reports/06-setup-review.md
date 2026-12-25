# 06 setup-review

Nothing was run: no build, no test, no formatter, no clippy.

## Files (all in `crates/ide-factory/src/`)
- Changed: `setup.rs`, `setup/cards.rs`, `setup/evidence.rs`, `setup/tests.rs`
- New: `setup/facts.rs` (facts for 07 to fill), `setup/board.rs` (rows of evidence, whose, column, order; an extra file)
- `kinds.rs`: no change needed

## Checklist
All lines are written. Different from the brief, or decided by me:
- `Add` and `AnswerQuestion` are also taken at any revision. `Correct`, `Unsure`, `Answer`, `SetPlan`, `SetKind`, `Skip` and `Propose` still need the revision that was read.
- `Same` is kept as `Propose{merge}`; `Answer` and `AnswerQuestion` to the question `first` are kept as `Add`.
- A commit that only seems to belong to a card (same folder, soon after) is now shown on the card as a row "same folder" and can be taken off. Before, it was a question that blocked the start, and the new page has no place to answer it. No correction is `required` any more.
- The question `land` ("Should finished work land by itself?") is gone: the new default (pull request, else the person's yes each time) answers it.
- An existing project can't start without a card of the team. With an idea nothing changes.
- With one failing test the origin says "It fails on main today, …". The branch name is the project's own.
- Branches and conversations without a ticket and without uncommitted files, untouched for 60 days, are not cards. The branches are counted in `facts.oldBranches`.
- The team keeps the cards it was given when the reading ended. Leaving one alone does not move another one up.
- The plan of an existing project now names only the team's cards as in scope.

## Integrator
**Expected test changes** (`setup/tests.rs`)
- `an_older_revision_is_refused_and_changes_nothing`: the refused edit is now `Skip`; the fixture has an open ticket, because a start needs a card.
- `an_uncertain_commit_must_be_answered_when_it_touches_open_work` became `an_uncertain_commit_is_on_its_card_until_somebody_takes_it_off`. This expectation changed on purpose, and the brief does not name it.

**07 (host reading)**
- Fill `TicketFact.{assignee, mine, column, comments, comment_by, comment, asks_review, threads, commit}`, `Evidence.branches` and `DocFact.lines`. Without `mine` and `assignee`, somebody else's ticket looks free.
- Fill facts through `review.facts()` and its functions (`found_command`, `trying`, `passed`, `failed`, `can_not_run`, `follow`, `left_alone`, `count_tickets`), then call `conclude`.
- `setup.reading` and `setup.stopped` must both be false before the last `conclude`; only then does the team get cards.
- Put the Lead's question into `talk` with `question: Some(setup::FIRST_QUESTION.into())`. `conclude` sets `answered`.
- Set the start with `review.accept(Some(now))`, and undo it with `accept(None)`. Both copies of the time change together.
- `load` marks an unfinished reading, and an unaccepted review of the previous version, as `stopped`; its trackers go back to waiting so they are read again.

**08 (start)**
- Take each card's number from `found.number`; it counts accepted cards in the order of `found`.
- CONFIG `build` and `tests`: `setup.facts.{build,tests}.command`. Checks: `drafted`.
- The team's cards are those with `whose == Team`; the repair card has order 0.

**33 (page)**
- Place in the plan is the position among the team's cards, not `order` (it starts at 0 with a repair card).
- `reason` is null on cards of the person and of others: write that line from `work`, or show `origin`.
- Row ids begin with `ticket:`, `pull:`, `comments:`, `branch:`, `folder:`, `session:`, `commit:`, `doc:`, `note:`, `failing:`, or are `asked`. The first row can't be taken off.
- Undo `NotPart` with `Correct{correction: "apart:<task>:<evidence>", apply: true}`; undo `Same` with `Correct{correction: "own:merge:<task>:<other>", apply: false}`.

**`engine/team.rs`**: `TEAM_EDITION` is 3; the file on disk already gives an older team its Committer.

## New host sentences
- Refusals: `{who} has {title}. The team leaves it alone` · `{title} is finished already` · `The card is about this. Take the card off the board when it is wrong` · `Say what should come first` · `Tell the Lead what should come first.` · `Hand a card to the team first.` · `Write the command` · `A command is one line` · `The command holds a secret, and it is written into the project. Put the secret into the environment` · `There is no card {id} in this review` · `There is no open question {id} in this review` · `There is no followed file {path} in this review` · `There is no evidence {id} in this review`
- Question: `What should come first?` with `Add tests for {folder}` or `Add tests`, and `Look for faults and list them`
- Cards: `Repair {n} failing test(s)` · `Repair the failing tests` · `They fail on {branch} today, before anybody changed anything` · `It fails on {branch} today, …` · `{test} passes` · `No test fails on {branch}` · `You asked for it` · `What you told the Lead`
- Reasons: `Nobody has started it` · `Nobody has started it, and the ticket says what should happen` · `Urgent, and nobody has started it` · `Urgent, and the ticket says what should happen` · `Next on the list in {file}` · `Listed in {file}` · `Goes on from your commit, in its own copy` · `Goes on from your {n} commits, in its own copy` · `Goes on from your pull request, in its own copy` · `Answers the comment in its own copy` · `Answers the {n} comments in its own copy` · `Starts from what you agreed in the conversation` · `Starts in its own copy. Your files stay as they are`. The reading agent may write its own reason instead.
- Rows: `Pull request {n}` · `{n} comment(s) to answer` · `Conversation “{title}”, {day month}` · `{file}, line {n}` · `{n} commit(s)` · `{n} file(s) not committed` · `yours` · `in {tracker}` · `same branch` · `same files` · `same folder` · `{n} min` · `{n} h`
- For the Lead: `You took {row} off {title}. Where does it belong?`

## Not checked
Compiling, clippy, formatting (some lines will be rewrapped), every test, and how good the reading agent's order and drafted checks are.

Later, for 09: `is_secret_name` and `looks_secret` in `setup/evidence.rs` are now `pub(crate)`; nothing else changed. Not compiled.

## For package 33: the order of the plan in one edit
New variant `SetupEdit::Order`, next to `First` in `crates/ide-factory/src/model.rs`. That file is package 01's; this variant is my only change there. `src/bindings.ts` must be generated again.

Wire shape: `{ "type": "order", "tasks": string[], "undoFirst"?: string | null, "toTeam"?: string | null }`

- `tasks`: ids of the team's cards in the order wanted. The team's cards that are not named keep their order behind them.
- `undoFirst`: the card whose last Do First is taken back. That Do First is removed, so the "put first by the person" mark is what it was before. Without `undoFirst` no mark changes.
- `toTeam`: a card that becomes the team's again and takes its place in `tasks`, in the same step. What was said last about leaving it alone is removed, so an earlier hand-over or Do First of it counts again. Name it in `tasks` too, else it stands where it stood in the plan, or last when it is new there. One that is the team's already is only ordered.
- Undo of Do First: `{type: "order", tasks: putBack(now, before, card), undoFirst: card}`, instead of the row of `first` edits.
- Undo of Leave It Alone: `{type: "order", tasks: putBack(now, before, card), toTeam: card}`, and no `whose` edit. `putBack` must put the card into `tasks` although it is not in `now`.
- Taken at any revision, all or nothing. An id that is gone: `not_found`. A card that is not the team's: refused with the new host sentence `{title} is not in the plan`; so is a `toTeam` card that is off the board. A `toTeam` card that is finished or somebody else's: refused with the sentences of `whose`. In both cases nothing changes.
- One edit is one new revision.
- `first`, and `whose` with `you` or `other`, are now kept each time they are said, with what was said before them, so taking back the last one brings the earlier one back.
- The talk with the Lead (07, `discovery/talk.rs`) does not offer `order`; its catch-all arms refuse it, so nothing has to change there.
- For 42/43: the sample has to carry out `order`.

Tests (not run): `taking_back_do_first_leaves_the_plan_as_it_was`, `an_order_names_the_cards_that_come_first_and_marks_none`, `a_refused_order_changes_nothing`, `an_order_is_one_message_on_the_wire`, `taking_back_leave_it_alone_leaves_the_plan_as_it_was`, `a_card_joins_the_team_in_its_place`, `a_card_that_can_not_join_the_team_changes_nothing`.

## For package 22
- `The reading was stopped. Go on with it, or read again, before starting.`
- From the two rounds before: `{title} is not in the plan`

## Gap round
- "A stopped review can be accepted" (`GAPS.md`, decided in `GAPROUND.md`): closed. `Review::acceptable` in `setup.rs` refuses a stopped review, as it does one that is still read. Test: `a_stopped_review_can_not_be_accepted` in `setup/tests.rs` (not run). Nobody else had added it.
- The Git guard of F3 is 07's, in `Discovery::accept`; not touched.
