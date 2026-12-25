# FA: the one masker for secrets; members' conversations masked too

**Nothing was compiled or run.** Checked by reading only. All tests below are unrun.

## Not done, or different from the plan

1. **`Hidden` is not wired in the host.** Until 2B's `Seats::hide` exists, a running member's session uses the default of the trait: it hides what looks like a secret, but not values known only from a secret file. The default is not `None` as in S4 (that would show raw text) but `ide_factory::secrets::hide(text, &Hidden::default())`.
2. **The hook text for 2B should change** (see "Needed in others' files"): as written it answers `None`, which means "show as it is", when the factory is gone. ide-agent also falls back by itself when the seats are `over()` or missing.
3. **Files outside FA's list, needed to compile**: `crates/ide-agent/Cargo.toml` (`ide-factory.workspace = true`) and `Cargo.lock` (one line by hand). `lib.rs` also got: `read_entries`/`read_raw_entries`, the field `Task.shown` and its literal, `Streamed.cuts`, `without_cut_lines`. `read_entries` had to be masked, because the window's commands go through it (`automations::route_entries`) and not through `entries()`.
4. **`hidden` has the form `hidden(entry, grows, hide) -> (AgentEntry, bool)`**: a growing text needs its unfinished end held back, and the caller has to know that something was.
5. **The commit check changed in one way.** `bare_key` in `secrets.rs` now also ignores `+` and `-` around a line of a private key (signs of a diff, strings joined with `+`). So `scan`, `mask` and `mask_diff` can find a private key they missed. Everything else new is only used for what people watch.
6. **Still raw** (the session snapshot and the observability snapshot were closed in the second pass, see the end):
   - the session files on disk (masked when read);
   - the `AgentTask` snapshot in `AgentEvent::Task`: title, error, queued and steering prompts, prompt suggestions, background tasks;
   - `task_observability_snapshot*`, and with it `agent_session_observability`, the index file and the OTLP export in `ide-host/src/ops/agent.rs`;
   - pictures, paths, ids, the `value` of a form's option and an `answer_key`.
7. **What can still come through**:
   - a password that is an ordinary word, without a name beside it and in no secret file;
   - a value broken by a line end;
   - unquoted `NAME=value with spaces` after the first word;
   - a value shown before the text that names it: the whole entry is sent again masked, but it was visible until then;
   - values beyond the limits of `Hidden::of_folder`: 20 files, 64 KiB each, 20,000 folder entries. `node_modules`, `target`, `.git`, `build`, `dist` and the like are not searched;
   - ordinary settings of a secret file under a name that says nothing (`localhost`, `production`, paths, addresses without a login) are left readable on purpose.

## Files

Changed: `crates/ide-factory/src/secrets.rs`, `crates/ide-factory/src/secrets/tests.rs`, `crates/ide-agent/src/factory.rs`, `crates/ide-agent/src/lib.rs`, `crates/ide-agent/src/tests.rs` (one `mod` line), `crates/ide-agent/Cargo.toml`, `Cargo.lock`.
Created: `crates/ide-factory/src/secrets/shown.rs`, `crates/ide-agent/src/tests/hidden.rs`.
Text fragments: `{}` in both languages, no new strings.

## What is masked, and where

- **Before sending**: `Task::flush` of a session with a `factory` seat. Every text is masked from its beginning, never a chunk. The end of a growing text is held back (`settled`): the unfinished word, or the whole last line where a value may have spaces or a name. It is shown once the next line or entry begins, the tool ends, or 0.5 s after the turn ends.
- **When read**: `entries()` and `read_entries()`, also for sessions stored before this change. Only `message_reached` reads the raw text.
- **Before storing** (bodies of runs, evidence): the functions are there; FB and 2B call them.
- Every text of every kind of entry. A diff or a read of a file that is secret by its name shows no content. A tool's output that was cut at the front loses its first, cut line.
- Sessions without a `factory` seat take the old path, unchanged.

Hidden only for people, not used to hold back a commit: short and default passwords beside a sure name, any password in an address, a random user in an address, `Authorization`/`Cookie`/`Set-Cookie`/api-key/auth-token headers, `Bearer` of letters, `curl -u user:password`, whole lines `name=value` and `name: value`, values of secret files.

## Contracts

