# Package 46: a factory from the previous version in this one

Previous version: `18f25e47b`. Everything below is written and **nothing was run**: no build, type check, test, lint or format.

## Result

A record of format 1 is copied, brought to format 2 and goes on. No stored field was renamed or dropped between the two versions, so there are no aliases: each new field has a default. What was missing were guards around the upgrade itself, a free name for the Committer, and the notice. Both are written.

## The audit

"Default" means `#[serde(default)]` on the new field. Tests without a path are in `crates/ide-factory/src/store/upgrade_tests.rs`.

| # | What | Where | Before | Now | How it gets there | The person sees | Test |
|---|---|---|---|---|---|---|---|
| 1 | Record | `<data>/factory/<key>/factory.sqlite3` | `user_version` 1 | 2, same tables | Parsed and first change tried out in memory, then the copy, then one transaction (number + the mark for the notice) | The board | `an_upgrade_that_was_cut_off_at_any_step_ends_the_same`, `a_record_that_cannot_be_read_stays_in_format_1`, `nothing_that_was_stored_is_lost_in_reading_it`; package 01's in `store.rs` |
| 1 | Copy | `factory.format1.sqlite3` beside it | none | The whole record as it was | `VACUUM INTO` a `.part`, synced, renamed. A copy of another record is left alone and this one is called `factory.format1-2.sqlite3` | Its path in the notice | `a_copy_of_another_record_is_left_alone_and_this_one_gets_its_own` |
| 1 | Events, effects, requests, proof, written files | The same database | Tables unchanged | Unchanged. New effect kinds only | Read as they are. An effect that was running is marked as cut off | Nothing | package 01's `a_record_of_format_1_is_read_as_it_is…` compares every row |
| 2 | Tasks: planned, building, testing, needs you, review, done, set aside | `item` rows `task` | 9 fields fewer, `card.own` missing | Default | As stored | Same column, holder, candidates, links. No overview and no commit groups until somebody writes them | `a_factory_with_every_kind_of_task_opens_with_all_of_it` |
| 2 | Done on the person's word, merged outside | `card.closed`, `mergedSeen` | Same | Same | As stored | "Marked done by you" | same |
| 2 | Questions, answers by label | `item` rows `decision` | Label "Set It Aside" | New ones say "Set Aside" | Stored text stays, the page shows the new name (22) | "Set Aside"; an old question can be answered | `work_goes_on_and_a_question_from_before_can_be_answered`; `shared/decide.test.ts:34` |
| 2 | Jira mirror cards, linked work, reviews of others | `card.mirror`, `book.tickets`, `review` | Same | Same | As stored | The same cards | the large test |
| 2 | Pull requests under review | `card.pullRequest` | No `required`, `build`, `buildUrl` | Default "not known" | Filled at the next read | "1 approval", not "1 of 2" | the large test |
| 2 | A reply being posted at the stop | `comments[].draft.postingMs` | Same | Same | Not sent a second time | That it may be there already: look first | the large test |
| 2 | A running turn | `lease`, `step`, effect `startWork` | Same | Same | Goes on from the saved step, not started twice | The usual "was down and is back" | `work_goes_on_…` |
| 2 | Waiting starts | `usage.queue[]` | No `id`, `yours`, `config`, `place`, `state` | Default: not yours, held | As stored | No Start Now for them | the large test |
| 3 | Team | `state.team`, `members` | No Committer | Exactly one, after the Builders | Added at the first change. If a specialist is called "Committer" the new one is "Committer-1" | One more member | `the_team_gets_one_committer_and_everything_lands_as_before`; `engine/commits/tests.rs` |
| 3 | What goes into commits | `delegation.commit` | Missing | The defaults of a new factory | Default | The rules under Team and delegation | same |
| 3 | The factory's own files | `delegation.ownFiles` | Missing | `inHistory`; a new factory gets `keptOut` | Default. **Chosen so that the history stays as it is today** | Nothing changes until they change it | same |
| 3 | Limits | `state.limits` | Same | Same | As stored | The same limits | the large test |
| 4 | Worktrees, branches, step commits | Disk, `workspace` | Same names | Same | Reused by the stored path and branch. The Committer starts after the newest pushed commit | The first hand-over sorts what is not pushed | `committer/tests.rs`: `a_pushed_commit_stays_as_it_is`, `a_new_hand_over_keeps_what_was_pushed` |
| 4 | `land-*`, `try-*`, `check-*` copies | Worktrees folder | Same | Same | Saved to `recovered/` before removal; an old `land-*` is known by its trailer | Nothing | `landing.rs`: `what_somebody_wrote_in_the_copy_is_saved_before_it_goes` |
| 4 | `pr-*` copies | Worktrees folder | No note of the commit put there | A ref | Moved only when the record leads to its commit or a branch has it | See "Closers" 1 | `reviewing.rs`: four tests `…of_the_previous_version…` |
| 5 | The start | `startedMs`, `made.json`, setup record | None | None | Undo refused by the host | The board, no start page, no strip | the large test; `undo_start/tests.rs:542`; `board/tabs.test.ts:62` |
| 6 | Jira site | `.openidea/workflow.toml`, saved sign-in | See "Corrections" | Same | Nothing to do | The same tickets | the large test for what is stored |
| 6 | Sources, sign-ins, read times | `state.sources`, keychain | Same | Same | As stored | The same | read only |
| 7 | Health: rules, put off, refused, repairs | `book.health` | No `proposals`, `settled`, `words`, `ignore`, `left` | Default empty | As stored | Rules without a name show their text. `learned.md` is written once more | the large test; `health/tests.rs:408` |
| 7 | Look-backs | `item` rows `retro` | No `span`, `size`, `atLeastUsd`, `late`, `lookedAt` | Default | As stored | Parts without a value are left out | the large test; `retro.rs:1167` |
| 7 | Versions, skills, your edits, access, lessons, plans, spend by day | `item` rows, `usage` | Same | Same | As stored | The same | the large test, skills and plan limits included |
| 7 | Turned-off factory | `off` beside the record | Same | Same | The offer only reads. Turning it on upgrades it | The offer, then the notice | `a_factory_that_was_turned_off_before_is_offered_and_goes_on` |
| 8 | Tool window ids, layouts, tabs, title bar | Local storage | View `health`, tab `factory.setup` | View `health` is titled Factory; the old tab opens Work | 32 and 36 | The right view | `setup/tabFollows.test.ts:70`, `setup/setup.test.tsx:223` |
| 8 | Action ids, keymap overrides | Keymap files | 103 ids | All but `factory.setup.background` ("Close the Factory Setup Tab", hidden, no key of its own; its tab is gone) | Nothing to do | Their shortcuts | `factory/shortcuts.test.ts`; `settings_of_an_earlier_version_…` for the file |
| 8 | Run selection | `openidea.run.selected:<root>` | Same key | Same key; other places have their own | 37's claim is right | The same configuration | `run/earlierSelection.test.ts` |
| 8 | Settings | `settings.toml`, of the person and of the project | Same | Same | Nothing to do | The same | `settings_of_an_earlier_version_are_all_read_and_stay_when_one_changes` |
| 8 | Recent projects, `factory.told` | Files, local storage | Same | Same | Nothing to do | The same | read only |
| 9 | Server over SSH, WSL, Docker | Server's data folder | — | — | The desktop installs its own server version, so the two never mix | Nothing | none |
| 9 | Paired server | Same | — | — | See "Remote" | The banner about the server's version | none |
| 10 | Going back | — | Refuses a higher format before it writes | — | See "Going back" | "This factory was last run by a newer OpenIDEA…" | package 01's `the_copy_of_format_1_holds_everything_and_is_made_once` |
| 11 | The notice | Row `upgraded` in `meta` | None | Written with the new format, removed when it is told | — | Once | `it_is_said_once_and_never_of_a_factory_that_began_here`, `board/updated.test.ts` |

