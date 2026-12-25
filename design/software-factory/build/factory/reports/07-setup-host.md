# 07 setup-host

Nothing was run: no build, test, formatter or clippy. Everything below is written and re-read only.

## Files

All under `crates/ide-host/src/factory/`.

- Changed: `checks.rs`, `discovery.rs`, `discovery/{files,history,trackers,quipu,tests}.rs`.
- New: `discovery/{look,trying,talk,repository}.rs`.
- Not changed: `discovery/sessions.rs` (nothing was needed).

## What it does

- **Quick look** (`look::look`): four parts beside each other, 1.8 s each at most. Asks no tracker. `look::forget` stops everything, waits up to 10 s, removes only `setup.json`.
- **Reading** in the order of the brief, with `progress`/`share` in memory. Stop saves `stopped`. The agent that names the cards runs beside build and tests.
- **Copy of main** (`trying`): `<worktrees>/setup-main`, one at a time, removed at the end and at Stop. A note `setup-copy` in the factory's private folder (process number) lets the next app remove a copy that was left.
- **One detector** for commands in `checks.rs` (`test_command`, `build_command`, `suite` as before), and `failing` for .NET, Jest, Vitest, Cargo.
- **Talk** (`talk`): the program's own lines, and answers of an agent without tools. Each edit goes through `Review::edit` on its own.
- **Repository** (`repository`): own index until the commit is there; takes back `.git` and `.gitignore` when it fails.
- Hand-offs of 06: `mine`/`assignee` filled for all three trackers; team cards only after `ended` (reading and stopped false, then `conclude`); `Review::accept`; facts filled through `facts.rs`. Each has a test.

## Not as the brief says, and why

- **trx**: only the console output is read. The detected command writes no trx file.
- **.NET install command**: `dotnet-install --channel 9.0` (canvas) only when that program is on the search path. Otherwise Microsoft's script (`curl … dot.net/v1/dotnet-install.sh | bash`, PowerShell on Windows), because the canvas command would not be found. The script installs into `~/.dotnet`, which is searched now (follow-up 2).
- **"Planned as #1. I am writing its checks."** (canvas) is "I write its checks once you start.": nobody writes them before the start.
- **A command in an agent's edit** is taken only when it stands word for word in the person's message. Limits, team, delegation, protected paths and sources can't be changed by the talk.
- **"Signed in"** means a credential is on this computer, not that it still counts. The keychain entry of `az devops login` is not read, because macOS would ask the person. A look can therefore say "not signed in" for somebody who has only that one.
- **First commit**: the quick look counts by name only. The list also looks into files (up to 1 MB), so it can have fewer. The `.gitignore` that is written is part of the commit and not in either.
- Jira priority: the board's mirror has none, so cards from Jira have the normal one. GitHub cards have no column.
- Pictures at 1100 and 900 were not opened (layout only, nothing for the host).

## For the integrator

- Run `cargo fmt --all` first: some lines are longer than 120.
- Expected test change: a `package.json` test is now `npm test` (was `npm run test`); done in `discovery/tests.rs`.
- Two tests need `sh` and are `#[cfg(unix)]`; they run a real build of `echo`/`sleep` in the sandbox.
- `Discovery::current` and `factory_setup` now also answer an accepted review.
- `trackers::jira` takes the root and the ticket keys the project names, `azure` the root; `Read::Tickets` has `total`.
- Where Jira is read from: follow-up 1 below.
- Check by hand: a look on a large repository stays under 2 s; Stop during a real `dotnet build`; a real answer of Claude Code to `factory_setup_ask`.

## Requests to other packages

- **08**: `Discovery::taken_back(&paths)` is there with the signature `undo_start.rs` calls. It opens the review again.
- **Setup page**: test `acceptedMs == null` for "setup is open". `agent: null` in the look means it was not found out in time. `lead:doing` and an empty line with `pending` are typing lines. The question is the line with `question: "first"`; once answered it has no question and no options.

## New host sentences (22)

`{}` is a value.

Progress: `Branches and worktrees` · `Build files, documents and skills` · `Issues and pull requests on GitHub` · `Pull requests in Azure DevOps` · `Jira tickets` · `Jira tickets, {} of {}` · `Conversations with agents` · `Conversations with agents, {} of {}` · `Finished work` · `Finished work, {} commits` (`1 commit`) · `Building a copy of {}` · `Running the tests in the copy` · `Writing the plan`

