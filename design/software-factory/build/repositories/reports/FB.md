# FB: the step log, its commands and its stream (host half of Follow)

## Not done, or different from the contracts
- **Nothing was compiled, formatted or tested.** All tests are unrun. About 25 lines are over 120 characters, nearly all in `steps/tests.rs`: run the formatter first.
- **`src/bindings.ts` is not regenerated.** The four commands reach the window only after `pnpm gen:bindings`.
- **Until a session's secret files are read, its steps have no texts.** See "The gap 2B named".
- Conversations and cards: closed in the second pass, see the end.
- **Paths of files are not masked**, as S1 has it (`path`, `files[].path`, `left[].path`). The shown name (`object`) and the path of a note are masked.
- **Times are typed `number`**, not `f64` as S1 writes: `f64` would become `number | null` and not fit FC's types.
- **`StepNote.path` is a `MaskedText`**, because an agent writes it. It is a `string` in the window.
- **`open` recovers nothing.** Steps left running are closed when this process has the record, so a second process never stops the steps of the first.
- **A process without the record reads the logs every 2 s**; it does not wait for `FactoryChanged`.
- **"Sorts the changes" is never seen running**: the Committer's step appears when the sheet is ready.
- **A diff is shown when its edit has ended**, not while it is written.
- **`exit` is known only when the output says it** ("Exit code 1"); agents send no field for it.
- **`earlierLines` is too low for outputs over 64 KiB**: lines dropped from memory are not counted.
- **A crash between "worktree gone" and the removal of the steps leaves that folder.** Only ids just recorded may be removed, so nothing takes it later.
- **`lines` of a read is its first line only**: agents tell no more.
- No step for: `board_read`, `board_overview`, `board_note`, `board_pickup`, `board_take`, `board_proof`, `board_standup`, `board_lead`, `design_read`.

## The gap 2B named (secret files not read yet)
- Each session has a state "not read yet". A thread of its own reads the folder, so the steps of the others go on.
- **Meanwhile** a step has its kind, verb, file path, numbers and state, with `hidden: true`, no `object` and no body. The member's words and its next point are left out. Calls of the board wait altogether. When the files are read, the same steps are written again with their texts, under the same ids.
- **`object` is held back too**, although only the body was asked for: it can be a command with the value in it.
- **The limit is 10 s** (`SECRETS`). Then the texts of the steps that have ended are given up for good, a warning is logged, and new steps also stay without texts until the files are read after all. This is safe because at the limit nothing is shown by pattern alone: less is shown, never more.
- A secret file changed while the folder is read: it is read once more before anything is shown. A session that ends meanwhile is kept until its files are read, so that what waits is masked with them.

## Files
- New: `crates/ide-host/src/factory/steps.rs`, `steps/{model,words,join,store,watch,tests}.rs`, `crates/ide-host/src/ops/factory_steps.rs`
- `ops/mod.rs`: its two lines
- `checks.rs`: the kept log and the end of a run are masked
- `committer.rs`: tells `steps.sorted` when a sheet is news
- `resources.rs`: `clean_up` removes the steps of the tasks it just recorded as reclaimed
- `undo_start.rs`: `steps` is in the list of `clear_data`
- Tests in `checks.rs`, `committer/tests.rs`, `undo_start/tests.rs`
- Text: `scratch/impl4/text/FB.{en,zh}.json` (one sentence)

## Contracts
S1 to S4 (my parts) are followed, but for the points above. Read against the hooks as 2B wrote them in `mod.rs`, `runner.rs` and `tools.rs`: `open`, `attach`, `detach`, `called`, `ended`, `checked`, `hide` and `words::activity` fit in name and arguments. FC's client: names, arguments and results are the same.

Applied from earlier reports:
- FC: `of` on a `Commits` step is `{ done: files in commits, all: files sorted }`; `count` on a failed `Build` is its number of errors; the English of `doing` is that of `hostDoing.ts`.
- FA: `settled` for running text; a cut output loses its first line; `hide` returns `secrets::hide`, reads no file and calls no `AgentManager`.
- 1A to 1G ask nothing of these files.

## Needed in others' files
1. **FC, `src/features/factory/follow/client.ts`, `isOlderHost`.** In a remote window the app routes by its own list, so an unknown command never runs locally. The old host answers `command factory_follow is not available remotely`, kind `protocol`. But `older_server_error` in `src-tauri/src/remote_dev.rs` rewrites that when the versions differ or over P2P: kind `unavailable`, with a sentence before and after it. The check misses this. Replace the function with:
   ```ts
   export function isOlderHost(e: unknown): boolean {
     const message = e instanceof Error ? e.message : String(e);
     return /command \w+ is not available remotely/.test(message) || /^command \w+ not found$/i.test(message);
   }
   ```
   Remove the import of `isErrorKind` if nothing else uses it. The host needs no change.