## Edits outside the new test files

- `crates/ide-factory/src/store.rs`
  - :292 `storable`, :297 `same_record`, :369 `is_older`, :374 `newest`
  - :389 `migrate` parses the record before it does anything; :399 writes the mark `upgraded`
  - :419 `keep_format_1` accepts an existing copy only if it is this record, otherwise takes the next free name
  - :467 `take_upgrade`; :869 the test module
  - :1074 package 01's test takes the new `meta` row out before it compares
- `crates/ide-factory/src/factory.rs`
  - :286 `rehearse`: the first change is worked out in memory. If it can't be made or stored, the record stays format 1
  - :303 only then the upgrade; :609 `take_upgrade`
  - :476 Start Over moves the copy to `replaced/` as well, so the next factory has no foreign copy
- `crates/ide-factory/src/engine/team.rs:173-179` a free name for the Committer
- `crates/ide-host/src/ops/factory.rs:573-579, 694` command `factory_upgraded` (trust `always`)
- `src-tauri/tests/commands.snap:530` its line
- `crates/ide-host/src/factory/reviewing.rs`, package 02's file: `check_out`, `theirs`, new `lead_to`, the sentence in `remove`, and tests
- `crates/ide-host/tests/integration/factory.rs:642` one assertion: a new factory has no notice
- `src/features/factory/client.ts:127-128, 216` `upgraded()`
- `src/features/factory/board/activate.ts:41, 346` registers the notice
- New: `crates/ide-factory/src/store/upgrade_tests.rs`, `src/features/factory/board/updated.ts`, `updated.test.ts`

