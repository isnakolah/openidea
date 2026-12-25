# fix1-translation

## Result
- `src/features/factory/shared/hostSentences.ts`: 219 new rules (182 sentences, 37 parts of sentences). `hostWords.ts`: new places (days, months, durations, how often, effort, a proposal and its effect), and a step for the last line that says what is left of commits that failed.
- Texts: `text2/translation.en.json`, `translation.zh.json` (219 keys each). `translation.remove.json` is empty: see "Removed".
- `manage/health/LookBackRows.tsx` and `manage/Retro.tsx` (not my area, a few lines each): the title of a proposal goes through the table and `withNames`. The reason did already, but the table had no rule for it.
- Tests: `shared/hostWords.test.ts` (13 new cases, 8 new texts that must stay as they are), `manage/hostText.test.tsx` (1 new).

## Tests run
- With my fragments put over the catalogs by a temporary test file (removed again): `hostWords.test.ts` and `manage/hostText.test.tsx` pass in full.
- As the repository is now, these fail **until `text2/` is merged**: in `hostWords.test.ts` "has English and Chinese for each" and the 13 new cases; in `manage/hostText.test.tsx` "says what a look back proposes in the person's language".
- Pass now: "holds what the backend says, word for word" (every long part of every rule is in the Rust source), `hostErrors.test.ts`, `names.test.ts`, `manage/manage.test.tsx`.
- `manage/Health.test.tsx`: 4 cases "says what waits and how many rules hold" fail. They want `factory.health.waiting` and `factory.health.inEffect` from `factory-view.*.json`, not mine.
- Not run: type check, lint, formatter.

## How it was collected
All string literals of the Rust sources were read by a script (tests left out), compared with `18f25e47b` and `e01d7066d`, and matched against the table. The new ones no rule fits are under "Left out". The script finds candidates; whether a person sees one was decided by reading the code.

## From the reports: already there, no change
- 02: everything before its gap round, also "Merged outside the factory." and "Marked done by you.". 06: "{title} is not in the plan" (`WORDS`/`SENTENCES`). 13: "{title} is not a worktree of this project", "Waiting for the running build of this project". 46: its closers, and "... a copy of its record has to be kept first ...". fix1-backend-small: "The output folder {folder} leads out of the worktree. Nothing was built.". 10: "{file} got a secret while it was committed. Nothing was committed.".
- fix1-browser, fix1-vcs, fix1-run, fix1-setup, fix1-board, fix1-factory-view, fix1-text: they name none.
- fix1-samples names `Show All {count}`: a text of the page, not a host sentence. Not done here.

## Removed
Nothing to remove. "Members stop at the end of their step. What they have done is saved." and the sentences `retro.rs` no longer says were never in the table or the catalogs.