Lead, typing: `I am looking at the branches and worktrees` · `I am reading how it is built and what you agreed on` · `I am reading the open pull requests` · `I am reading the tickets` · `I am reading earlier conversations with agents` · `I am reading what is finished` · `I am building a copy of {}` · `I am running the tests and writing the plan`

Lead, lines: `I am reading {}. What is under way comes onto the board as I find it, and it stays yours.` · `I stopped. What I read is kept.` · `{} is built with {}.` · `It is built with {}.` · `I read {}.` · ` Its {} tests pass.` · ` Its 1 test passes.` · ` Its tests pass.` · ` I found no tests.` · ` I found no ticket, branch or list that says what is next.` · `{} is missing here, so I could not build it. You can start, but nothing counts as checked until it is installed.` · `{} is missing here, so I could not run the tests. You can start, but nothing counts as checked until it is installed.` · `{} does not build today. You can start, but nothing counts as checked until it does.` · `I would start with {}.` · ` They are small, clear and nobody else has them.` · ` It is small, clear and nobody else has it.` · ` {} tests fail today, so they come first.` · ` 1 test fails today, so it comes first.` · ` Tests fail today, so they come first.` · `Dashed cards stay with whoever has them. Hand me one, click what I got wrong, or tell me here.` · `Planned as #{}. I write its checks once you start.` · `It is in the plan. I write its checks once you start.`

Lead, answers: `{} is in the plan.` · `The team leaves {} alone.` · `{} comes first.` · `{} and {} are one card now.` · `"{}" is taken off {}.` · `The build command is now {}.` · `The test command is now {}.` · `The team follows {}.` · `The team no longer follows {}.` · `{} is off the board.` · `{} is back on the board.` · `{} is changed.` · `I could not change this: {}.` · `I changed nothing.` · `I stopped.` · `I can't answer now: {}.`

Build and tests: `The build fails, so the tests were not run.` · `It was stopped after {} minutes.` · `It ended without a result.` · `This computer has no .NET SDK.` · `global.json asks for .NET {}, and this computer has {}.` · `The project is made for .NET {}, and this computer has {}.` · `The tests run on .NET {}, and this computer does not have it.` · `{} could not be started` · `{}, not {}` · `{} is not {}`

First commit, why not: `Made by a build` · `It may hold secrets` · `Something in it looks like a password or a key` · `A repository of its own`

Errors: `The project was not read yet` · `The project has no commit yet, so there is nothing to copy` · `Write the command first` · `The factory has started already` · `The reading is still being stopped. Try again in a moment` · `Write what you want to say` · `That is longer than {} characters. Say it in fewer words` · `The Lead can't answer: Claude Code is not installed here. You can still change the plan on the board` · `The team can only follow what is in the project` · `{} is not a text file and not a folder` · `Write a message for the first commit` · `Choose at least one file` · `The project has a commit already` · `There is a .git here that is no repository. Look at it first` · `{} is a repository of its own, so it can't be part of this one` · `{} is not there any more. Choose the files again` · `There are more than {} files here. Leave out what is no source with a .gitignore first`

Source detail: `No Jira site is set for this project` · `No commit or session names a Jira ticket, so there is nothing to look up` (both existed before)

# Follow-ups

Written and re-read only. Nothing was run.

## 1. Jira at setup

Where the site comes from, step by step:

1. **Quick look** (`look.rs`): the workflow file. Otherwise the person's saved site, when the newest 200 commits or a branch name a Jira ticket.
2. **Reading** (`trackers::jira`, through `ops::jira::site_for`): `[jira] base_url` of `.openidea/workflow.toml` wins. Otherwise the first site a token is saved for in Settings. Neither: `No Jira site is set for this project`.
   - Workflow file: `mirror::read`, as the board does.
   - Saved site: the board's two lists (assigned to me, followed by me), kept only for the Jira projects that commits, branches, pull requests or conversations name. This limit was there before: a saved site has the tickets of all the person's work. When only the conversations name a ticket, Jira is read after them, without a line of its own in the progress.