## Corrections to what was known

- **Jira site.** The brief says the previous version took the board's site from the person's settings. It did not. Its board also read Jira only with a `[jira]` section in `.openidea/workflow.toml`, and left the cards alone without one. Single tickets fall back to the first saved sign-in in both versions. So nothing changed, no fallback was needed, and no file is written: `finish_site` acts only on the marker `site-waits`, which an older factory does not have.
- **Package 37's claim** about stored run selections is right.
- **Package 32's claim** is right: board, no start page, no strip.

## Not made safe, and why

1. **An old desktop with a new paired server.** Old code can't be changed. It shows its own banner about the version. I found no action of it that drops the new fields, because its Team page sends the delegation back as it got it. Not tried.
2. **A new desktop with an old paired server is not refused.** The brief asks for a refusal. The desktop never reads the record, the server does, so formats can't clash there. Packages 15 and 28 made each new field optional for such a server. A command it lacks is refused with the existing sentence that says to update `openidea-server` on that host. I kept that and did not lock the whole factory.
3. **The agreement's files after going back.** The older version doesn't know the digests written since, so it lists those files as edits by hand. Nothing is lost.
4. **An untouched `pr-*` copy whose commit neither the record nor a branch leads to** is kept, although it may hold nothing of the person's. The note says that it can't be told apart, and claims nothing.
5. **A second OpenIDEA that only follows** doesn't show the notice. The one that writes does, or the follower after it took over and the project was opened again.
6. **If the copy can't be written, there is no board** until it can. See "Closers" 2. A full disk itself was not simulated in a test, only a place that can't be written.
7. No test makes `rehearse` fail: I found no old record that would.

## The notice

Two seconds after the board is there, as an info notice in the status bar.

- Title: "This factory was updated. A copy of its record from before is kept."
- Text: "The team has a Committer now, which sorts the work into commits at each hand-over. The copy: {path}"
- Button: "What Is New" opens `https://openidea.sh/{en|zh}/guide/software-factory/updating`

The host removes the mark as it answers. If the window closes in that moment, the notice is not shown again. Texts: `text/46.en.json`, `text/46.zh.json`.

## Going back

The previous version reads `user_version` first and refuses 2 before it writes, so it can't damage the record.

1. Quit every OpenIDEA, also a factory in the background or on a server.
2. In the factory's data folder move `factory.sqlite3`, `factory.sqlite3-wal` and `factory.sqlite3-shm` to another folder.
3. Copy `factory.format1.sqlite3` to `factory.sqlite3`. Copy it, don't rename it, so that it is still there afterwards.
4. Start the older OpenIDEA and open the project.

What happened after the update is not in it. If the project is opened in the new version again later, a new copy with the next free name is made.

## Remote

