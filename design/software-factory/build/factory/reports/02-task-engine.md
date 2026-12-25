# 02 task-engine

Nothing was run: no build, no test, no formatter, no type check. `ide-factory` does not compile until request 1 below is done.

## Files
- New: `crates/ide-factory/src/engine/overview.rs`
- `crates/ide-factory/src/engine/{talk,orders,comments,mirror,outside,worked,review,reviewing}.rs`, `engine/comments/tests.rs`, `crates/ide-factory/src/standup.rs` (test literal only)
- `crates/ide-host/src/factory/{comments,mirror,review,reviewing}.rs`, `crates/ide-host/src/ops/jira.rs`
- `crates/ide-jira/src/{activity,wiki,api,lib}.rs`
- Assigned later: `crates/ide-factory/src/engine/on_word.rs`, `src/features/jira/ticket/activity.ts` and `activity.test.ts`; text in `text/02.en.json` and `text/02.zh.json`
- Not changed, nothing needed: `engine/{standup,ticket}.rs`, `H/worked.rs`, `ide-jira/src/comment.rs`

## Requests (file, place, exact change)
1. **Needed to compile; routed to package 01's coder.** `crates/ide-factory/src/state.rs`, `struct ReviewUpdate`, after `conflict`:
   ```rust
   /// How many people have to approve; `None` when that is not known.
   #[serde(default)]
   pub required: Option<u32>,
   /// The build the merge waits for, and its page.
   #[serde(default)]
   pub build: Option<BuildState>,
   #[serde(default)]
   pub build_url: Option<String>,
   ```
   and `required: None, build: None, build_url: None,` in `fn update` of `engine/scenarios.rs` (about line 563) and of `engine/tests.rs` (about line 2747).