## Left out
- Read by agents only: "The commits don't have the test of: ..." and "{file}: Git ignores it, or knows it by another name" (05, `tools.rs:1377-1386`); "Proposed by a look back, not to be carried out ..." (`tools.rs:2063`); all other answers of the board's tools, `permit.rs`, prompts, and the answers of `mcp/run`.
- Goes to the pull request, not to a page: "Built and tested by the {title} software factory." (`engine/review.rs:284`).
- Log lines ("factory: ...", "taking back a commit: ...", "staging again: ..."), "Git counted ... commits" (only logged), and "no free folder", "no free name", "a folder without a name" (can't happen in practice).
- Run and build errors of the IDE itself in `ops/run*`, `ops/build*` that are older than this round: not the factory's.
- "{id} is not open any more.", "{name} can't be used: ...", "Say why", "Name the tasks": an agent's own words would match.
- The older texts of `health.rs` for its suggestions: the page writes those itself (`healthWords.ts`).

## Good to know
- The sentence about a pause ("Members at work have up to {n} seconds ...") is the `next` of the action. No page shows it today; the rule is there because 08 asked for it. The three others are messages in the task.
- The last line after failed commits is said by itself, so what a hook printed above it stays untouched.
- "Approved: ...", "Declined: ..." and "No longer in effect: ..." are said in Chinese only when the rest is a proposal of a look back. The same words by a person stay.
- Two older sentences named a ticket twice: closed, see "Closer" at the end.

## For the integrator
1. Merge `text2/translation.*`. Three keys are also in `sort.*.json`, with the same values.
2. The formatter over `hostSentences.ts`, `hostWords.ts`, `hostWords.test.ts`, `manage/Retro.tsx`, `manage/health/LookBackRows.tsx`, `manage/hostText.test.tsx`.
3. Then the tests above.

## For testers
In Chinese: Health with a look back that proposes something; approve one and read the conversation of the Lead; pause while a member works and wait 20 seconds; Sort and Commit with a hook that refuses the second commit.

## For the docs
Nothing.

## Every rule added
Paths are below `crates/`. The first five groups and "What a task goes on from" have what this round brought, with older neighbours that had no rule. The last three are older sentences a person can meet that had none.

**Refusals of a hand-over, a discard and a commit**

| Sentence | Source | Key, when not the text |
|---|---|---|
| #{id} is done already. | ide-factory/src/engine/handed.rs:27, ide-factory/src/engine/on_word.rs:155 |  |
| {file} holds a secret, so no copy of it is kept. The factory discards nothing without a copy. | ide-factory/src/engine/commits.rs:868 |  |
| {file} is too large to keep a copy of. The factory discards nothing without a copy. | ide-factory/src/engine/commits.rs:873 |  |
| {file} is too large to be moved to another task. | ide-factory/src/engine/commits.rs:932, ide-host/src/factory/committer.rs:300 |  |
| The factory can't tell now whether you changed {file} yourself, so it is not discarded. It can again once an agent has finished a turn in this task's folder. | ide-host/src/factory/committer/moves.rs:387 |  |
| The message of a commit got a secret while it was committed. Nothing was committed. | ide-host/src/factory/committer/own.rs:374 |  |
| The message of a commit got a secret while it was committed. | ide-host/src/factory/committer/own.rs:374 |  |
| {file} got a secret while it was committed. | ide-host/src/factory/committer/own.rs:385 | factory.host.gotSecretOnly |

**Why a setup does not start**

| Sentence | Source | Key, when not the text |
|---|---|---|
| The reading was stopped. Go on with it, or read again, before starting. | ide-factory/src/setup.rs:855 |  |
| The factory lives where the project is. Open the project on {title} to set it up there. | ide-host/src/factory/discovery.rs:379 |  |
| The project is not in Git yet. Create a repository first. | ide-host/src/factory/discovery.rs:866 |  |
| Nothing is committed yet. Make the first commit first. | ide-host/src/factory/discovery.rs:868 |  |
| The folder could not be read: {output} | ide-host/src/factory/discovery/repository.rs:147 | factory.host.folderUnread |
| {file} could not be read: {output} | ide-host/src/factory/discovery/repository.rs:245 | factory.host.fileUnread |
| {title} has a name Git can't take from here | ide-host/src/factory/discovery/repository.rs:155 |  |

**What a pause does to the members at work**

| Sentence | Source | Key, when not the text |
|---|---|---|
| Members at work have up to {n} seconds to end their turn, then they are stopped. The files they changed stay in their workspaces, and work goes on from the last step on record. | ide-factory/src/engine.rs:441 |  |
| {who} did not end its turn in time after the pause and was stopped. The files it changed are still in its workspace. What it was in the middle of is cut off. The last step on record is “{title}”. | ide-host/src/factory/runner.rs:3070, ide-host/src/factory/runner.rs:3075 |  |
| {who} did not end its turn in time after the pause and was stopped. The files it changed are still in its workspace. What it was in the middle of is cut off, and no step is on record yet. | ide-host/src/factory/runner.rs:3070, ide-host/src/factory/runner.rs:3075 |  |
| {who} was told to stop after the pause, but its turn has not ended yet. The files it changed are still in its workspace. | ide-host/src/factory/runner.rs:3079 |  |

**What a look back proposes, and what became of it**

| Sentence | Source | Key, when not the text |
|---|---|---|
| Only the person answers what a look back proposes. It waits in Health. | ide-factory/src/retro.rs:24 |  |
| A look back at {span} proposes:⏎{proposed}⏎⏎Each waits in Health for the person to approve or decline. Carry out none of it before they approve it. | ide-factory/src/engine/goal.rs:595, 603 | factory.host.lookBack |
| Approved: {proposal}. {effect} | ide-factory/src/engine/goal.rs:617 | factory.host.proposalApproved |
| No longer in effect: {proposal} | ide-factory/src/engine/goal.rs:618 | factory.host.proposalEnded |
| Declined: {proposal} | ide-factory/src/engine/goal.rs:619 | factory.host.proposalDeclined |
| It sent #{id} back. It would be looked for before trying it out. Fixing it took {time}. | ide-factory/src/retro.rs:865 |  |
| #{id} was accepted without it, and {task} had to repair it. | ide-factory/src/retro.rs:879 |  |
| {tasks} waited {time} to be tried out. | ide-factory/src/retro.rs:899 |  |
| It is more than you allowed. | ide-factory/src/retro.rs:893 |  |
| {n} of {m} finished tasks were sent back. More effort costs more for each task. | ide-factory/src/retro.rs:918 |  |
| The limit was reached {often} and new work waited. | ide-factory/src/retro.rs:957 |  |
| {tasks} asked for it and got it. | ide-factory/src/retro.rs:981 |  |
| #{id} {title} was accepted. {task} {other} was found {time} later | ide-factory/src/retro.rs:700 |  |
| #{id} {title}: candidate {name} failed on {note} | ide-factory/src/retro.rs:646 | factory.host.candidateFailed |
| #{id} {title}: {note}. {time} until it was right. | ide-factory/src/retro.rs:670 | factory.host.rightAfter |
| What this proposal is about is no longer in the record | ide-factory/src/retro.rs:219 |  |
| There is no such proposal | ide-factory/src/retro.rs:84 |  |
| The team has no such role | ide-factory/src/retro.rs:325 |  |
| Nothing was worked on in this time, so there is nothing to look back on | ide-factory/src/retro.rs:405 |  |

**Why the record of a factory can't be opened**

| Sentence | Source | Key, when not the text |
|---|---|---|
| The factory can't go on, because its record can't be brought up to date ({why}). Nothing was changed, and the project's files open as usual. | ide-factory/src/factory.rs:303 |  |
| This change can't be stored: {output} | ide-factory/src/store.rs:262 | factory.host.changeUnstored |
| Task #{id} can't be stored: {output} | ide-factory/src/store.rs:280 | factory.host.taskUnstored |
| its path is not valid text | ide-factory/src/store.rs:444 | factory.host.pathNoText |
| The factory's record {folder} can't be read ({why}). It was left as it is; restore it from a backup. | ide-factory/src/store.rs:157 |  |
| This factory was last run by a newer OpenIDEA (record format {n}, this one reads {m}). Update OpenIDEA to open it. Nothing was changed. | ide-factory/src/store.rs:353 |  |
| The list of what the factory made can't be read: {output} | ide-host/src/factory/made.rs:119 |  |
| The list of what is removed can't be read: {output} | ide-host/src/factory/undo_start.rs:120 |  |

**What a task goes on from**

| Sentence | Source | Key, when not the text |
|---|---|---|
| Jira ticket {key}: {title}. Read it with jira_read_issue; it is the source of what to build. | ide-factory/src/engine/mirror.rs:270, ide-factory/src/engine/start.rs:143 |  |
| The branch {branch} has work on it already. | ide-factory/src/engine/start.rs:157 |  |
| PR {id} has work on it already. | ide-factory/src/engine/start.rs:157, ide-factory/src/engine/start.rs:158 | factory.host.pullBegun |
| It was begun in the conversation “{title}”. | ide-factory/src/engine/start.rs:159 |  |
| Your copy starts with it: look at that first. | ide-factory/src/engine/start.rs:161 |  |
| {note}. The branch {branch} has work on it already. | ide-factory/src/engine/start.rs:157 | factory.host.titledBranch |
| {note}. PR {id} has work on it already. | ide-factory/src/engine/start.rs:157, ide-factory/src/engine/start.rs:158 | factory.host.titledPull |
| {note}. It was begun in the conversation “{other}”. | ide-factory/src/engine/start.rs:159 | factory.host.titledConversation |
| {branch} is checked out in {folder}. Finish or remove that worktree first. | ide-host/src/factory/workspace.rs:90 |  |
| git {name}: the answer can't be read | ide-host/src/factory/git.rs:150, ide-host/src/factory/saved.rs:243 | factory.host.gitUnread |
| git {name}: the answer is not complete | ide-host/src/factory/git.rs:98 | factory.host.gitCut |

**Other refusals of what the person does**

| Sentence | Source | Key, when not the text |
|---|---|---|
| There is no such request | ide-factory/src/engine/access.rs:17 |  |
| This request has changed since you read it (revision {n}, you have {m}). | ide-factory/src/engine/access.rs:213 |  |
| This request already has its answer. | ide-factory/src/engine/access.rs:218 |  |
| Begin the note with the smaller target | ide-factory/src/engine/access.rs:242, ide-factory/src/engine/access.rs:247 |  |
| {title} is not a part of {target}. Begin the note with the smaller target. | ide-factory/src/engine/access.rs:247 |  |
| Say why, and what to do instead | ide-factory/src/engine/access.rs:256 |  |
| It is already yours to answer. | ide-factory/src/engine/access.rs:261 |  |
| This access is not open. | ide-factory/src/engine/access.rs:382 |  |
| This access is over. Ask again. | ide-factory/src/engine/access.rs:458 |  |
| There is nothing to post under this comment. | ide-factory/src/engine/comments.rs:193, ide-factory/src/engine/comments.rs:633 |  |
| The comment is empty | ide-factory/src/design.rs:88, ide-factory/src/engine/comments.rs:402, ide-factory/src/engine/reviewing.rs:414 |  |
| #{id} is not linked to a Jira ticket. | ide-factory/src/engine/comments.rs:519 |  |
| This ticket is yours. Hand it to the team first. | ide-factory/src/engine/comments.rs:600 |  |
| This comment is the team's or yours already. | ide-factory/src/engine/comments.rs:604 |  |
| The team has no Lead now. | ide-factory/src/engine/comments.rs:618 |  |
| A comment in Jira has no status. | ide-factory/src/engine/comments.rs:666 |  |
| {file} is not a file of the project. | ide-factory/src/engine/comments.rs:762 |  |
| Only its author can change a comment. | ide-factory/src/engine/comments.rs:693 |  |
| There is no such question | ide-factory/src/engine/decide.rs:632 |  |
| This question already has its answer. | ide-factory/src/engine/decide.rs:646 |  |
| This question no longer needs an answer. | ide-factory/src/engine/decide.rs:647 |  |
| “{title}” is not one of the answers: {note} | ide-factory/src/engine/decide.rs:653 |  |
| Say what you want instead | ide-factory/src/engine/decide.rs:661 |  |
| There is no such record | ide-factory/src/engine/decide.rs:938 |  |
| This can't be undone by itself. Tell the Lead what you want instead. | ide-factory/src/engine/decide.rs:944 |  |
| There is no Lead to take it back | ide-factory/src/engine/decide.rs:998 |  |
| There is no such defect | ide-factory/src/engine/goal.rs:344 |  |
| Nothing like this was put off | ide-factory/src/engine/heal.rs:27 |  |
| The record has moved on, and this is not suggested any more. Look at what is suggested now. | ide-factory/src/engine/heal.rs:40 |  |
| The team has as many of them already | ide-factory/src/engine/heal.rs:204 |  |
| There is nothing like this to put back | ide-factory/src/engine/heal.rs:220 |  |
| This skill is not in the project any more | ide-factory/src/engine/heal.rs:235 |  |
| Say what to remember and why | ide-factory/src/engine/learn.rs:178 |  |
| There is no such lesson | ide-factory/src/engine/learn.rs:192 |  |
| The team works on {key} already. | ide-factory/src/engine/mirror.rs:253 |  |
| #{id} is the person's review of a pull request and ends there. | ide-factory/src/engine/on_word.rs:143 |  |
| {key} is a Jira ticket: it is done here when it is done in Jira, so move it there. | ide-factory/src/engine/on_word.rs:147 |  |
| #{id} is the factory's own look at the product, not work to close. | ide-factory/src/engine/on_word.rs:152 |  |
| #{id} is on its way to its pull request. Try again in a minute. | ide-factory/src/engine/on_word.rs:162 |  |
| #{id} is not closed on the person's word. | ide-factory/src/engine/on_word.rs:304 |  |
| #{id} started on the ticket's branch already. Set it aside instead. | ide-factory/src/engine/review.rs:182 |  |
| #{id} started already. Its branch has its name. | ide-factory/src/engine/review.rs:214 |  |
| There is a ticket for it already: {key}. | ide-factory/src/engine/access.rs:102, ide-factory/src/engine/review.rs:138, ide-factory/src/engine/review.rs:242 |  |
| #{id} is not a review of a pull request | ide-factory/src/engine/reviewing.rs:135 |  |
| {file} is not a file of the repository | ide-factory/src/engine/reviewing.rs:418 |  |
| #{id} is not in this standup | ide-factory/src/engine/standup.rs:33, ide-factory/src/engine/standup.rs:143 |  |
| There is no Lead to write it. What the board knows is up to date. | ide-factory/src/engine/standup.rs:56 |  |
| This note is no longer in the standup | ide-factory/src/engine/standup.rs:99 |  |
| The standup of this day is not kept any more | ide-factory/src/standup.rs:528 |  |
| {who} is in the team twice | ide-factory/src/engine/team.rs:247 |  |
| The team needs a {who} | ide-factory/src/engine/team.rs:252, ide-factory/src/setup.rs:649, ide-factory/src/setup.rs:655 |  |
| There is one Lead: two would decide against each other | ide-factory/src/engine/team.rs:256 |  |
| A specialist needs a name | ide-factory/src/engine/team.rs:276 |  |
| Say what the specialist is responsible for | ide-factory/src/engine/team.rs:279 |  |
| Somebody is already called {title} | ide-factory/src/engine/team.rs:285 |  |
| Nobody on the team is called {title} | ide-factory/src/engine/team.rs:342, ide-factory/src/engine/team.rs:556 |  |
| A specialist is one of a kind. Add another one instead. | ide-factory/src/engine/team.rs:347 |  |
| {who} works on nothing now | ide-factory/src/engine/team.rs:562 |  |
| #{id} is set aside. | ide-factory/src/engine/commits.rs:629, ide-factory/src/engine/decide.rs:603, ide-factory/src/engine/scenarios.rs:739 |  |
| #{id} is done. Start a new round or add a task. | ide-factory/src/engine/work.rs:622 |  |
| {who} already has #{id}. | ide-factory/src/engine/work.rs:1417 |  |
| Only the record of a factory that was turned off is set aside | ide-factory/src/factory.rs:466 |  |
| The factory is still open | ide-factory/src/factory.rs:398, ide-factory/src/factory.rs:469 |  |
| Another OpenIDEA runs this factory and records its proof. | ide-factory/src/factory.rs:849 |  |
| {path} was written by a newer OpenIDEA (format {n}). Update OpenIDEA to use it. | ide-factory/src/files.rs:959 |  |
| A limit can't be more than this machine has: {output} | ide-factory/src/limits.rs:218 |  |
| CPU needs at least one core | ide-factory/src/limits.rs:279 |  |
| A factory needs at least one Builder and one Tester | ide-factory/src/limits.rs:282 |  |
| That is not one of the answers | ide-factory/src/setup.rs:635, ide-factory/src/setup.rs:793, ide-factory/src/setup.rs:806 |  |
| Another tool runs this project. The board can show its work, but no factory is started here. | ide-factory/src/setup.rs:847 |  |
| {known} is still being read | ide-factory/src/setup.rs:851, ide-factory/src/setup.rs:859 | factory.host.stillRead |
| Needs your answer first: {note} | ide-factory/src/setup.rs:862 |  |
| Pick at least two cards to merge | ide-factory/src/setup/cards.rs:879 |  |
| Pick one card to split | ide-factory/src/setup/cards.rs:880 |  |
| Name each new piece on its own line | ide-factory/src/setup/cards.rs:881 |  |
| Several skills are named {name}. Pick the one to use first. | ide-factory/src/skills.rs:230 |  |
| {name} has no update waiting | ide-factory/src/skills.rs:257 |  |
| {name} already uses that version | ide-factory/src/skills.rs:266 |  |
| The kept copy of this skill version is missing or was changed | ide-host/src/factory/skills.rs:173 |  |
| {name} carries the board's own tools, so it stays on. | ide-factory/src/usage.rs:236 |  |
| Nothing is recorded of the work on #{id} yet. | ide-factory/src/usage.rs:281 |  |
| This computer's sandbox stopped working | ide-host/src/factory/checks.rs:100 |  |
| It is posted, but the thread is still open: {output} | ide-host/src/factory/comments.rs:284 |  |
| The team's own notes are not posted anywhere. | ide-host/src/factory/comments.rs:355 |  |
| {known} is only read while the factory is set up | ide-host/src/factory/discovery.rs:616 | factory.host.onlySetup |
| Quipu's board could not be read from GitHub: {why} | ide-host/src/factory/discovery/quipu.rs:86 |  |
| The project has no commit yet | ide-host/src/factory/committer/own.rs:110, ide-host/src/factory/discovery/trying.rs:101, ide-host/src/factory/git.rs:183 |  |
| The project has no repository | ide-host/src/factory/git.rs:424 |  |
| {key} is in {status} now, so it was not moved back to {title}. | ide-host/src/factory/on_word.rs:153 |  |
| {key} is moved in Jira, but not on the record: {why} | ide-host/src/factory/on_word.rs:132 |  |
| {key} was not moved to {title} in Jira: {why} | ide-host/src/factory/review.rs:358 |  |

**The design book**

| Sentence | Source | Key, when not the text |
|---|---|---|
| {who} is drawing {title}. Leave a comment on it instead. | ide-factory/src/design.rs:147 |  |
| The drawing is over 2 MB. Make its pictures smaller. | ide-factory/src/design.rs:184 |  |
| That frame is on another page | ide-factory/src/design.rs:314 |  |
| A comment needs a place | ide-factory/src/design.rs:322 |  |
| A choice needs at least two designs | ide-factory/src/design.rs:397 |  |
| Two designs are called {title} | ide-factory/src/design.rs:401 |  |
| Recommend one design at most | ide-factory/src/design.rs:409 |  |
| There is nothing to choose on this page | ide-factory/src/design.rs:431 |  |
| No files were given | ide-factory/src/design.rs:677 |  |
| The design book was written by a newer OpenIDEA | ide-host/src/factory/design.rs:165 |  |
| That is not a version of a design | ide-host/src/factory/design.rs:183 |  |

**When a member or a step gives way**

| Sentence | Source | Key, when not the text |
|---|---|---|
| Version {n} could not be restored: {why} | ide-factory/src/engine.rs:799 |  |
| It is not clear whether {step} happened: {why}. #{id} went on meanwhile. | ide-factory/src/engine.rs:833 |  |
| {why}. Work that needs no decision goes on; nothing new starts. | ide-factory/src/engine.rs:892 |  |
| {who} is not answering: {why}. Its requests wait for you. | ide-factory/src/engine.rs:922 |  |
| Its turn broke off. | ide-factory/src/engine/team.rs:522 |  |
| {who} has no task and gave no sign of life for {n} minutes. It was stopped and is free again. | ide-factory/src/engine/team.rs:531 |  |
| Its turn ended three times with the task still open, and it gave no reason. | ide-host/src/factory/runner.rs:2536 |  |
| {who} ended its turn three times without an answer | ide-host/src/factory/runner.rs:2554 |  |
| Its agent stopped ({why}) and is tried again in {n} seconds | ide-host/src/factory/runner.rs:2605, 2908 |  |
| Its agent stopped ({why}) and is tried again in {n} minutes | ide-host/src/factory/runner.rs:2605, 2908 |  |
| Its agent failed {n} times in a row: {why} | ide-host/src/factory/runner.rs:2614 |  |
| it gave no reason | ide-host/src/factory/runner.rs:1726, ide-host/src/factory/runner.rs:2536, ide-host/src/factory/runner.rs:2575 | factory.host.noReason |
| The usual model was not available: {why} | ide-host/src/factory/runner.rs:1672 |  |
| This session has ended | ide-host/src/factory/runner.rs:418 |  |
| The session is gone | ide-host/src/factory/runner.rs:1723 |  |
| The agent stopped: {why} | ide-host/src/factory/runner.rs:1727 |  |
| The session was archived | ide-host/src/factory/runner.rs:1731 |  |
| The agent did not begin within three minutes | ide-host/src/factory/runner.rs:1748 |  |
| this step broke off inside OpenIDEA | ide-host/src/factory/runner.rs:1064 | factory.host.brokeOff |
| The goal is met: {said} | ide-factory/src/engine/goal.rs:557, ide-factory/src/engine/goal.rs:558, ide-host/src/factory/cli.rs:556 |  |
| It sent #{id} {title} back. | ide-factory/src/engine/learn.rs:113, ide-factory/src/retro.rs:865 |  |

**Parts of sentences** (`WORDS`): what is left of failed commits ("{n} commits stay on the branch.", "What was staged before could not be staged again.", both; `committer/own.rs:437-440`), the six titles of a proposal and the seven effects (`retro.rs`), effort, how often, days, durations (`retro.rs:802-1029`).

# Closer: a ticket is named once

Wording follows package 02 (`called` in `engine/outside.rs` and `engine/commits.rs`): a task with a ticket goes by its key, one without keeps its number.

| Where (`crates/ide-factory/src/engine/`) | Before | Now |
|---|---|---|
| `on_word.rs`, `close` | #{id} is the Jira ticket {key}: it is done here when it is done in Jira, so move it there. | {key} is a Jira ticket: it is done here when it is done in Jira, so move it there. |
| `mirror.rs`, `hand_to_team` | The team works on {key} already, as #{id}. | The team works on {key} already. |
| `mirror.rs`, `hand_to_team` (what comes next) | Write the checks of #{id} from {key}: it can't start without them. | Write the checks of #{id} from its ticket: it can't start without them. |
| `review.rs`, `goes_without` | #{id} is for {key}. | There is a ticket for it already: {key}. |

The last two were found by the search. The third keeps the number, because the Lead calls its tools with it; the page puts the key there.

**Searched:** every `format!`, `write!` and `writeln!` outside tests in `ide-factory/src` and `ide-host/src/factory` that has a task's number and a key, ticket or mirror. What else has both is read by agents only and stays, because they need both names: `prompts.rs:524` ("#{id} {key}") and the Lead's list of tickets in `tools.rs:1972`. The others found have the number and only the word "ticket" ("#{id} has no Jira ticket.", "#{id} is a Jira ticket the person keeps. ..."), so they name it once.

**Table:** three rules, texts and test cases changed, one added ("Write the checks of #{id} from its ticket: ..."). The old wordings were never in the merged catalogs, so nothing is to be removed. `hostWords.test.ts` passes in full with my fragments put over the catalogs, also "holds what the backend says, word for word"; without the merge the cases named above still fail.

**Rust tests the integrator must run** (nothing was compiled or run here): `cargo test -p ide-factory`, above all
- `engine::tests::a_ticket_handed_to_the_team_says_what_was_done_on_it` (expected sentence changed)
- `what_can_be_closed_is_and_the_rest_says_why_not` in `engine/tests/on_word.rs` (expected sentence changed; also that the number is not said)
- `engine::tests::the_lead_finds_the_ticket_of_a_task_that_names_none` (new: the refusal of "no ticket" for a task that has one)
- `engine::tests::a_handed_over_ticket_is_the_teams_work_for_that_ticket` (unchanged, same code)

# Last piece: the goal of a handed-over ticket with work on it

"There is work on it already: {work}. Look at that first." (`engine/mirror.rs`, `hand_to_team`) has a rule now. `{work}` is the list of `worked::on`: conversations, branches, pull requests, commits, each with a rule in the new group `work`. Names in the list may have commas and "and" of their own. A list with anything else in it stays as it is.

`hostWords.ts` has a new step, `withBegun`: the ending is said in the person's language and what stands before it by its own rule, else as written. The ticket's title is never translated. `withNames` then puts keys for numbers, also inside a commit's title.

- Texts: 1 sentence and 5 `factory.host.work…` messages, in both files of `text2/translation.*` (219 keys each now).
- Test: "says what others did on a ticket the team got, after the ticket's own text" in `hostWords.test.ts`, Chinese and English. With the fragments put over the catalogs the file passes in full (65 with this one). Before the merge this case fails. No Rust changed for this.

**Where a goal is shown**

| Component | Calls the table |
|---|---|
| `task/OverviewText.tsx`, the Overview (line 430) | yes, through `LinkedText` in `shared/ui.tsx` |
| `task/OverviewText.tsx`, `copy` (line 309) | **no**: copies `detail.goal` in English |
| `design/WorkStage.tsx`, the Brief (line 273) | **no**: `withNames(detail.goal)` only |

**For the integrator** (not in `shared/`, not changed): in `copy`, `[detail.goal, ...]` becomes `[inOneVoice(detail.goal), ...]` (as `LinkedText` does; from `../shared/voice`); in `WorkStage.tsx`, `withNames(detail.goal)` becomes `withNames(inOneVoice(detail.goal))`.