3. **Cards**: each keeps its ticket's address in `sources[].url`.
4. **Review** (`Open::change`): when a card has a Jira ticket and the workflow file names no site, `.openidea/workflow.toml` is among the files the start writes, with `version`, `[jira] base_url` and `project` (the key most tickets have). The person sees it before the start.
5. **Accept**: `Factory::activate` writes it when no such file is there. When one is there without `[jira]`, `discovery::finish_site` adds the table below the person's text. What will be written is noted first (follow-up 5). A file that names a site, or that can't be read, is not touched. If adding fails, the factory still starts and the log says so.
6. **Board** (`runner::mirror_jira`, `mirror::read`): reads `[jira]` of that file. The token is found under the same address.

Good to know:

- **A project where nothing names a ticket reads no Jira**, even with a saved site. The source says `No commit or session names a Jira ticket, so there is nothing to look up`. This is narrower than "site in settings, so tickets are read". Without the limit, a private project would get tickets that belong to other work, and that site's address in a file of the repository.
- After the start the board shows the person's tickets of **all** Jira projects on that site, as it does today for any workflow file. The setup shows only the project's.
- Any workflow file also turns on the ticket and stage parts of sessions (`workflowEnabled`). A project that had none gets them with the start.
- With several saved sites the first one counts, as everywhere in `ops/jira.rs`.
- The file is not committed and git shows it as new. `landing.rs` `OWN` does not cover it, so `OwnFiles::KeptOut` does not hide it.

Tests: `without_a_workflow_file_the_tickets_come_from_the_persons_own_site` (a small server on this computer), `the_workflow_files_site_wins_over_the_persons_own` (also covers "neither"; a saved site is always https, so this one checks which site is chosen and does not read from it), `the_start_leaves_the_tickets_site_where_the_board_reads_it`, `what_was_read_names_the_projects_tickets`, `a_branch_names_its_ticket`, `the_project_most_tickets_are_in_is_the_projects_own`, and more in `a_project_names_its_trackers`. No test runs the whole of `accept`.

Found on the way and fixed: `setup::refs` does not find `CRT-815` in `feature/CRT-815-allergens`, so Azure DevOps pull requests lost the ticket in their branch name. `trackers::branch_keys` finds it.

Still missing in files that are not mine:

- **08**: undoing the start takes the site out again now.
- **`mirror.rs`**: done in the gap round (B10); nothing is left to do.

## 2. `.dotnet`

`crates/ide-core/src/tool_path.rs`: `.dotnet` is in `USER_DIRS`, before `.dotnet/tools`, with its assertion in `search_dirs_put_the_process_path_first_and_shims_after_real_tools`.

## 3. `REPAIR`

`pub(crate)` could not work: `talk.rs` is in another crate (`ide-host`) and `mod board` is private. So `REPAIR` is `pub` in `setup/board.rs`, and **`crates/ide-factory/src/setup.rs` got one line that was not assigned**: `pub use board::REPAIR;`. `talk.rs` imports it and no longer repeats the text.

## 4. The setup's trial copy is saved before it goes (from 08)

