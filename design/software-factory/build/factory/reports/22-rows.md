# 22 rows

Nothing was run: no type check, tests, formatter, lint, knip or app. The code was re-read. Small scripts of my own compared imports, CSS classes, text keys, the Rust wording, and the Chinese of `hostWords.test.ts` (with a port of the matcher: 502 cases, none differs). That is not a test run.

## Files (all under src/features/factory/)
- `shared/`: `Message.{tsx,module.css,test.tsx}`, `CommentCard.{tsx,module.css,test.tsx}`, `CommentThread.{tsx,module.css}`, `comments.ts`, `comments.test.ts`, `decide.ts`, `decide.test.ts`, `mentions.ts`, `mentions.test.ts`, `voice.ts`, `voice.test.ts`, `hostWords.ts`, `hostWords.test.ts`, `hostSentences.ts`
- `task/`: `Brought.{tsx,module.css}`, `snippet.ts`, `snippet.test.ts`, `doing.ts`
- New: `e2e/factory-rows.spec.ts` (not in the brief, asked for later). No change needed: `Unread.tsx`, `unread.module.css`, `FileLabel.*`, `attachments.ts`, `took.ts`.
- Text: `text/22.{en,zh,rename,remove}.json`. Rename is empty on purpose: other languages have a `#` in those values, which would give "#CRT-733". The old keys are in remove, the new ones in en and zh.

## Exports for others
`MessageRow` (was `TeamMessage`), `CommentRow` and `NoteRow` in `CommentCard.tsx`, `postNow` (posts, offers Undo, returns the receipt), and `Made`, `Checked`, `LeftOut` in `Brought.tsx`.

## What differs
- A comment in a pull request review stays a framed card: there is no box below to bring it to.
- "Edit First" needs 02's change of `post_now`; it is on disk now (the team's draft goes into `kept`).
- "Edit First" on what the Lead or another member drafted puts the words into the page's chat box, attaches the comment, sets Jira or the pull request and focuses the box, as on the canvas. Words already in the box stay after them. The draft stays under the comment until the new words are posted.
- It still opens the reply box under the comment in two more cases than a review: in the diff of Changes, which has no chat box, and for a waiting reply of the person's own that has not failed, because the engine refuses other words over it ("A reply waits here…"). The tooltip says which one it is. The action "Change the Reply" does the same.
- Diff lines and the table of expected and actual are gone from rows; chips open Changes, Checks or the flow.
- `Reply drafted for …` still says "not posted yet".

