# 03 rules-engine

Nothing was run: no build, no test, no formatter, no type check. The code was only re-read.

## Files
- New: `crates/ide-factory/src/engine/rules.rs` (its tests are inside)
- Changed: `crates/ide-factory/src/{health,retro}.rs`, `crates/ide-factory/src/health/tests.rs`, `crates/ide-factory/src/engine/{heal,learn}.rs`
- Not changed, nothing was needed: `engine/goal.rs`, `memory.rs`

## Different from the brief
- **`name`, `group`, `earlier`, `reworded_ms` are not fields of `health::Rule` and `Lesson`.** `Lesson` is in 01's `model.rs` and did not get them, and an approved look-back proposal has no place for them either. They are in one list for all three stores: `Kept.words: Vec<health::Words>`, by rule id. `HealthRule` has them as the contract says. Nobody needs to add anything to `Lesson`.
- `Kept` also has `settled` (answers that can be taken back, 20 kept) and `left` (what each hand-over left out, 30 days), beside `proposals` and `ignore`.
- A rule from a setting (another member, an access, a skill, an ignore line) can be reworded, but that changes only what agents are told. The setting itself stays.
- Undo of an accepted proposal is refused if the rule was reworded after that. `UndoWording` or a new wording is the way then.
- At most 30 proposals wait; the oldest goes first.
- `ProposeRule.rule` may also name a proposal that still waits: it is revised.
- A lesson with a name is no longer among the at most three lessons a Builder gets (`learn::told`), because `for_role` tells it to everybody.
- `LeftOut` picks the line like this: a known output folder (`test-results/`, `tmp/`, `dist/` …), else a known ending (`*.log`), else a folder with three or more left-out files, else the exact path (`/a/b.png`). Never a line that covers a file in a commit of a sheet the record still has. It does not see all tracked files of the project; the person sees the line before they accept.
- `TODO(human)` in `learn.rs` and the ranking are untouched.

## For the integrator
- Signatures match what 01 calls. `for_role` and `to_ignore` are `pub`.
- `cargo fmt` will rewrap some lines.
- The tests in `rules.rs` and `health/tests.rs` use 01's `engine::scenarios::with_sheet`.
- `learned.md` has new wording in its first lines and names in bold, so the file changes once in existing projects.

## Requests
- **05, `prompts.rs`**: print every line of `engine::rules::for_role(state, role)` for every role, the Lead included. A rule with a place ends in "(In src/a/**.)". A rule without a name that a Builder also gets through `learn::told` stands in both; leave out of the lessons what `for_role` already has.
- **10**: the commit's subject must end in exactly `Ignore {pattern}` (`Ignore test-results/`), and it must be in `sheet.commits`. That is how `to_ignore` knows it landed (task Done). Until then `to_ignore` still returns the line, so two tasks at once could both add it: check whether `.gitignore` has the line already.
- **11**: `sheet.candidate` should hold the candidate's letter; hand-overs are counted by it. Without it the task's newest candidate is taken, if it is not older than the sheet.

## New host sentences (for 22)
Told to the Lead, shown in the talk:
- `The new rule is in effect: {name}` · `The new wording is in effect: {name}` · `The rule was not added: {name}` · `The old wording stays: {name}`
- `The answer was taken back, and the proposal waits again: {name}`
- `The wording was changed: {name}` + new line + `{text}` · `The earlier wording is back: {name}` + new line + `{text}`

Names and texts of rules that are settings:
- `{n} {Role}s` · `{n} {Role}s can work at once.`
- `{Role}s {action} {target} without asking` · ``{Role}s may {action} `{target}` without asking.`` and, for edits, ` Everything else outside the task still needs an answer.`
- `Without the skill {name}` · ``The skill `{name}` is not used any more.``
- `Ignore {pattern}` · `` `{pattern}` is never committed. The factory adds it to `.gitignore` by itself.``

Suggestion about files left out:
- ``Left out `{file}` `` · ``Left out `{file}` and {n} more``
- ``Files like `{pattern}` are left out of each commit, and they show as changes in every worktree.``
- ``Add `{pattern}` to `.gitignore`, as its own commit with the next task.`` (as a recorded change: without backticks and full stop) · `.gitignore: {pattern}`

Why of a rule: `You said: {message}` · `The Lead suggested it and you agreed.`
Next step for the Lead: `It waits in Health for the person. Nothing changes before they answer.`

Errors:
- `This rule is in effect already` · `The rule says this already` · `This rule is not in effect any more` · `This rule has no earlier wording`
- `Say what the rule is` · `A rule has at most 1,200 characters` · `Give the rule a name of a few words` · `The name of a rule has at most 60 characters`
- `Name the message of the person this comes from, or none`
- `This proposal does not wait any more. Look at what is suggested now.` · `This answer can't be taken back any more`
- `The rule has other words by now, so this can't be taken back by itself. Change its wording instead.`
- `The commit that adds {pattern} to .gitignore is made already. Take the line out of that file instead.`

## Not checked
Compiling, clippy, all tests old and new, and a real record of an earlier version.
