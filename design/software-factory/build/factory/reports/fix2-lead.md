# fix2: writing to the Lead

The Rust part is written and has not been compiled or run. The front part is covered by vitest only: no typecheck, lint, formatter, e2e or app run.

## The fault (lines at HEAD 63532dbca)
- Silence: `crates/ide-host/src/factory/runner.rs:2572` `try_later` put nothing on record for a member without a task until 6 failures in a row (waits of 10, 30, 90, 300 and 900 s, about 22 minutes). `wake` (1760) then found its own marker in the session, sent nothing, and recorded the message as picked up. So a refused model looked like a delivered message.
- Paused: `turn_ended` (2473) gave no reminder, `recover` (2632) asked nobody, and `ide-factory/src/engine.rs:927` `tick` returned before `overdue`.
- Late: notices from the factory stood before the person's message in the Lead's lane and in the session's queue. Looking for the person's own edits and new addresses ran inside the loop that hands work out.

## A message from Enter to the first word
| Step | Can cost | Now |
| --- | --- | --- |
| Attachments, `askLead`, snapshot | one round trip (ssh on a remote host) | same; the page says "Sent" |
| Hand-out loop | the Git look for edits and addresses | runs beside the loop |
| The Lead's lane | earlier wakes | the factory's own notices are held back while the person waits |
| Start of the session | a new process and the whole board text | same; the session is kept and reused; a new one only when its rules changed, its folder is gone or there is none |
| The session's queue | the turn that runs | that turn is not killed; notices queued behind it are taken out, so the person's message is next |
| The model's first word | not known | same |

**To measure in the app:** Enter to `pickedUp`, `pickedUp` to the first event, start time of a new session, size of its first prompt. I have no numbers.

## What changed
- **Pause:** the person's message is answered while paused, from all three places. Tools that change the board or start work answer "The factory is paused: this happens when you resume." (refused, no queue). File edits by the Lead are refused too.
- **Person first:** notices to the Lead wait while a message of the person's has not reached the session (at most 10 minutes), and during a pause.
- **Failures** go on the person's message at once with the reason. The message stays. The background tries go on.
- **Two new actions:** `askAgain`, `stopAnswer`. Another model for the Lead, or a restart, asks what was unanswered again.
- **One piece on the page:** `src/features/factory/shared/LeadAnswer.tsx` with `shared/answering.ts`, used by `place/Conversation.tsx`, `task/OpenExchange.tsx` and `manage/health/TalkBox.tsx`. `shared/PausedMark.tsx` stands at all three boxes.
- **Live state:** new `src/workbench/contributions/sessionNow.ts`, filled by `src/features/agents/live/now.ts` from the Lead's own session.
- **Model reason:** read from `modelTrouble` / `leadNeedsModel`, not from the stop's text. The sentence names the model. With a stand-in, the second line says "Opus 5.5 answers instead of Fable 5.2" until words come.
- **Decisions in the Lead's talk** are the quiet line of the activity: `shared/DecisionLine.tsx`, `shared/decisionWords.ts`. `task/DecisionRow.tsx` is now a thin wrapper around it. Under a message it has no face and no time, since the message has both. A message that only repeats the decision shows the line alone. Factory > Memory uses the same view and changed with it.

## Design in five lines
1. Two rows of fixed height under the message: what happens, and the words or the reason. Nothing moves while it updates.
2. Sent, The Lead is reading…, the step or what it waits behind, the words. Time from 5 s on.
3. Failed or stopped: "Not answered", the sentence, and icons: Why (raw reason), Choose Another Model (model only), Try Again.
4. After 60 s without an event: "No word from the Lead for a minute" with Try Again and Stop.
5. "Paused" with a Resume icon beside each box.

## Limits
- The answer itself is posted by the Lead in one piece (`board_note`). What streams is what the agent writes on the way.
- A step names the tool, not its object: "Reading the plan", not "Looking at CRT-733". The session's entries do not carry the arguments. A file is named.
- "Waits … to finish the overview / the standup" is read from the running request; anything else says "what it is doing".
- Without a session known to the window (`member.session` empty), the 60 s count from the last change of the delivery.
- Other failures than the model are still told apart by their text (limit, sign-in, network, read-only, not begun, no answer); an unknown one says "The Lead's session stopped" with the raw reason under Why.