## Hand-offs
- 31: "15:12, from Health" and "About “…”: …" are in `Message.tsx`, with tests. Both texts are also in 31's fragment, same values.
- 19: the five overview sentences are in the table, with tests.
- 21: `CommentCard.test.tsx` renders `CommentThread` against the sample and tests: bring to the box, post, post and resolve, failed post, edit first (into the box, before other words, without a box, the person's own), discard with Undo, send to the team, resolve, reopen, Undo of resolve, like, answer the Reviewer, edit and delete an own comment and an own reply. `postNow` with Undo is in `comments.test.ts`. Copy, Open, Add as Criterion and Make This a Linked Task are only checked to be in the menu, not pressed.

- 18: a row's head is one line at every width. What gives way, in order: the words of the source, the file (its icon stays), the note after the time, the name last; the buttons never. `e2e/factory-rows.spec.ts` checks overlap, a second line, parts outside and a cut name at 1440, 760 and 640 px, and at 1100 and 900 px with Details open. It uses the scene `Comments`, which is on disk, so 42 owes nothing for it. If 42 renames that scene, change the name there. Not run: the widths are reasoned from the CSS.

## Host sentences
Taken from 01, 02, 03, 04, 06, 07, 08, 09, 10, 11, 12, 13, and once more all reports from 01 to 39 (there is no 26). The others say they have none.
- 10 and secrets: a sentence about a secret takes only its kind (key, password, token). What a hook, Git or an agent printed is passed through as the host sent it. The page can't tell a masked value from an open one, so the masking is the host's: I read `told` in `committer.rs`, which masks every error that leaves the Committer, and the notes and subjects are masked where they are made. "Merge {branch}" is left as it is: it is the subject of a commit in Git.
- 02's sentences about taking a hand-over back (two refusals and "Taken back from the team") are in, with tests, also that a Jira issue is called by its key (`withNames(worded(…))`; `refused` in `store.ts` does the same with `txTemplate`).
- Some sentences of 03 and 10 are also written on the page by 25 and 35 with other placeholder names. Mine are `factory.host.*` keys, so the catalogs do not clash.
- Left in English on purpose, because an agent's own words would match too: "{} is changed.", "{} comes first.", "{}, not {}", "{} is not {}". Names of tests are matched only when they look like code, and "Add tests for …" only for a path.
- 11's follow-up (landing builds before it tests): its three sentences are in, also behind "It worked alone and failed together with the rest of the product: " and before "It is tried again.". The sentences about the project's tests beside them were missing too and are added.
- **Added in the last round** (both fragments, with tests):
  - 08: "{n} uncommitted files in {place} are saved to {folder}", the same for 1 file, "Your changes were saved", "The file .openidea/workflow.toml", "The Jira site the start added to .openidea/workflow.toml", "{folder} stays as it is, because it could not be saved: {why}" and its reasons (all tested). What Git says as the reason stays as it is. Folders may have spaces.
  - 07: "No commit or session names a Jira ticket, so there is nothing to look up".
  - 10, 08, 11: "An earlier commit on this branch holds a secret in ..." with a file and line, a file, or its message; also behind "Putting right what went wrong: ".
  - 11: 08's "stays as it is" also before "It is tried again.".
  - 10: "The author or the date of the commits holds a secret. Write it without."
  - 05: "The factory can't see which commits this would send, ..." (agents read it; it is in case a page shows it).
  - Changed: "The merge with the project's branch can't be made anew." lost its words about Git 2.38, as 10 no longer says them (tested).
  - 02: why the copy for a review stays: "It is kept because it has a commit of yours." and "It has a commit of yours, so it was not moved to the newest push.". The three older ones beside them had no rule either and are in now: the same two with "changes of yours", and "It is kept because you have it open.".
  - 06: "{title} is not in the plan". Its texts are in 33's fragment only, so 33's has to be merged with mine.
  - 02: a stored answer "Set It Aside" reads "Set Aside" (`answerWord`, tested). "Set It Aside" is in `22.remove.json`; the word stays in `decide.ts` as what is compared.
- **Added after that, all tested:**
  - Every sentence of `landing.rs`, `versions.rs` and `mod.rs` that a person can meet, the refusals of `ops/factory.rs` and `factory.rs`, and refusals about reviews, tickets and the setup.
  - Everything a cleanup says (`resources.rs`), with 04's new ones: `manage/Usage.tsx` passes these through the table and most had no rule.
  - 07: "The Jira site was not added to ...", with the lines to add unchanged below it.
  - 10: the temporary folder that was moved, the refusal when it can't be moved, and "{file} can't be copied" as its reason. Paths stay as given.
  - 37: Tomcat in a worktree. Its texts are only in 37's fragment. It is in `ops/run.rs` now, word for word as the rule has it.
  - 33: "{title} is finished already", texts only in 33's fragment. The text alone does not say who wrote it, but the host writes this refusal without a full stop. So it is in a group of its own (`WORDS.refusal`), which fits only a whole text without one. "The menu is finished already." stays as somebody wrote it.
- **Still in English:**
  - On purpose, because an agent's own words would match: "{} is changed.", "{} comes first.", "{}, not {}", "{} is not {}", "Merge {branch}" (a commit's subject), "Cache {name}" (a line of the cleanup), "{path} in {name}".
  - Said to agents only, deliberately left. I went through these five files; paths to a page: a refusal of the person, a message, a card, a delivery's reason, a decision, Access given.
    - `permit.rs`: every refusal of a tool call (outside the workspace, reads a secret, sends data, git verbs, unreadable commands, ...), with "call board_push", what `board_push` carries out, "The project has no remote ...", "... is not a branch here.", "The factory pushes branches only.". An agent's own words, not these, become the reason of a request for access. "An earlier commit on the branch ..." is in all the same, as it was asked for.
    - `tools.rs`: all answers and refusals of the board's tools. A person meets only the names and results of proofs, which are in.
    - `policy.rs`: who may do what among the members ("Only the Lead ..."), what the Lead may not allow, `may_write`. In: what the person is refused, and "built it" / "changed files for it". The reasons a request reaches the person were in already.
    - `engine/work.rs`: refusals of Take, Hand over, Report and Stuck, "The checks are locked ...", "... has started. A different outcome ...", "... checks are too many", "The person has an open question about ...".
    - `engine/talk.rs`: refusals of Pick up, Block and passing on to the team.
    - The line `next` after an action ("Every check passed. The factory merges it."): no page shows it.