2. Regenerate `src/bindings.ts`: `jira_add_comment` answers a `JiraComment`; `jira_delete_comment(base_url, key, id)` is new (this is the backend for 15's `ticketCommentDelete`).
3. 08, optional: `runner.rs` records a push only together with its pull request or as a later push. If the push works and opening the pull request fails, `state.outward` stays empty; set it there.

## Checklist
All lines are written. `required` / `build` / `build_url` depend on request 1.

## Different from the brief, or worth knowing
- **Overview, first words:** "first" and "before" are kept only while the task stands where it did. Words for a new state are new first words. Undo twice is a redo.
- **Post at once:** the engine first keeps the words as a draft that is being posted, then the host posts them. The final receipt's `made` is the real id. A repeated request answers the stored receipt, whose `made` is the draft's id. A draft of the Lead's is set aside during the post (see the end). Only another draft of the person's own that has not failed refuses a reply.
- **Undo of a posted reply:** `commentDelete` takes a reply's own id as `comment`, without `reply`.
- **On a ticket of the person's own,** `AskInTask` asks only the Lead, whoever is named, and carries out no order. The same holds for 01's `own` cards, because `is_mirror()` covers them.
- **Overview questions** hold no other work up, like Health questions (`talk::only_asks`). "Set #6 aside" under an overview is still carried out at once (`orders::carry_out` excludes only Health). Closing tasks and moving tickets on the person's word (`on_word::order`) is refused from both.
- **Who moved a ticket:** when a read shows a new status, the host reads that ticket's history (at most 20 tickets a read). If that fails, the move is recorded without a name. The factory's own steps use the person's sign-in, so they count as the Lead's only when the task has a pull request, the status is the workflow's `review` or `merged` step, and the author is the person signed in. A person who makes exactly that move by hand in Jira is shown as the Lead.
- **Pull request:** the policy check has `blocking`, no "required" flag, so `required` is the most approvals a blocking policy asks for. The build page is made from the pull request's address. `required` keeps its last value when the policies can't be read; the build does not.
- **`{expand}`** becomes a fourth-level heading and its content, and is named in `lossy`. A break is a Markdown hard break in text and `<br>` in a table cell: the page has to show `<br>` in cells as a break (17). A `\\` that begins a word stays, because it is a shared folder.
- **A table without a header** still has an empty Markdown header row, as before; the page should not draw it (17).
- `ide_jira::api::add_comment` is gone; `comment::post` does it.
- A test helper in `H/mirror.rs` uses the sample name `orders`.

## New host sentences (for 22)
- `Old overviews: {#a and #b}. The work went on since they were written.` (to the Lead)
- `Shorter, please.` · `Plainer words, please.` · `More detail, please.` (the person's, may be followed by their own words)
- `Reworded. The facts are the same, and the old wording is one click away.` · `The overview is written for where the work is now.`
- `The question is empty` · `There is no Lead to ask.` · `Nobody wrote an overview of #{n} yet.` · `The work on #{n} went on. Its earlier words no longer fit.` · `There is no earlier wording.`
- To the Lead only: `An overview has 1 to 5 lines.` · `Line {n} has a line break. Make it two lines, each with its mark.` · `Only the Lead writes the overview of a task.` · `The person can read it in the task.`
- `The Lead answers under the overview.` · `Delivered. The answer comes in this conversation.` · `Noted. There is no Lead to answer it.`
- `This comment can't be answered there.` · `A reply waits here. Post it or discard it first.`
- `Put {thing} back on {key}` · `#{n} has no Jira ticket.` · `This was not taken off {key}, or it is back already.`
- `state.outward`: `A pull request was opened for {key or #n}` · `Work was pushed to pull request {n}` · `A comment was posted in {key}` · `A comment was posted on pull request {n}` · `A review was sent to pull request {n}` · `{key} was moved to {status} in Jira`

## Not checked
Compiling, every test (new and old), clippy and formatting (some lines need `cargo fmt`). Nothing was tried against a real Jira or Azure DevOps: the changelog's `Link` and `Attachment` entries, the build page's address and deleting a reply need one look there.

## Added after the first report (files the orchestrator assigned)
- `engine/on_word.rs`: `order` refuses a message for which `talk::only_asks` is true (Health and overviews); `ticket_moved` records the Lead as the mover. Nothing else there changed. Tests: `engine/orders.rs` ("Those are done" from Health and from an overview closes nothing, from the Lead's window it does) and `engine/mirror.rs` (a move on the person's word is the Lead's).
- `activity.ts`: sentences for `priority`, `created`, `attachment` and `link`, with tests. The `switch` ends in `satisfies never`, so a later kind fails the type check. It passes the type check only after `src/bindings.ts` is regenerated. Seven new text keys are in the two fragments.
- Not run either.

## Added for package 23: replying over the Lead's draft
- `crates/ide-factory/src/model.rs` (01's file, one field, as 23 proposed): `TaskComment.kept: Option<TaskCommentDraft>`, with `#[serde(default, skip_serializing_if = "Option::is_none")]` and `#[specta(skip)]`, like `TicketWork.dropped_ms`. **No type in the bindings changes**, and TypeScript literals need nothing. Older records load; a record without a set-aside draft is stored as before.
- `engine/comments.rs`: `post_now` moves the team's draft to `kept`. `posted` drops it on success and puts it back unchanged on failure. The reason is in the refused request, which the box shows with the words still in it (23's test); it is not written on the Lead's draft, where it would read as if the Lead's words had failed.
- After a crash or a post that never ended, the person's words stay as a draft that says to look first, and the Lead's draft stays in `kept`: nobody knows whether the post is there. Discard brings the Lead's draft back; a post that works drops it.
- Different from 23's proposal: when the person posts those words again from the draft (`commentPost`) and it fails, they stay, because they are in no box then. The proposal would have lost them. And an answer that comes after the words were discarded changes nothing: it would have taken the Lead's draft for what was posted.
- Tests in `engine/comments/tests.rs`: success drops the draft, failure restores the stored comment byte for byte, and a crash in between (the task stored and loaded again) keeps both. Not run.
- `posted` now ignores a comment that is not being posted. One test in `engine/reviewing.rs` reported a post nobody had begun; it begins it first now, as the host does.
- For 18-23, no change needed: during the post the comment shows the person's words as the draft that is on its way.

## Added: taking a hand-over back
- **Wire:** `{ type: "takeFromTeam", task: <number> }` (Rust `FactoryAction::TakeFromTeam { task: u32 }`). Package 18 sends it with `act` as the Undo of "{key} is handed to the team." It names no revision and answers nothing in `made`. **Bindings change:** one new action.
- **Refusal sentences (22):** `The team has begun #{n}. Use Set Aside to stop it.` · `Nothing shows how #{n} was before the team had it.` (already taken back, or handed over by an older version). **History line:** `Taken back from the team`. Members get the usual "Only the person decides this. ..." refusal.
- **Files:** new `engine/handed.rs` (both ways, with tests); `model.rs` (the action); `engine.rs` (`mod handed;`, the arm, `HandToTeam` goes through `handed::hand_over`, one field `Book.handed`); `policy.rs` (one row: the permissions of actions are there, not in `engine/access.rs`, which I did not touch); `engine/review.rs` (a ticket lookup that ends after the take-back changes nothing on the person's card).
- **Assigned later and done:** `| A::TakeFromTeam { .. }` in `fn twice` of `crates/ide-factory/src/engine/scenarios.rs`. It is the only match in the test code of `ide-factory` and `ide-host` that lists every action: no other test match names `HandToTeam`.
- **How:** the hand-over keeps the whole card as it was, in the factory's own notes. Taking it back puts that in place. Comments, links, moves of the ticket and news that came meanwhile stay. What the Lead changed on the task meanwhile is gone, and its Undo no longer does anything.
- **Refused when** a member has it (even if the session has not started yet), it left Planned, a workspace or branch exists, a question about it was asked, its pull request changed, the Lead moved its ticket, or a comment of the person's was posted since the hand-over. Posting a comment counts because the brief says "nothing posted outside".
- **For 18:** work of the person's own that already has checks goes to a free Builder in the same moment it is handed over, so its Undo is refused at once. A Jira ticket has no checks yet, so its Undo works until the Lead has written them and somebody starts. Offer Undo and show the refusal, or leave it out for own work with checks.
- Handing over itself moves and assigns nothing in Jira, so there is nothing to take back there. If the ticket moved in Jira meanwhile, the card shows the old status until the next read.
- Not run.

## Added: no secret in what is asked, shown or told
- **The question about the pull request** (10's change D): `describe` in `crates/ide-host/src/factory/review.rs` masks the diff with `secrets::mask_diff`, before it is cut at 200 KB, so no half of a value stays. Also the list of files above it (`secrets::mask`); 10 did not name that one.
- **Two more places in my files:**
  - `crates/ide-host/src/factory/worked.rs`, `commits`: the message of a commit is masked when it is read from Git. It is shown as linked work, and stands in the goal of a ticket that is handed over, which goes into prompts and the text of the pull request.
  - `crates/ide-factory/src/engine/talk.rs`, `known_about`: what the person quotes (`about.quote`, for `askLead` and `askInTask`) is masked before it is stored. It can be a piece of a file or a diff, and the agent reads it.
- **Looked at, nothing to mask:** `overview.rs`, `standup.rs`, `comments.rs`, `ticket.rs`, `reviewing.rs` and the text of the pull request put no diff and no file content anywhere. They hold words that people and agents write.
- **Not covered:** words the person or an agent types themselves (a message, an overview line, a comment). Questions already in a record keep the diff they have; the page or the command line has to mask those (`cli.rs` does).
- **Tests:** the value is absent from the question, also when the cut falls inside it; from a commit's message; and from the whole stored state after quoting it in both ways. Not run.
- Changes A, B and C of 10 are for 08, 11 and 05. Until they are in, a commit with a secret can still be pushed or merged.

## Added: one name, "Set Aside"
- `crates/ide-factory/src/engine/decide.rs`: the three answers called "Set It Aside" (a pull request that was abandoned, work the team can't settle, the Lead's own question about stuck work) are "Set Aside" now. Their id stays `stop`. New test there for all three. No old test named the label.
- **Nothing matches the old label.** Engine, host and page go by the id (`stop`; `DECLINES` in `shared/decide.ts`). The label stood only in `decide.rs` and the two catalogs: not in `src/features/factory`, e2e, sample data, evals or docs.
- **Integrator, catalogs:** `"Set It Aside"` is unused; remove it from `src/platform/locales/text/en.json` (line 8893) and `zh.json` (line 13829). `"Set Aside"` is in both already ("搁置").
- **22, `src/features/factory/shared/decide.ts`, first line of `answerWord`:** questions that were asked before the update are stored with the old label, and one about an abandoned pull request can come back with it. Without this they keep the old name, in English also in Chinese once the key is gone:
  ```ts
  // Questions from before the answer had the name of the action.
  if (label === "Set It Aside") return tx("Set Aside");
  ```
  and in `decide.test.ts`: `expect(answerWord("Set It Aside")).toBe("搁置");` beside the other Chinese ones (before line 42).
- Sentences such as "Set it aside instead." and "You set it aside." are prose, not the name of a button, and stay.
- Not run.

## Added: a `pr-*` copy with something of the person's stays
- **File:** `crates/ide-host/src/factory/reviewing.rs`, the only one of mine that removes or moves such a copy.
- **As before:** a copy with uncommitted changes stays where it is, after the review (`It is kept because it has changes of yours.`) and at a new push (`It has changes of yours, so it was not moved to the newest push.`). One that is open stays too. Nothing goes to the recovery folder.
- **New, a commit made by hand:** a copy whose commit is on no branch and not on record stays in both cases. The review itself goes on.
- **New, a ref of its own:** the factory notes the commit it brought the copy to in `refs/worktree/openidea/given`. So an untouched copy is recognised after a forced push, when no branch has its commit any more, and can be moved and removed. Git keeps the ref with the worktree and removes it with it; it is never pushed. A copy made before this has no such ref: if its pull request was force-pushed since, it can stay with the note about a commit.
- **No call of `saved::keep`:** no path is left that removes a copy with something in it that Git shows. To look, `saved::needed` is used, which changes nothing. It also finds changes in files Git was told not to look at; when it can't tell, the copy stays.
- **Not covered:** files that Git ignores, as in 08, and a file written in the moment between the look and the removal.
- **Sentences (22), two new:** `It is kept because it has a commit of yours.` · `It has a commit of yours, so it was not moved to the newest push.` The three old ones are unchanged.
- **Tests in `reviewing.rs`:** the old checkout test is back, now also with the open copy and the removal; new ones for a copy with changes, a commit made by hand, and an untouched copy after a forced push. Not run: `cargo test -p ide-host factory::reviewing`.
- No wire type changed.

## Gap round
Nothing was run: not compiled, not tested.

- **A1, engine half: closed.** `crates/ide-factory/src/engine/worked.rs`: open cards of the person's own work follow their branch and pull request at each reading (`own_now`, `follow_own`, called by `found`; `changes` answers true for the same differences).
  - Branch (`own.branch`, here or on a remote): `commit`, `commits`, `uncommitted`, `last_ms`. What was not read, and a branch that is not found, change nothing.
  - Pull request with the number `own.pull_request`: merged closes the card through `on_word::close` (now `pub(super)`), once. A card the person opens again stays open. Merged or abandoned also clears "comments to answer".
  - A closed card says "Merged outside the factory." or "Marked done by you." in place of "Your pull request, …" (`engine/view.rs`, one condition; `on_word.rs`, `line`: without a word about its checks, which are drafts). A card of own work that is done can't be handed over (`handed.rs`); before, it would have been planned and closed at once.
  - Tests in `engine/worked.rs`: `a_hand_over_starts_from_the_newest_commit_of_the_person`, `what_was_not_read_leaves_the_card_of_own_work_as_it_was`, `answered_comments_leave_the_card_of_the_persons_pull_request`, `a_merged_pull_request_closes_the_card_of_the_persons_work_once`, `a_pull_request_of_other_work_closes_nothing`.
- **G2: closed.** `engine/review.rs`, `text` ends with "Built and tested by the {title} software factory." or "… software factory (candidate B).". Test `the_text_of_a_pull_request_names_no_number_of_the_factory` in `engine/tests.rs`. Pull requests that are open already keep their text.
- **46's edit in `reviewing.rs`: fits, nothing changed.** It says "a commit of yours" only when the factory noted what it put there, moves a copy of the previous version only when the record leads to its commit, and keeps my rules for changes, open copies and forced pushes. One harmless edge: a new copy whose Git data is broken also has no readable note, so it is called one of the previous version. It is kept either way.

### For 08 (the host half of A1)
**`ide-host` does not compile until this is in:** `crates/ide-host/src/factory/worked.rs` builds both types field by field.
1. `SeenBranch` has `commit: Option<String>`, `ahead: u32`, `uncommitted: u32`. `commit: None` means it could not be read; `ahead` is ignored then. `uncommitted` is always taken over.
2. `uncommitted` also has to count the project's own checkout. `worktrees()` leaves that one out, so work of the person there would go from "3 files not committed" to none.
3. The row names no field for step 5. It is `SeenPullRequest.threads: Option<u32>`: what `unanswered` in `discovery/trackers.rs` counts, for the open pull requests on cards with `own`; `None` for all others and when it can't be read.
4. `mirror_jira` in `runner.rs` returns early in a project without Jira, so nothing is read there. The reading for `worked::found` has to run without Jira, too, or own work never changes in such a project.
5. Step 6 (reading before `HandToTeam`) goes through the same `changes` and `found`.

### For the integrator
Run `cargo test -p ide-factory`, then `cargo test -p ide-host factory::reviewing`. No wire type and no stored field changed; no text of the page changed, so there is no `text2/engine.*`.

### For the translation table
- `#{id} is done already.` (the refusal of a hand-over; the same sentence existed for Mark Done, and `hostSentences.ts` has it in neither case)

### For the docs
- `docs/en/guide/software-factory/start.mdx` and `board.mdx` (and `zh`): a card of your own work follows its branch and pull request, and closes when the pull request is merged. This holds once 08's half is in.