`PROTOCOL_VERSION` stays 5: the phone app depends on it. A server whose record is newer than itself refuses with the sentence of row 10, shown in the window, and writes nothing.

## For the integrator, first

1. Regenerate the bindings: `updated.ts` and `client.ts` need `commands.factoryUpgraded`.
2. Apply the two changes for packages 15/42 below, or the type check fails.
3. `cargo fmt --all`: the long `json!` lines of the new tests are not formatted.
4. `cargo test -p ide-factory store::` then the whole crate, `cargo test -p ide-host factory::reviewing`, the integration test `factory`, and `src-tauri`'s command snapshot.
5. `pnpm vitest run src/features/factory/board/updated.test.ts src/features/factory/sample/client.test.ts`.
6. Merge fragments `46.*`. `46.rename.json` and `46.remove.json` are empty.

## For package 15 / 42 (the sample)

- `src/features/factory/sample/client.ts`, after `kept:` (near :1473): `upgraded: async () => null,`
- `src/features/factory/sample/client.test.ts`, after `kept: () => c.kept(),`: `upgraded: () => c.upgraded(),`

## For package 43

The scene holds the right things: tasks without overview or commit groups, one Committer, rules without a name, waiting starts without `state`, no start. Two changes in `src/features/factory/sample/scenes/factory.ts`, `upgraded()`:

- `answers: factoryAnswers,` becomes `answers: { ...factoryAnswers, upgraded: once("/work/orders-data/factory.format1.sqlite3") },` with `const once = (path: string) => { let left: string | null = path; return async () => { const said = left; left = null; return said; }; };`
- Remove the `notifications().notify({…})` in `open`. The real notice then shows after two seconds, with its text and button. Remove the import of `notifications` if nothing else uses it.

## For package 44

- Done by 44 since, except: "Make room and open the project again" can say "Make room and press **Try Again**".
- (done) `updating.mdx`, "The first time it opens": "You can read the board, but the factory does not go on" is wrong. If the copy can't be written, the project shows the message in place of the board. Same in Chinese.
- `updating.mdx`, "On a server": say that over SSH, WSL and Docker OpenIDEA updates the server itself, and that only a paired server has to be updated by hand.
- `updating.mdx`: add that a second copy is called `factory.format1-2.sqlite3`.
- `recovery.mdx`, "Going back": step 3 should say copy, not rename. Add that the older version may list the factory's own files as edits by hand.
- The rest of `updating.mdx` agrees with the code, "Your Jira site" included.

## For the testers

**Before a copy of a real record is opened for the first time, it must be paused and its paths must be changed; otherwise its team starts to work in the person's real worktrees. Set `S` (scratch folder), `OLD` (the real project's path) and `TREES` (the folder of its worktrees), then run on the copy, never on the original: `sqlite3 "$S/record/factory.sqlite3" "UPDATE item SET json=replace(replace(json,'$TREES','$S/no-trees'),'$OLD','$S/orders'); UPDATE item SET json=json_set(json,'\$.paused',json('true')) WHERE kind='project'; UPDATE effect SET ended_ms=1 WHERE ended_ms IS NULL;"` and check it with `sqlite3 "$S/record/factory.sqlite3" "SELECT count(*) FROM item WHERE instr(json,'$OLD')>0 OR instr(json,'$TREES')>0; SELECT json_extract(json,'\$.paused') FROM item WHERE kind='project'; SELECT count(*) FROM effect WHERE ended_ms IS NULL;"`, which must print 0, 1 and 0. Don't open it with any other result. Nothing of its content may be printed, shown in a screenshot or copied into a report: counts only.**

**A. A copy of a real record.** The original is only read. Never print titles, messages or keys: counts only.

The record names the real worktrees and may have work under way. A running copy would work in them. So the copy is paused, its paths are changed and its project has no remote, all before the first start. **Don't press Resume in part A.**