- **Last round, all tested:**
  - 12: "This module can not run in {folder}: ..." with its four reasons. 13: "The output folder {folder} leads out of the worktree. Nothing was built.", the folder as given.
  - 05: "An earlier commit on {the branch, the tag or a name} holds a secret in ...", with a file and line or the message.
  - 01: the four "failed: {why}" for one try. The reason goes through the table again.
  - 08: "The commit of candidate {name} is gone" was in already.
  - What was read for the setup, where a card comes from, how a proof ended, and what a person meets of the five files above.
  - `hostWords.ts` has three steps more: the parts of a card's origin (a comma inside “…” does not split it), several reasons in a row, and the result of a proof. These fit only when every part is known.
  - "The person" is "you" in Chinese, as elsewhere, also where the message is for an agent.
- **Pages, that one change each:** `setup/Reading.tsx` (source details, a card's origin), `setup/Findings.tsx` (origin, twice), `setup/Review.tsx` (origin), `task/ProofContent.tsx` (name and details). Assigned after that: `setup/Findings.tsx` (what the cards were made from; the full stop is taken off before the table, else Chinese had two), and the name of a proof in `task/ProofPage.tsx`, `task/RowPane.tsx`, `task/parts.tsx` and `task/activate.ts`. New tests: `setup/hostText.test.tsx`, `task/ProofContent.test.tsx`, `task/proofNames.test.tsx`; one more in `task/activate.test.ts`. In my own files the same for proofs: `Message.tsx` (tested), `Brought.tsx` (`Brought.test.tsx`).
- **`task/standing.ts`, that one change:** `text: worded(proofName(proof))` with the import; test in `task/places.test.ts` ("names what was recorded in the person's language"). `CheckList.tsx` draws it with `CodeText`, which asks the table too; asking twice changes nothing.
- `setup/Findings.tsx`, `setup/Reading.tsx` and my `setup/hostText.test.tsx` went with the older setup tab, as intended. What is said above about these pages is past.
- **Closing search:** see "Every use" below. It found sentences the table did not have (now in, tested): the four of `confine.rs` about the sandbox; why the history found something ("In the text", "Changes {file}", ...); what is noted about a version of a skill. Words an agent could write itself are left by `worded`; `wordedAs("found" | "skillNote", text)` says them where the page knows that they are the factory's.
- `shared/Unread.tsx` (mine) said its reason in English; it goes through the table now (`shared/Unread.test.tsx`).
- Removed: the setup question "Should finished work go to {branch} by itself?", its two answers and its note. The backend does not say them any more. A setup saved before shows them in English.
- `hostWords.test.ts` also reads `ide-host/src/ops/` and `ide-host/src/mcp/run/` now.

## Every use
Read, not run. "T" = `worded`, `wordedAll`, `wordedRow` or `inOneVoice`; `LinkedText`, `CodeText` and `MessageText` ask it themselves.

**`proofName(`, all through the table:** `shared/Message.tsx` (chip and tag), `task/activate.ts`, `task/ProofPage.tsx`, `task/Brought.tsx`, `task/RowPane.tsx` (twice), `task/parts.tsx` (twice), `task/ProofContent.tsx` (twice), `task/standing.ts`. Left: `shared/proof-name.ts` `proofInFull`, because it gives the whole command or path for a tooltip, never a sentence.

**Host text through the table, though the line does not show it**
- board: `Update`, `Resume`, `Dock` and `waits.ts`, `menu.ts`, `Team` (events, activity, reasons), `Standup` (details, notes, blocked), `Plan` (changes, goal met), `Inspecting`.
- setup: `SetupTab` (why reading stopped), `Review`, `MissingRunner` (checks and notes), `page/SetupHead`, `page/StartPage`, `page/MakeFactory`, `page/UndoStart` (lines), `plan/*`.
- shared: `NeedsBadge`, `NeedsYou` and `needs.ts`, `CommentCard` (notes), `Message` (reasons of a delivery, access, changes), `decide.ts`. An answer's label and detail and `ticketWork.ts` `why` go through the catalog, which has them.
- task: `CheckList`, `RowPane` (note, expected), `QuestionRow`, `OpenExchange`, `overviewLines.ts` and `OverviewText`, `historyLines.ts` and `HistoryRow`, `Details` (history, why linked), `ChangesPage` (rounds), `commit/reasons.ts`, `commit/SheetList`, `commit/SheetChanges` (note, question), `store.ts` `refused`.
- manage: `Sources` (details, record), `Versions`, `Retro`, `LimitRequest`, `Usage`, `AccessPage`, `TeamPage` (changes), `Delegation`, `EditDialog` (rules), `health/*` rules and suggestions. place: `AllLive`, `talk.ts`, `rows.ts`. design: `HistoryView`.

**Left, because**
- somebody's own words: plan text, goal, lines and defects (`Plan`, `Lead`), task titles, a question or note in the standup, "You asked", a quote, a note to a comment, an access request's why before the table, links' notes (`LinksPage`), before and after of a round (`ChangesPage`), review findings and descriptions, design notes and briefs, acceptance of a ticket.
- another program's words: errors of a flow's script (`FlowsPage`), Jira's and the pull request's own errors inside the sentences of `Activity`.
- written by the page with `tx`: `banner.tsx`, `LimitsTable` notes, `ReviewAside`, `Update` facts, `health/Tiles`, `StartPage` rows, form checks in `EditDialog` and `teamFields`.
- not the factory's command: `quitChoice.ts` (settings), `newProject.ts` (new folder), `design/addFiles.ts` (file picker).

**Through the table since this round** (each re-read right before its edit, only those lines and the import):

| Kind of place | Files | Test |
| --- | --- | --- |
| Why a reading or a change failed, as it is kept | `task/proof.ts` (closes `TaskPage`, `ChangesPage`, `CoveragePane`, `FlowsPage`, `ProofContent`, `parts`, `SheetChanges`), `setup/store.ts` (closes `parts`, `NewFactory`, and the errors of the store in `HostChoice` and `UndoStart`), `design/state.ts`, `board/standupView.ts` | `task/ProofContent.test.tsx`, `shared/hostErrors.test.ts` |
| The same, kept by one page | `task/flowActions.ts`, `task/Activity.tsx`, `task/TicketPullRequests.tsx`, `board/leaving.ts`, `board/Team.tsx`, `board/TurnedOff.tsx` | the same call, no test of its own |
| The same, in a notice | `task/open.ts`, `place/source.tsx` | the same call, no test of its own |
| The same, where it is drawn | `manage/parts.tsx` `Problem` (closes `Sources`, `Retro`, `Versions`, `Usage`, `TurnOff`, `Skills`, `Edits`, `LookingBack`, `EditDialog`), `manage/Health.tsx`, `manage/TeamPage.tsx`, `manage/Memory.tsx` | `manage/hostText.test.tsx` |
| Why the history found something | `manage/Memory.tsx`, `manage/activate.ts` | `manage/hostText.test.tsx` |
| Note of a skill's version | `manage/Skills.tsx` | `manage/hostText.test.tsx` |
| What a member does, a step | `board/sessions.ts`, `board/BrowserView.tsx` | `board/sessions.test.ts` |
| The copied standup | `board/standupView.ts` | `board/Standup.test.tsx` |
| The search of the board: the words the card shows, and the English ones still | `board/model.ts` | `board/model.test.ts` |
| What is being done about a comment | `task/ChangesThread.tsx`, with `CodeText` | the same component as `CommentCard`, no test of its own |

A reason that is kept is said in the language of the moment it was read; after a change of the language it stays so until it is read again.

**Not through the table, each with its reason**

| Place | Reason | Change, for package 32 |
| --- | --- | --- |
| `setup/HostChoice.tsx:44` hosts could not be read | in `setup/`, where 32 works; I was to touch only `store.ts` | `setProblem(worded(e instanceof Error ? e.message : String(e)))` |
| `setup/HostChoice.tsx:178, 180, 214` the sandbox, where a factory can run | the same | `{worded(here.note)}`; `{current.uncontained ? worded(current.uncontained) : <T>...</T>}`; `{host.note && worded(host.note)}` |
| `setup/MissingRunner.tsx:39` | the same | `setError(worded(e instanceof Error ? e.message : String(e)))` |
| `setup/page/UndoStart.tsx:46` | the same | `setProblem(words(e instanceof Error ? e.message : String(e)))`; `words` is there |
| the plan's text (`Plan`), when a question of the review was left open | one long text of the host with the person's and the agent's words in it, not a sentence | none |

The first two files need `import { worded } from "../shared/hostWords";`.

**The new setup page** (`setup/page/`, `setup/plan/`): its cards, talk, facts and errors ask the table already, except `UndoStart.tsx:46` above. It shows no correction and no worktree left untouched one by one. So nine rules are gone, with their keys in `22.remove.json`: the six questions about a card, "Against: no conversation mentions it.", "You said so.", and "{n} files with uncommitted changes". `ide-host/src/factory/cli.rs` still prints the questions, in English as all of the CLI. The required kind, which would come back in a refusal, is never made.

## For package 21
`CommentRow` draws its own edge for new and waiting. The list's edge for unread comments can stand beside it: look at both together.

## Settled since
15 has `committer` in `ROLES` and asks `worded` first in `refused`; 31 shows the quote of a Health message once; 18 and 30 say "Open on the Pull Request". Only `task/ReviewPage.tsx:161` still says "Open in Azure DevOps".

## For the integrator
- Notices of the host go through `worded` now: 16 made `provideNoticeWords`, and `src/features/factory/index.ts` registers it.
- "Put it in the box below to change it" is also in 23's fragment, same value.
- Order: bindings first (`commentPostNow`, `askInTask`, `TalkPlace`, role `committer`), then the text fragments, then `oxfmt`, type check, tests.
- `e2e/factory-review.spec.ts:79`: "More for This Comment" becomes "More About This Comment".
- Expectations changed on purpose in my tests: "Post in Jira" is "Post in CRT-733", "Change" is "Edit First" and goes to the chat box for the Lead's drafts, Discard and Post and Resolve are in "More for This Reply", "Allow for #50 Only" reads "Allow for CRT-733 Only".

## Not checked
Types, tests, lint, format; both themes; 1440, 1100 and 900 px with the Lead window open and closed; motion; focus in WebKit; long translations.