2. **FC, `follow/sentences.ts`, `ask`.** `object` is who is asked ("Lead" or a member) and `null` only for the person. Today it always says "Asks you". Replace the line with:
   ```ts
   ask: [
     ({ object }, tx) => (object ? tx`Asks ${object}` : tx("Asks you")),
     ({ object }, tx) => (object ? tx`Asked ${object}` : tx("Asked you")),
   ],
   ```
   New keys: `"Asks {object}"` / `"正在询问 {object}"` and `"Asked {object}"` / `"询问了 {object}"`. Compare the placeholder's name with the other keys of that file.
3. **FC or FD: a step with `hidden: true`, no `object` and no body** may be one whose texts are still held back. It should not say that a secret was found; the same step comes again with its texts.
4. **3F, `src/features/factory/shared/hostSentences.ts`**: add `"This step is no longer on this computer",`.

## How it works
- The hooks only put into a channel. One worker reads it on blocking threads and is the only writer, so no agent waits for it.
- `steps/<task>/log.jsonl` in the factory's private folder has one line per version of a step; the last line of an id counts. The list belongs to the task, not to a session: hand-overs and restarts go on in it.
- Limits: 2 000 steps a task, 64 KiB a body, 1 MiB a picture, 40 MiB a task, 1 GiB in all. The Lead: 500 steps, 7 days. A log is written anew at two lines per step plus 32.
- A follower looks at how things are now; there is no queue. 4 times a second at most, Everyone once a second, 64 KiB of bodies a second.
- Cancelled: the command ends with `cancelled`. Factory stopped: it ends without an error, and the window asks again.
- Masked before storing, and by pattern again when read from the disk.
- A Reviewer who reads a file of the change gets kind and verb `review`, that file's diff, and `of` for how many files were read.

## Tests (all unrun)
`steps/tests.rs`: words row by row, for the agents' tools and the board's, with no raw tool name; joining; a hand-over through three members with a restart; running steps after a restart; a second process; a task in another repository; every limit; a cut log; links; the cleanup with a worktree that is gone and one out of reach; followers (slow, pace, gap, Everyone, cancel); a worker that hangs. Secrets:
- one planted in the fields of the calls and board tools
- **one cut at every position of a running output**, with file and events checked
- **one printed in the very first step before the secret files are read**, also at the limit
- a session that ends before they are read

Least sure of: `a_cleanup_takes_the_steps…` (needs a whole `Host` and `Factory`), the exact counts in `everyone_is_told_once_a_second` and `bodies_make_room…`, and rows of the words table that depend on `ide_mcp::descriptors`.

## Least sure of in the Rust
- `steps.rs`, `Worker::write`: the closure `kept` holds `list.log` and `open` at the same time.
- `steps.rs`, `Worker::event`, `Removed`: `match self.sessions.get_mut(&id)` whose last arm removes from the same map.
- `steps.rs`, `Running::follow`: the closure `|| team(&factory)` and whether the whole future is `Send`.
- `OfRunning` uses `Handle::block_on`: allowed on blocking threads only, which is where the worker runs.
- `model.rs`: `#[specta(type = …)]` on the fields with `MaskedText` and times.

## For the integrator
1. `cargo check -p ide-host --tests`, then `cargo nextest run -p ide-host factory::steps`, then `committer`, `resources`, `checks`, `undo_start`.
2. 2B's `a_value_of_a_secret_file_is_in_no_event_of_a_conversation` depends on `Steps` too.
3. `pnpm gen:bindings`, then compare `WorkStep` and its parts with `follow/types.ts`.
4. `steps/tests.rs` prints its secrets when an assertion fails. They are made up.

## Manual test
1. Let a Builder work and follow it. Edits of one file within 45 s are one step.
2. Put `SHOP_PHRASE=blue-kettle-song` in `.env.test` of the worktree and have the member print it: it is masked in the picture and in `steps/<task>/`.
3. Quit while a command runs and start again: that step is "stopped", the list goes on.
4. Clean up a finished task: its folder under `steps/` is gone, the others stay.
5. Follow against an older `openidea-server`: the window says that the host has to be updated.

## For the docs
Steps are kept on this computer as long as the task's worktree, outside every repository. Secrets are hidden before anything is stored. Only pictures of the Tester's browser are kept.

## Found in others' code
Nothing beyond points 1 and 2 above.

## Second pass

Nothing was compiled or run.