1. Quit every OpenIDEA, also in the background. Check that nothing has the record open: `lsof <original data folder>/factory.sqlite3` prints nothing.
2. `S=<scratch folder>`; `git clone --no-hardlinks <project> "$S/orders"`; `git -C "$S/orders" remote remove origin`.
3. Copy `factory.sqlite3`, and `-wal` and `-shm` if they are there, to `$S/record/` with `cp`. From here on nobody touches the original.
4. The folder of a project is the 64-bit FNV-1a hash of its canonical path:
   `python3 -c 'import sys;h=0xcbf29ce484222325;[h:=((h^b)*0x100000001b3)&(2**64-1) for b in sys.argv[1].encode()];print(f"{h:016x}")' "$(realpath "$S/orders")"`
5. Prepare the copy with the two commands in the paragraph at the top. The second must print 0, 1 and 0.
6. Counts before:
   `SELECT kind,count(*) FROM item GROUP BY kind;`
   `SELECT sum(json_array_length(json,'$.comments')),sum(json_array_length(json,'$.links')),sum(json_extract(json,'$.card.pullRequest') IS NOT NULL),sum(json_extract(json,'$.card.ticket') IS NOT NULL) FROM item WHERE kind='task';`
   `SELECT json_extract(json,'$.card.state'),count(*) FROM item WHERE kind='task' GROUP BY 1;`
7. Build the debug app (`pnpm tauri dev`), take its identifier from `pnpm dev:status`, quit it. Put the three files into `~/Library/Application Support/<identifier>/factory/<hash>/`.
8. Start it and open `$S/orders`. Expected: the board, paused; the notice once; one Committer; every task opens; Health, limits, team, access and sources show; no Undo the Start. Worktrees are not there, because the paths were changed.
9. Quit and run the counts again on the new record and on `factory.format1.sqlite3`. The copy has the counts of step 6. The new record has at least as many of each kind, one more `member`, and the same comments, links, pull requests, tickets and states. More `message` rows are the factory's own notices.
10. Start again: no notice.

**B. Work that goes on**, with a made-up project:

1. `git worktree add <scratch>/previous 18f25e47b`, install, `pnpm tauri dev` there. Set up a factory on a small sample project.
2. Bring tasks to building (with a changed file nobody committed), testing, needs you, done, set aside. Quit while one is building.
3. Copy `factory/<hash>/` from that build's data folder to the one of the new build. The project's path is the same, so the hash is too.
4. Open the project in the new build. The task goes on in its worktree, the changed file is there, the first hand-over sorts it, commits that were pushed keep their ids, and the old question can be answered.
5. Going back: do the four steps above and open it with the previous build. Before step 3 of them, check that the previous build refuses the new record with its sentence and that the file's checksum stays the same.

Do B in the previous build and the new one in turn, never at the same time: both work in the same worktrees.

# Closers

Nothing was run for these either.

## 1. The note on a `pr-*` copy

For a copy without `refs/worktree/openidea/given` the note no longer says whose the commit is.

| The copy | What happens | Note | Test in `reviewing.rs` |
|---|---|---|---|
| Clean, its commit is one the record knows or in the history of one | Moved, or removed when the review is over | "It was made by the previous version and has no changes of yours." (once, when moved) | `a_copy_of_the_previous_version_moves_when_the_record_leads_to_its_commit`, `…_that_the_record_knows_is_removed` |
| Clean, only a branch has its commit | Moved, as before: nothing is lost | None | none |
| Clean, nothing leads to its commit, or it can't be read | Kept | "It was made by the previous version and what is in it can't be told apart from your work, so it was not moved to the newest push." / "It is kept because it was made by …" | `…_stays_when_nobody_can_tell_whose_its_commit_is` |
| Changed files | Kept | "It has changes of yours, …", as before | `changes_in_a_copy_of_the_previous_version_are_the_persons` |