- `trying.rs` calls `saved::keep` before every removal: at the end of a run, at Stop, for a copy an app left behind, and before a new copy is made over one that is still there. The note `setup-copy` now also holds the copy's commit, so a copy whose branch was rewritten can still go.
- When saving fails, the copy and its note stay and the next start tries again. A build or test run then does not begin; the plan shows `{folder} stays as it is, because it could not be saved: {why}` (08's sentence).
- Only the log says that something was saved, as for 08's `check-*` copies: the program can't tell a person's file from one a build left. So files a build leaves that Git does not ignore also land in `recovered/` (the same content once).
- Files Git ignores are not saved, as in 08.
- Tests: `what_somebody_wrote_into_the_copy_is_saved_before_it_goes`, `a_copy_that_cant_be_saved_is_not_built_over`.

## 5. The Jira site: noted first, written second (from 08)

08's report had no "For package 07" when I looked, so this uses its `made.json` shape, `site: { before, text }`. All in `discovery.rs::activated`, which `accept` calls:

1. `trackers::site_change` reads the file and says what it holds and what it will hold.
2. `note_site` puts that into `made.json`, before the factory is started. If this fails, nothing is started.
3. `Factory::activate` writes a new file; `finish_site` adds to one that is there, only while it still holds exactly `before` (follow-up 6).

- **Stop between the steps:** the file is still as noted under `before`, so an undo changes nothing in it. A stop right after the file: the undo takes out exactly what was written.
- **After such a stop** a new file is still written when the factory opens again. An addition to a file of the person's is made up for too: follow-up 6.
- A refused start (a factory is there already) puts `made.json` back as it was.
- Tests: `a_stop_between_the_note_and_the_file_leaves_nothing_to_undo`, `the_start_leaves_the_tickets_site_where_the_board_reads_it` (now with the real `Factory::activate`), `a_workflow_file_that_names_a_site_or_cant_be_read_is_left_alone`.

08 has changed its side: `made::begin` keeps the note and `mod.rs` no longer notes the site again.

## 6. The next open finishes a cut-off start

08 has added the call: `FactoryService::open` and `turn_on` in `mod.rs` run `discovery::finish_site` before `adopt`.

What `discovery.rs::finish_site` does, right after the start and at each open:

- **Nothing waits:** it returns at once. `note_site` leaves an empty file `site-waits` in the factory's private folder, and it goes when the site is dealt with. `made.json` alone is not enough: a person who takes the site out by hand has exactly the `before` text again, and the site would come back at every open.
- **The file holds exactly `before`:** the site is written, then the mark goes. The note is already there, so an undo takes it out.
- **The file names a site by now:** nothing is written or said.
- **The file changed otherwise:** it stays. The factory says so once in the talk with the Lead, with the lines to add (and `version = 1` when the file is gone).
- **Reading or writing fails:** only the log says so, and the next open tries again.
- A process that only follows the factory (the command line beside the app) leaves it alone.

New host sentence (22), `{}` is the path, then the lines to add: `The Jira site was not added to {}, because the file changed before that was done. Until it is there, the board reads no tickets from Jira. Add this at the end of the file:`

Tests: `the_next_open_writes_the_site_a_cut_off_start_noted` (also: taken out by hand, it does not come back), `a_workflow_file_that_changed_since_the_note_stays_and_it_is_said_once` (also: a site the person named meanwhile). Both open a real `Factory` again after a cut-off start.

## 7. No check can push (from 05)

- `checks.rs`, `run`: `cmd.envs(super::permit::without_push(dir, &[]));` directly before `prepare`, as 05 wrote it. It covers everything that goes through `checks::run`: `board_check`, the tests before a merge, the commands tried at setup and the commit hooks. Each run starts one more short Git process.
- What still gets through is listed at the end of 05's report.
- Test: `a_check_can_fetch_and_not_push`. By remote name, through a script and by address the push fails and the remote is unchanged; `git fetch` brings the new commit.

## 8. Everything an undo needs is noted before the start (from 08)

- `discovery.rs::note_start` runs `note_site` and then `made::begin`, before `Factory::activate`. `accept` passes the places from `mod.rs::places_of`, so both sides mean the same folder.
- If noting fails, nothing is started. Before, a failed `begin` was only logged. A start that is refused because a factory is there puts the whole list back.
- Test: `a_stop_right_after_the_record_keeps_every_note_of_the_start`: design book, folder of the copies and site, each when it was not there before and when it was. It looks at the notes; the undo itself is not run.

08 has removed the second `made::begin` from `FactoryService::activate`.

## 9. The folder made for the trial copy goes with it

- `trying.rs`: when `<project>.worktrees` is missing, the note `setup-copy` says so before the folder is made. Once the copy is gone, the folder goes too, only when it is empty (`remove_dir`). One that was there before stays, also when empty. This holds for a copy an app left behind as well.
- `discovery.rs`, `accept`: it now waits for a trial copy that is just being stopped, up to 10 seconds, and no new one begins during the start. Otherwise the start would look while the folder is still there. If it takes longer, the start goes on: an undo then keeps the folder without naming it, as before.
- A file such as `.DS_Store` in the folder counts as something in it, so the folder stays.
- A folder left empty by an earlier version has no such note and stays.
- Tests: `the_folder_made_for_the_copy_goes_with_it_and_the_start_notes_its_own`, `the_folder_of_the_copy_stays_when_anything_is_in_it`. The wait in `accept` has no test: it needs a whole host.

# Gap round

Written against `e01d7066d` plus what others had on disk. **Nothing was compiled and no test was run** (no cargo in this round), so every test named here still has to pass for the first time.

- **B2, host half: closed.** `Discovery::start` refuses a `host` that is not this machine's name before it looks at the review. This machine's own name, an empty one and `None` go on as before. Test: `a_setup_for_another_machine_is_refused_and_the_kept_one_stays` (with and without an idea; the review in memory and its file are unchanged).
- **F1: closed.** `read_again` also puts back everything that was skipped and not left out by the person, and GitHub, Jira and Azure DevOps when their last reading is older than `FRESH_MS`. Conversations and an agent's answer that are there stay. A project another tool runs is left as it is. Tests: `a_review_that_was_left_reads_the_project_again_but_not_what_was_left_out` (extended), `what_could_not_be_used_is_read_once_it_is_there`.
- **F2: closed.** `cancel` sets `reading: false` and `stopped: true` at once. A `start` while a reading is being stopped waits for its end, at most 10 seconds, then begins. Beyond the row: two starts at once begin one reading, and a stop that comes after the last step leaves the whole plan and not "stopped". For an idea `stopped` stays false, as before. Tests: `a_reading_that_is_just_being_stopped_goes_on_when_asked`, `a_stop_that_came_too_late_leaves_a_whole_plan`.
- **F3, host half: closed.** `Discovery::accept` looks at Git again for a review without an idea and refuses before anything is stopped or written. Test: `nothing_starts_without_a_repository_or_a_first_commit` (project folder, private folder and review are unchanged).
- **B9: closed.** `tests/integration/factory.rs`, `undoing_the_start_leaves_the_project_as_it_was` is extended: beside the team's card the review has the person's ticket CRT-733 with its site. After `factory_activate` the card is theirs, the site is in `workflow.toml`, and the undo takes the file out. A workflow file that was there before is covered by the tests in `made.rs` and `discovery/tests.rs`, not here.
- **B10: closed.** `ASSIGNED` and `FOLLOWING` are `pub(super)` in `mirror.rs`; the copies in `trackers.rs` are gone. Beyond the row, also the limit (`MOST`) and the function that turns an issue into a ticket (`mirror::ticket`, its workflow is now optional), which were doubled too. No new test: those of both files cover it.
- **A build that does not stop: a fault, found by reading and fixed.** The start noted the folder `<project>.worktrees` as there before, although the setup's copy had made it, so an undo would have left it. `note_start` now takes that folder over, and the late end of the copy no longer removes it. Tests: `a_build_that_does_not_stop_ends_later_and_changes_nothing_of_the_start` (over 10 seconds, since it waits out the real limit), `a_folder_the_start_took_over_stays_when_the_copy_goes`. The late result changes neither the review nor the record; it is only remembered as the test result of its commit, which is true.
- **F11, host half: closed.** `SetupLook.kept` is removed from `model.rs` and `look.rs`. Nothing should read it: the page asks `factory_kept` for a factory that is turned off, and an open review comes from `factory_setup`.
- **A stopped review cannot be accepted:** already in `acceptable` (package 06).

## What the integrator must do

- `pnpm gen:bindings`: `SetupLook` lost `kept`. The type check then fails until the field is gone in `src/features/factory/client.ts` (`noLook`: `kept: await call(commands.factoryKept())`). It is not my file. `sample/setupPlan.ts` and `page.test.tsx` have it out already.
- `cargo fmt --all`; I ran no formatter.
- Run `cargo nextest run -p ide-host discovery`, `cargo nextest run -p ide-host mirror`, and the integration test above.

## For the page coder (`src/features/factory/setup/`)

- B2: remove "Use another machine" and its dialog, or show the refusal in it.
- F2: `start` may take up to 10 seconds after a stop. Show that it waits, and the refusal when it takes longer.
- F3: the two sentences below arrive as the refusal of `factory_activate`.

## For the translation table

- `The factory lives where the project is. Open the project on {} to set it up there.` (`{}` is the name of the machine)
- `The project is not in Git yet. Create a repository first.`
- `Nothing is committed yet. Make the first commit first.`

`The reading is still being stopped. Try again in a moment` is in the table already; `start` can answer it now too.

## For the docs

- Read Again also reads what was not there before: a tracker that was connected, a repository or a first commit, an installed agent. What the person left out stays out.
- A factory is set up on the machine the project is on. For another machine, open the project there.
- A project needs a repository with one commit before the team can start. A new project from an idea gets both from the start.