### Not done, or to know
- **Two rules, one name.** The texts of **steps** that ended are given up at 10 s. **Conversations and cards never give up**: the text is in the session file, so it is held back until the files are read, however long that takes, and then sent again. So no "not kept" state exists for them.
- **A read that fails counts as read**, as asked. After that the text is masked by pattern alone: this is the one case left. A warning is logged when reading panics or no thread can be started. A folder that is gone counts as one without secret files, silently.
- **A held-back text is eight dots** (`ide_agent::WITHHELD`), also the person's own message to a member and a session's title. Normally that is a flash of milliseconds.
- **A short notice of an agent** (`AgentEvent::Notice`) sent in that time stays dots: it is not sent again.
- **A step whose call was stopped, or whose host ended, while its texts waited** is also `notKept`. The sentence says "could not be read in time", which is near but not exact there.
- **Steps loaded by an older build of this branch** have no `texts` field and would not be read. No released version wrote any.

### For FD and FE
- `WorkStep.texts: "shown" | "waiting" | "notKept"` (Rust `StepTexts`), in `follow/types.ts`.
- `follow/model.ts`: `isWithheld(step)` is now exactly `waiting`; new `isNotKept(step)`; `hasSecret(step)` is `hidden` with texts `shown`. Show the lock for `hasSecret(step)` only.
- `follow/sentences.ts`: `notKept(step, tx)` gives "Not kept: the secret files could not be read in time", else `null`. Show it quietly where the body would be. **FD has to show it: nothing calls it yet.**
- A conversation entry whose text or title is `"••••••••"` may be one that waits. It is replaced by itself.

### How it works
- `FactorySeats` has a new method `knows(session, seat, cwd) -> bool`, `true` by default. `Seats::knows` asks `Steps::knows`. Asking begins the reading; it reads no file itself and calls no `AgentManager`. `hide` is as before.
- One list in `Steps` says which session's files were read; steps and conversations use the same one. At most 4 folders are read at once, the newest asked first.
- While it is `false`, every text goes out as dots; kind, state, paths and times stay. What went out so, or was read so with `entries()`, is noted and sent again whole within about 0.5 s of the files being read.
- **Cards**: they get the same events as a window, so FA's hiding already applied to them; my first report was wrong to say "by pattern only". Now a call without its texts writes no line, only that the member is alive, and the same call with its texts is not held up by the 20 s pause between two lines.
- **What a session failed with** (`error_of`) goes on the board, so it waits up to 10 s. Then it says "its reason is hidden, because its secret files could not be read in time". A refused model is not recognised then, and the member is tried again as after any other error.
- **Those who read a member's text to act on it** wait too: the Committer's answer, Stop on a message, and a copy of a conversation (`fork`, which is refused after 10 s). New: `AgentManager::wait_to_show(id)`.
- **A sheet, or a run of checks, with no session of the task**: the secret files in the task's folder are read first, under the same 10 s limit. Without a known folder only the numbers are told (`notKept`).
- A turn that ends before the files are read keeps its steps for their texts.

### Files changed
- `crates/ide-agent/src/{factory,lib}.rs`, `src/tests/hidden.rs`
- `H/steps.rs`, `H/steps/{model,words,join,store,tests}.rs`, `H/committer/ask.rs`
- **2B's**: `H/tools.rs` (`Seats::knows`), `H/runner.rs` (`session_did`, `error_of` now async and its two calls, `stop_turn`, `Seated.is_withheld`, one test)
- **FC's**: `follow/{types,model,sentences,testing}.ts` and tests, `sample/follow.ts` (one line)
- Text: `FB.{en,zh}.json`, four sentences now

### Needed in others' files
- **3F, `hostSentences.ts`**: add `"its reason is hidden, because its secret files could not be read in time",` where "it gave no reason" stands, since it is also a part of longer sentences.
- Points 1 and 2 of the first pass are done by FC.

### Tests (unrun)
- `steps/tests.rs`: `conversations_are_told_when_the_values_are_known`, `a_sheet_without_a_session_waits_for_the_secret_files_of_its_task`, `a_short_turn_keeps_its_steps_for_their_texts`, `texts_that_waited_when_the_host_ended_are_not_kept`; `texts` in the first-step test
- `ide-agent`, `tests/hidden.rs`: `no_text_is_shown_until_the_secret_files_are_read`, `a_copy_waits_until_the_texts_can_be_shown`
- `runner.rs`: `a_card_says_nothing_of_a_call_until_its_texts_can_be_shown`
- `follow/model.test.ts`, `follow/sentences.test.ts`

Not tested: `error_of` and Stop at the 10 s limit, and a failed read.

### Least sure of
- `factory.rs::flush_shown`: the order of the locks `streamed`, `ends`, `blank`; the sending again of entries that were sent before.
- `steps.rs::ask`: the borrow of `all` after the early return.
- `steps.rs::secrets_read`: it reads the conversation again through `AgentManager::entries`. It holds no lock then.
- The future of `fork` with the new wait: whether it stays `Send`.