"A commit of yours" is now only said when the factory noted what it put there. The sentences are in `hostSentences.ts` and `hostWords.test.ts` (package 22's files, narrow edits) and in `text/46.*`.

## 2. The copy can't be written

- **The page** is `src/features/factory/shared/Unread.tsx`, package 22's. Work shows it in place of the board (`board/Board.tsx:75`), and so do the Lead's window and the plan. It names the reason and has the button **Try Again**, a real button that the keyboard reaches. I changed only its test.
- **The sentence** is mine (`store.rs`, `keep_format_1`): "The factory can't go on, because a copy of its record has to be kept first and can't be written in {folder} ({why}). Nothing was changed, and the project's files open as usual." `{why}` is the system's own text. SQLite does not give the reason when it can't make a file, so the file is now made first and the system's error is shown. A full disk shows SQLite's "database or disk is full".
- **The record** stays format 1 with the same content, also after a second try, and works once the obstacle is gone: `without_room_for_the_copy_nothing_changes_and_the_next_try_works`.
- **The project** opens and its files can be read meanwhile: integration test `a_project_opens_although_its_factory_can_not_be_updated`. Opening a project never opens the factory; the callers outside the factory (runs, push check) go on without it or are off when there is no board.
- **The page's test**: `shared/Unread.test.tsx` (folder, reason, Try Again, Chinese). The Chinese part needs the fragments of 22 and 46.

## 3. Read only before, tested now

| What | Versioned? | Test |
|---|---|---|
| Keyboard shortcuts | No version. Overrides by action id in `settings.toml` | `src/features/factory/shortcuts.test.ts`: ids, default keys, own keys, removed keys, own keymap |
| Run selection | No version, except the name `temporary.v2` | `src/features/run/earlierSelection.test.ts`: selected, pinned, recent, groups, temporary, and ids `factory:<task>:<id>` |
| Settings | No version. `settings.rs` of `ide-core` and `ide-workspace` had no change of code since `18f25e47b` | `ide-workspace/src/settings.rs`: `settings_of_an_earlier_version_are_all_read_and_stay_when_one_changes` |
| Skills | In the record, format 1 | Two made-up skills in `at_work`; compared in `a_factory_with_every_kind_of_task_opens_with_all_of_it` and `nothing_that_was_stored_is_lost_in_reading_it` |
| Plan limits | In the record, format 1 | Two windows in `at_work`; the same two tests |

**Correction:** I had written that every old action id is still registered. `factory.setup.background` is not. It closed the setup tab, was hidden and had no key.

## 4. Members at work at the moment of the update

- **Paused factory:** each task keeps its member, folder and branch. Nobody starts until Resume. Test: `a_factory_with_every_kind_of_task_opens_with_all_of_it`.
- **Leases:** the holder and its generation stay. A start that was cut off is taken up as the same start, not made twice; its half hour runs again once the host has started the member. A member without a pending start gets one, with a new half hour.
- **Worktrees:** the stored folder and branch are used again as they are, with files nobody committed. A Tester's `check-*` copy is saved to `recovered/` if it has changes and brought to the candidate's commit.
- **Sessions are not continued.** The instructions of the members changed in this version, and `seated` (`runner.rs`) only continues a session that began with the same ones. The member gets a new session that is told the task, its saved step and its conversation. The old one is archived, not deleted. What an agent had only in its head since its last saved step is gone.
- **Tests:** `work_goes_on_and_a_question_from_before_can_be_answered` shows holder, generation, step, folder, branch, one start each, and the new session and lease after the host's answer. `a_restart_at_any_point_repeats_nothing` (integration, existing) shows a restart with real worktrees and sessions, but with this version's record. No automatic test has the previous version's session store; part B of the tester steps covers that.

## Edits of this round

- `crates/ide-host/src/factory/reviewing.rs` (02), `crates/ide-factory/src/store.rs` (`keep_format_1`), `store/upgrade_tests.rs`
- `crates/ide-host/tests/integration/factory.rs`, `crates/ide-workspace/src/settings.rs`: one test each
- `src/features/factory/shared/hostSentences.ts`, `hostWords.test.ts`, `Unread.test.tsx` (22)
- New: `src/features/factory/shortcuts.test.ts`, `src/features/run/earlierSelection.test.ts`
- `text/46.en.json`, `text/46.zh.json`: four more keys

Run in addition: `cargo test -p ide-workspace settings`, `cargo test -p ide-host factory::reviewing`, the integration test `factory`, and `pnpm vitest run src/features/factory/shortcuts.test.ts src/features/factory/shared src/features/run/earlierSelection.test.ts`.