## Tests
- Run and passing on their last run: `agents/live/now` 4, `agents/live/live` 6; in `factory/`: `shared/answering` 25, `shared/LeadAnswer` 7, `shared/Message` 36, `shared/hostErrors` 1, `board/Lead` 27, `board/Board` 49, `board/Team` 2, `board/Dock` 13, `manage/health/TalkBox` 14, `place/place` 19, `task/ActivityBox` 26, `task/DecisionRow` 25, `task/Activity` 32, `task/stream` 21, `task/OverviewText` 13, `setup/plan/plan` 40, `sample/scenes` 2, `sample/client` 25, `sample/lead` 9, `sample/startScenes` 1; `webkitCompatibility` 2, `src/styles` 19.
- After the old card was deleted I ran `shared/Message`, `board/Lead`, `task/DecisionRow`, `task/Activity` and `manage/TeamPage` again; the others were last run before that.
- Changed expectations: "Lead is reading it" and "is writing" are now "The Lead is reading…"; a Health message that was not delivered says "Not answered" (was "Not delivered yet…"). The test of `awaited` in `place.test.ts` went with that function.
- **Failing until the texts are merged:** `shared/hostWords.test.ts`, 2 of 66 (missing catalog entries, mine and the models coder's).
- Rust tests written, never run: five at the end of `ide-factory/src/engine/tests.rs`; two in `runner.rs` (`a_lead_that_fails_is_said_under_the_persons_message_at_once`, `a_stop_does_not_wait_for_the_step_it_stops`); two in `prompts.rs`; lines added to `a_seat_that_ended_or_a_pause_stops_every_call` in `permit.rs`. Expectations adapted in `engine/scenarios.rs`, `orders.rs`, `overview.rs`.

## New host sentences
Rules are in `shared/hostSentences.ts`, texts in `text3/lead.*.json`.
- The factory is paused: this happens when you resume.
- You stopped it.
- There is no Lead to answer it.
- Only what the person wrote is asked again
- The usage limit of {name} is reached

## Tester steps
Scenes, each also with `Light`: `/?factory=LeadBehind`, `LeadReading`, `LeadStep`, `LeadStreaming`, `LeadNoModel`, `LeadStandIn`, `LeadFailed`, `LeadPaused`. All 16 are in `SCREENS`. They show the Lead window; the task chat and Health have no scene of their own for these states. No scene shows a decision line in the Lead's talk; `board/Lead.test.tsx` covers it.

In the app:
1. Pause, then write to the Lead in its window, in a task's chat and under Health: each is answered, nobody starts. Ask it to add a task: it says that this happens when you resume.
2. Give the Lead a model the account does not have and write: the reason stands under the message. Choose another model: the message is asked again by itself.
3. Write while the Lead does something of its own: it says what it waits behind, then answers yours first.
4. Press Stop, then Try Again. Tab to every icon.
5. At 900 px and with the Lead window narrow: a decision's branch is cut in the middle, its icons stay reachable.

## Facts for the docs
The Lead answers while the factory is paused; changes wait for the resume and have to be asked for again. An unanswered message stays, with the reason and Try Again. Stop ends the answer, not the Lead.

## For others
- **Old decision card:** deleted. Nothing drew `LeadRecord` any more, so it is gone from `shared/Message.tsx` with its test and the styles only it used. Its three texts are in `lead.remove.json`.
- **Edits in files that are not mine:** `engine/team.rs` (two calls of `talk::ask_unanswered`), `engine/ticket.rs`, `standup.rs`, `comments.rs` (one line each), `task/stream.ts`, `task/decisions.ts`, `task/DecisionRow.tsx` (its CSS file moved to `shared/`), `sample/client.ts`, `sample/current.ts`, `sample/scene.ts`, `features/agents/live/index.ts`.

## For the integrator
- Regenerate the bindings: `FactoryAction` has `askAgain { message }` and `stopAnswer { message }`; `modelTrouble` is the models coder's. The front does not typecheck before that.
- Merge `text3/lead.en.json` and `lead.zh.json`; remove the 4 keys in `lead.remove.json` (I searched `src` and `e2e` for each); nothing to rename. Do it together with the decisions and models fragments. "Reaches you: {limit}" is in mine.
- Run the formatter: long lines in `shared/answering.ts`, `decisionWords.ts`, `DecisionLine.tsx`, `sample/talk.ts`, `agents/live/now.test.ts`.
- Rust places I am least sure of: `read_entries` with `AgentEntry::User` in `runner.rs` `stop_turn`; the closures in `person_first`; and whether the scene in the `permit.rs` test lets the Lead `Read` `src/pay/a.ts`.
