# 09 commit-sort

Nothing was run: no build, no test, no formatter, no type check. All four files were read again on disk from first to last line after an interruption: every function, and every test the brief names, is there and complete. Whether they compile and pass is not known.

## Files (all new)
- `crates/ide-factory/src/secrets.rs`, `crates/ide-factory/src/secrets/tests.rs`
- `crates/ide-factory/src/commits.rs`, `crates/ide-factory/src/commits/tests.rs`

## Checklist
Everything is written. Different from the brief, on purpose:
- **Secret by name comes before the never-patterns.** The presets name `.env*`, `*.pem` and `*.key`, so with the order of the brief `.env.test` would never be a Secret, but `CommitLeft.png` shows it as one.
- **Build output comes before the size limit.** The picture shows `app.js`, 1.4 MB at a limit of 1 MB, as "Build output, 1.4 MB".
- **"A NEW file nobody needs":** `sort` can't know what the task needs. New source code with a secret stays open with its secrets (as `OrderApiShould.cs` in `CommitSecret.png`); any other new file with one is left out as Secret. When the agent puts an open file with a secret into `out`, `read_answer` leaves it out as Secret too.
- **Only spaces** does not leave out Python, YAML, Makefiles, Markdown and the like, where an indent has a meaning, nor new files, renames and mode changes.
- **`masked`** shows no characters of a value shorter than 12: four would be a third of it or more. For a file that is a secret by name it is empty, on line 0.
- **`token`/`secret` beside words only** (`token: "--color-text"`, `secret: "orders-db"`) is not a finding, except in a `NAME=value` line.
- Shapes `looks_secret` does not know (JWT, SendGrid, Shopify, age and a few more) are a short extra table in `secrets.rs`; nothing of `evidence.rs` is repeated. `scrub` is not used: it replaces a value by "(removed)" and can't give its place.

## For the integrator
- `is_secret_name` and `looks_secret` in `setup/evidence.rs` are open to the crate now (done in `e01d7066d`).
- `SecretFound.line` is **0-based**, as agreed with 01; the page adds 1 (34, 35). Doc comment on `scan`, test `lines_are_counted_from_zero_and_sorted`.
- Run `cargo fmt`.
- `long_lines_take_no_longer_than_they_are` has a limit of 20 s for each line in a debug build. If it fails, something is quadratic: do not raise the limit.

## For 10
- An open file with entries in `secrets` is one the person has not answered for; `sort` already took out what `prints` allows. If such a file is in `Grouped.commits`, hold everything back.
- `sort` takes a file over the limit or a binary one in when the person included it. Its content was not read then: call `scan` before it is committed.
- `scan(".env…", text)` has a print for the name together with the text, so scan the same text at the hand-over and at `recommit`, or the person is asked again.
- More than 50 findings: the last one stands for all the rest, so allowing the list can't let an unlisted one through.
- `one_commit` gets no history. For "the ticket first when the history does that" call the additional `commits::with_key(grouped, key, history)` after `read_answer` and `one_commit`; it does nothing when a subject has a ticket.
- `CommitGroup::HandOver` is in the question, but `read_answer` gets no rules: more than one commit has to be refused by the caller.
- An answer that puts every file into `out` is accepted, with no commits.
- A subject that is no Conventional Commit gets `test:`, `docs:` or `chore:` by its files.

## New host sentences (22)
`LeftFile.why`:
- Only reformatted
- A picture of a trial · A recording of a trial · The result of a trial
- Kept by the factory · A temporary file · On the list of what never goes in
- Build output, {size} · Git ignores it · {size}, larger than {size}
- Holds a key · Holds a password · Named like a file of secrets
- You changed it yourself · You left it out · You discarded it · It has its own task
- Not part of this task · Yours to decide (when the agent gives no usable reason; otherwise its own words)

`{size}` is "340 KB" or "1.4 MB". `LeftFile.by` is "You" for an edit by hand, else null. The errors of `read_answer` are for the agent only.

## Limits
- A password that is a plain word, a short one, or a value split over several strings is not found.
- A repeated value under 8 bytes is masked only where it stands as a whole word.

## Gap round
Nothing was run: no cargo, no test, no formatter. Whether the changes compile and the tests pass is not known.

- **C2, engine half: closed.**
  - `commits.rs`: `can_discard` is false for the person's edit, for reason Secret, for a file that still has entries in `secrets` (whatever its reason), and above `pub const LARGEST_COPY` (32 MB). A deleted file has no size limit: the project still has it. Test `a_file_without_a_copy_is_never_discarded`.
  - `engine/commits.rs`: `discard` refuses a secret and a too large file, each with its own sentence, before anything is recorded. The secret is asked for apart from `can_discard`, so a sheet saved by the version before (`can_discard: true`) is refused too. `move_to_task` refuses a too large file. The helper `out` follows. Test `a_file_without_a_copy_is_neither_discarded_nor_moved`.
  - Also fixed: the person's own edit that is left out for another reason (a build output, say) now gets "You changed ... yourself" and not "can't be discarded here".
  - Differs: `LeftFile` has no size, so the engine knows a too large file by `can_discard: false` without a secret and without an edit by hand. A file over 32 MB that the person changed by hand can't be told apart from any other edit of theirs, which may be moved. There `move_to_task` still goes to the host, and `put_away` refuses it.
- **C3, engine half: closed.** `secrets.rs`: `pub fn mask_diff_knowing(diff: &str, texts: &[&str]) -> String`; `mask_diff(diff)` is the same with no texts. Test `a_private_key_changed_in_its_middle_is_masked` (40 lines, changed at line 20 and at line 37).
- **Same hole elsewhere, closed with it:**
  - A value whose name is on a line above the hunk (`name: API_TOKEN` / `value: ...`, `"password": {` / `"value": ...`). Test `a_value_whose_name_is_above_the_hunk_is_masked`.
  - The short last line of a key, when the END line is outside the hunk. It is masked as a whole line only. In the test above (line 37).
  - The key line that Git repeats after `@@`, also when Git cuts it at 80 bytes. Tests: the one above and `the_start_of_a_long_key_line_in_a_hunk_header_is_masked`.
  - A key line that stands again elsewhere showed its first 4 characters; now only dots.

### For 10
- C2: `can_discard` in `sheet.rs` `left()` and `holds()` by the same rule. Use `ide_factory::commits::LARGEST_COPY` in place of `LARGEST` in `snapshot.rs`, so that there is one number. `taken_out()` has no size: a file over 32 MB that was included and is then left out needs `can_discard: false` as well.
- C3: until the callers pass texts, nothing changes for them. `committer/diff.rs` `of()` has to pass both sides of each file (old and new, the old name for a rename); then `ops/factory.rs` and `review.rs`. A caller that passes nothing has the old hole.

### For the integrator
- `cargo fmt`; tests of `ide-factory`: `secrets`, `commits`, `engine::commits`.
- Merge `text2/sort.en.json` and `text2/sort.zh.json` (3 texts; nothing renamed or removed) and add the sentences below to `src/features/factory/shared/hostSentences.ts`, next to "{file} can't be discarded here.", which stays.

### For the translation table
- {file} holds a secret, so no copy of it is kept. The factory discards nothing without a copy.
- {file} is too large to keep a copy of. The factory discards nothing without a copy.
- {file} is too large to be moved to another task.