S4 followed, but for points 1 and 4. `Hidden` (`of_folder`, `and`), `Masked { text, lines }`, `mask_output`, `mask_diff_hiding`. Added: `hide(text, &Hidden) -> Option<String>` and `settled(text) -> &str`.

## Needed in others' files

**2B, `crates/ide-host/src/factory/tools.rs`, `impl FactorySeats for Seats`**, instead of the hook in FOLLOW-PACKAGES:

```rust
fn hide(&self, seat: &AgentTaskFactory, text: &str) -> Option<String> {
    match self.0.upgrade() {
        Some(runner) => runner.steps.hide(seat, text),
        None => ide_factory::secrets::hide(text, &ide_factory::secrets::Hidden::default()),
    }
}
```

`steps.hide` must return `ide_factory::secrets::hide(text, &hidden)`, must not read files while it answers, and must not call back into the session's conversation.

**FB**: for a body that is still running, mask `settled(text)`, not `text`: `mask_output(settled(text), &hidden)`. Otherwise the first half of a token is stored and sent. When it has ended, mask the whole text. A body cut at the front must lose its first, cut line before it is masked.

**Whoever owns `AgentEvent::Task` and the observability export**: point 6.

## Tests (unrun)

- `ide-factory`, `secrets/tests.rs`: planted secrets in plain output, JSON, YAML, `env`, headers, addresses, diffs, with terminal codes inside; a growing text cut at every position; private key while written; values of `.env.test` without their name; limits; links; masking twice changes nothing; line counts; ordinary output stays. Ignored: 64 KiB under 20 ms (release).
- `ide-agent`, `tests/hidden.rs`: a token in two chunks, cut at every position, is in no event, and the window's copy equals `entries()`; growing tool output with a value of a secret file; a session without a factory stays byte for byte; masked after a restart, with and without seats; every text of an entry; secret files and cut lines.

## Least sure of, in Rust

- `factory.rs::flush_shown`: closures that return references out of the state guard, and the borrow of `ends` between `retain`, `lately` and `extend`. Lock order: `order` → `state` → `ends` → `streamed`, later `streamed` → `ends`; safe only because both happen under `order`.
- `lib.rs::hidden`: `&mut Box<String>` passed where `&mut String` is wanted; inner functions with `Hide<'_>`.
- `shown.rs`: private items of the parent module imported with `use super::{…}`.
- Line breaks were set by hand: run `cargo fmt`.

## For the integrator

1. `cargo test -p ide-factory secrets`, then `cargo test -p ide-factory --release secrets -- --ignored`.
2. `cargo test -p ide-agent`: first `hidden`, then all of it (`flush` and `read_entries` are used everywhere). Let Cargo rewrite `Cargo.lock` if the line made by hand is wrong.
3. `cargo test -p ide-host`: tests that read a member's conversation now get masked text, and its last line only when the turn is over.
4. Watch the time to open a long member conversation: all of it is masked on each read.

## Manual check

1. In a sample project put `SHOP_PHRASE=blue-kettle-song` into `.env.test`. Start a factory with one Builder.
2. Ask the Builder to print a made-up token that begins with `ghp_`, slowly, and then the content of `.env.test`.
3. The conversation shows `ghp_••••••••` and never more of the token, also while it is written; the file's content is dots. `blue-kettle-song` in other output is hidden once 2B's hook is in.
4. Close and reopen the window: the same text. The last words appear within about half a second after the turn ends.
5. The same in an ordinary agent session: nothing is hidden.

## Facts for the docs

Members' conversations hide secrets while they are written and when they are opened again. The agent itself still gets the real text, and the session file on this computer keeps it. Values of secret files (such as `.env`) are hidden also where they stand without their name (after 2B). Hiding goes by patterns and known values, so it can miss an ordinary word used as a password.

## Second pass

Still nothing compiled or run. All tests below are unrun.

### Not done, or to decide

1. **No saving for "all of a conversation is masked on each read".** It is not simple to do safely. What is hidden depends on the values of the secret files, which change while a session runs, and `FactorySeats::hide` does not say when they did. Kept results would go on showing a value that has become known since. A saving needs a revision number from the host's `Hidden` as part of the key.
   To measure, in a release build with a member conversation of 5 MB: (a) opening it (`agent_entries`), (b) `agent_session_observability` while its panel is open during a turn, (c) `SessionsUse::note` after each turn (`factory/usage.rs`; it masks everything too). Target of the masker: 64 KiB in under 20 ms, so 5 MB may take up to 1.6 s. If (b) or (c) hurts, add the revision.
2. **Two actions hand a message back as it was written**, into the input box: taking back a queued message (`unqueue`) and undoing a turn (`rollback`). With dots in it the message would be sent again with dots. This is on purpose; whoever wants it otherwise has to decide it.
3. **`task_snapshot` and `factory_members` stay raw.** No window command returns them. The runner looks for its marks in them, and `Runner::ground` calls `task_snapshot`: masking there could call `steps.hide` from inside itself. So a session's **error text that the runner puts on the board is raw** until the change below is made.
4. **Session files on disk stay raw**, a known limit. They are masked when read.
5. **An ordinary session made from a member's** (`fork`) got a masked copy now, title and subagents included. What its own agent writes afterwards, or what is imported again from the agent's own session list, is not hidden: it has no seat.
6. **More that can come through**: a value of a secret file with spaces in it, printed without a name, shows its first words while its line is still being written, and is hidden when it is complete. A title that an agent cut in the middle of a secret. Branch names, commands and settings of a session are not masked.
7. The observability index file holds only names of tools, servers, skills and plugins, and figures: no prompt, title or error. Old index files need nothing.

### What changed

- `AgentEvent::Task`, the list from `subscribe_as`, and what the three `set_*_overrides` return: title, error, error of a retry, queued and steering prompts, background tasks, prompt suggestions (`Veil::task`, `Task::shown_task`, `Task::send_task`).
- `AgentEvent::Notice`: title and description.
- `snapshot_of_task`, which all three `*observability_snapshot*` functions use: entries, subagents, errors of the IDE's tools, the session itself. Masked **before** a report is made, because reports cut prompts at 120 and errors at 160 characters, through the middle of a secret. The report, the index and the OTLP export all come from it. The size of an output is noted before it is masked, so figures stay; only for a tool without attribution is it the size of the masked text.
- `fork` of a member's session, see 5.
- **Corrected from the first pass**: with a `:` or `=` in a line `settled` held the whole line back, so words already shown went away until the line ended. It now holds back from the word with that sign on.
- **Corrected from the first pass**: without a running factory the secret files were read at every change. Now at most once a minute per session.

Files: `crates/ide-agent/src/factory.rs`, `crates/ide-agent/src/lib.rs` (also `subscribe_as`, `emit_task`, `set_*_overrides`, `fork`, `snapshot_of_task`, the `notice` update), `crates/ide-agent/src/tests/hidden.rs`, `crates/ide-factory/src/secrets/shown.rs`, `crates/ide-factory/src/secrets/tests.rs`.

### Needed in others' files

**Owner of `crates/ide-host/src/factory/runner.rs`**, two places (`let why = task.error…unwrap_or_else(|| "it gave no reason".into());`): add after each

```rust
let why = ide_factory::secrets::hide(&why, &ide_factory::secrets::Hidden::default()).unwrap_or(why);
```

or `self.steps.hide(seat, &why)` where the seat is at hand, which also knows the secret files.

**2B**: `steps.hide` is now also called while a session is sent, listed or reported. It must not call the `AgentManager` at all, and nobody may hold a lock that `steps.hide` takes while calling `subscribe_as`, `entries`, `read_entries`, a `set_*_overrides` or `task_observability_snapshot`.

### Tests (unrun), in `tests/hidden.rs`

- `a_subagents_conversation_is_masked_while_it_grows`
- `cards_and_forms_are_masked_and_their_answers_stay_whole`
- `a_conversation_cut_during_a_flush_is_shown_as_it_is_then`: the cut happens inside `hide`, between reading and sending
- `the_session_itself_is_sent_without_secrets`: events, list, notice; marks stay; `unqueue` is whole; another session is raw
- `reports_and_their_export_have_no_secret`: a token across the 120-character cut; report, OTLP JSON and the snapshot itself; figures stay
- `a_copy_of_a_members_conversation_has_no_secret`
- `words_that_were_shown_do_not_go_away_again`, and two lines in `growing_text_is_shown_word_by_word` (ide-factory)

Not tested: a cut between the check and the sending of the events. Then an event can follow `Truncated`; that gap was there before, in the old `flush` too.

### Least sure of

`Veil::hide` (a `match` on a guard that is written in its `None` arm), the closure `entries` in `shown_snapshot`, and in the tests the state of a subagent whose session never really started.
