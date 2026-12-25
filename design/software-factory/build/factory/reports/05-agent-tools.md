# 05 agent-tools

Nothing was run: no build, no test, no formatter, no type check. The code was only re-read.

## Files changed (no new ones, no text fragment)
`crates/ide-host/src/factory/{tools,prompts,craft,permit,cli}.rs`

## Checklist
All lines are written. Where it is not word for word:
- **Order in `board_built`**: the check that every criterion names its test now runs before `committer::hand_over`, not after. It is quick, and the Committer takes minutes. Consequence: it looks at the files in the workspace, not at what the Committer took in. If the Committer leaves a named test out, nothing here notices.
- **Hook errors**: the contract gives no mark for them. Every error of `hand_over` is masked and cut to 4,000 characters (first line and the end stay). "Fix it and call board_built again." is added only when the FIRST LINE has the word "hook". See the request to 10.
- **`board_read`**: rules with their ids, proposals, suggestions and old overviews are printed for the Lead only. Others have the rules from their start, and a new wording is meant to reach them with the next task. Left-out files are printed for everybody: in the task, and on the board for tasks the Committer asks about.
- **Rules in a running session of the Lead**: they are not in the hash that starts a new session, because the Lead would lose its conversation each time. It gets the whole list again with the message that a rule changed.
- **Overview**: `OverviewWrite` already posts the one sentence under it, so the Lead is told not to write a second one. A mere question is answered with `board_note`.
- **Suggestion in Health**: the engine has no way to change its words (the canvas does that). The Lead proposes a rule instead.
- **Diffs**: masked are the diff of a question to the person, recorded diffs read with `board_proof`, and `factory decision show`. What an agent prints with `git diff` in its own shell can't be masked here.
- `exact()` also covers API flows (`flow_runs.rs` calls it).

## From 03 (hand-off)
`for_role` is printed for every role, the Lead included. Lessons it already says are left out of the task's lessons and of the Lead's list. Tests: `everyone_reads_every_rule_in_effect_and_no_other`, `a_rule_is_not_told_again_as_a_lesson`.

## Requests
- **10, `committer.rs`** (not on disk when this was written): signature as in the contract, called with `&cancel`. The first line of a hook's error must have the word "hook", for example `The project's pre-commit hook refused the commit:`, then its output. No other error may have that word in its first line. The old refusal "This session has no workspace of its own, so there is nothing to hand over." went away with `facts()`: `hand_over` must refuse when the worktree is the project's own folder.
- **08, `mod.rs`**: `pub(crate) mod committer;`. `tools.rs` does not compile before it.
- **Integrator**: `git::commit_all` has only tests as callers now, unless 10 uses it; clippy would call it dead code.

## Expected test changes
None in tests of others. `prompts.rs` tests need 03 and 06 (a Committer in the default team is not required).

## New host sentences (for 22)
None. All new text is read by agents only.

## Not checked
Compiling, clippy, all tests, and how a real agent follows the new instructions.

## Follow-up from 08: the commands the person confirmed at setup
- `tools.rs`: `board_check` without `command`, and the check in `board_built` that somebody can run the tests, take `ide_factory::files::commands(&root).tests` first and `checks::suite` only when there is none. `root` is the project's folder, because a workspace may not have the agreement.
- `board_read`, with and without `task`, ends with the confirmed build and test commands when there are any. A game shows only the build command: it is tested by its play tests, as before.
- `prompts.rs`: the Builder builds and tests with the commands `board_read` names, the Tester builds with that one, and `board_check` runs the test command. Only for one that is not named do they find the usual one.
- The commands are in `board_read` and not in the first prompt, because `prompts::role` and `prompts::work` get no project folder and `runner.rs` is 08's.
- Tests, not run: `the_commands_the_person_confirmed_come_first` (tools), `who_builds_and_who_tests_uses_the_commands_the_person_confirmed` (prompts).
- **Still open, 11 (`landing.rs`, `let line = checks::suite(&project);`)**: the merge still finds its test command by itself. Until that line is `ide_factory::files::commands(&root).tests.or_else(|| checks::suite(&project))` with the project's folder as `root`, a merge may run other tests than the Tester did.

## Seen on disk since: these requests above are settled
- 10: `committer.rs` is there. `told()` in it makes sure that only a hook's error has "hook" in its first line, and `hand_over` refuses a session without a workspace of its own.
- 08: `pub(crate) mod committer;` is in `mod.rs`.
- `git::commit_all` is `#[cfg(test)]` now, so clippy has nothing to say.

## Follow-up: no commit with a secret leaves by an agent's command
**Built, not compiled and not tested (nothing was run).** `permit::may_leave` in `permit.rs` asks `committer::may_leave` before a command that sends commits runs. A secret in a step commit refuses it with 10's sentence, also when the person granted the command. `tools.rs` calls it before `running.permit` in both places: a member's own shell and `board_check`.

**Different from 10's change C, and why**
- The look at Git is outside the factory's lock and on a blocking thread. In change C it ran inside `factory.read`.
- It comes before `running.permit`, so an access that is given once is not used up by a refused push.
- It looks at the member's `HEAD` always, and at every branch or commit the command names. Change C looked at `HEAD` only.
- The base is read from the project's folder, not from the worktree, where the member could change it.

**Covered**
- `git push` with any remote, refspec or option, `-C`, `-c`, `--all`, `--mirror`, `--tags`, `:`, patterns, and Git set up to push more (`push.default`, `push.followTags`, `remote.*.push`, `remote.*.mirror`). Where it can't be told which branches go, all refs are looked at.
- `git send-pack`, `http-push`, `send-email`, `svn dcommit`, `p4 submit`, `lfs push`, `subtree push`, pushes in `submodule foreach`, `rebase --exec` and `bisect run`, and aliases.
- `gh`/`glab`/`hub`/`tea`/`az`: opening a pull request, and `--push`. `jj` and `gt`: push and submit.
- In chains, `$(…)`, `sh -c`, `xargs`, `git-push`, `git.exe`, `$(which git) push`, and behind an unknown program that runs it (`watch git push`).

**Refused because it can't be looked at:** another repository than the project's (also a copy of it), a folder given by an unknown variable, `GIT_DIR`, a branch that doesn't exist, and a line that commits before it pushes. This holds also when the person granted exactly that line.

**Closed on the way:** `git-push`, `git.exe push`, `$(which git) push`, `hub push`, `jj git push`, `gt submit`, and `gh pr create` with a word like `status` in its title ran without any access before. They ask for one now.

**Not covered: `permit.rs` can't see it**
- A push inside a script, a package script, a Makefile or another program (`./release.sh`, `node -e …`). These run without an access, as before. The sandbox does not stop them today: see "Pushes `permit.rs` can't see" below.
- Tools of other MCP servers that the person granted.
- Commits of submodules sent by `--recurse-submodules`.
- A commit that something else makes between the look and the push. A line that commits and pushes itself is refused.
- What is on any remote already counts as sent (10's rule).

**May refuse too much:** a push of all branches is also refused for a secret on another task's branch. The sentence names that branch (see the next follow-up).

**Tests (not run), `permit.rs`:** `nothing_that_sends_commits_runs_while_a_step_holds_a_secret`, `a_push_of_another_branch_is_looked_at_too`, `a_push_that_cannot_be_looked_at_is_refused`, `a_program_that_sends_commits_needs_the_persons_word`. They call the guard on real repositories. The two calls in `tools.rs` have no test of their own: that needs a running agent session (08).

**New sentence, read by agents only:** "The factory can't see which commits this would send, so it can't look for secrets in them. Nothing was sent. Commit first, then send in a call of its own, from your workspace and with the folder and the branch written out."

## Follow-up: the refusal names the branch
- The member's own `HEAD` is looked at first and keeps 10's sentence ("on this branch"). For any other branch, tag or commit `permit.rs` (`holds_nothing`, `elsewhere`) says: "An earlier commit on the branch factory/2 holds a secret in src/order.ts, line 1. Nothing was pushed. Send only your own branch, or wait until the work on the branch factory/2 is handed over again without the secret." The value is never in it, and the sentence goes through `secrets::mask`.
- For `--all`, `--mirror`, `--tags` and the like, the refs are looked at one by one only after the look at all of them has refused. The first that holds a secret is named, not every one.
- **10:** `elsewhere` takes the place out of the text of `committer::may_leave`, between " holds a secret in " and ". Nothing was ". If that wording changes, the refusal stays but names no branch, and the test fails.
- Test, not run: `a_refused_push_names_the_branch_that_holds_the_secret`.

## Pushes `permit.rs` can't see: what stops them today
Found by reading the code. No push was tried.

**Yes, a script a member runs can reach the remote with the person's credentials, in the cases below.** `permit.rs` lets `./release.sh` or `npm run x` run without an access, and nothing after it looks for a push.

**How a member's shell runs**
- The whole agent process runs in the sandbox, and its shell inherits it: `ide-agent/src/native/claude/mod.rs` `launch` for Claude, `ide-agent/src/lib.rs` (`spec.driver == Driver::Acp`) for ACP agents. The rules come from `confine::member`. Checks and commit hooks run through `checks::run` with `confine::check` or `confine::member`.
- **Network: open.** `ide-core/src/sandbox.rs` says so at its top. The macOS profile starts with `(allow default)`, and `bwrap` gets no `--unshare-net`.
- **Codex is not in our sandbox.** `lib.rs` leaves it to its own, `workspaceWrite` without a network setting (`codex/translate.rs` `sandbox_policy`). I take that as no network. A command it asks to run outside goes to `permit.rs`, which lets a script pass.
- **No sandbox at all** (`confine::missing`): Windows, Linux without `bwrap`, Swift and Xcode projects on macOS, and `OPENIDEA_FACTORY_SANDBOX=off`.

**Which credentials it reaches**

| Credential | In the sandbox | Where |
| --- | --- | --- |
| SSH key files, `~/.git-credentials`, `~/.netrc`, `~/.config/gh` | closed | `confine.rs` `SECRETS` |
| SSH agent | closed only for the socket in the app's own environment. One that the login shell or `.envrc` sets reaches the member and is not hidden | `confine.rs` `common` reads `std::env`; `process.rs` `host_env` adds the others |
| macOS keychain through Git's credential helper | **open**: `Library/Keychains` is in `AGENTS`, because agents keep their sign-in there, and the keychain service is not denied | `confine.rs` `AGENTS`, `sandbox.rs` `profile` |
| Linux keyring over D-Bus | **open**: only the files are hidden | `confine.rs` `SECRETS` |
| `GH_TOKEN` of the project's chosen GitHub account, and tokens from the login shell or `.envrc` | **open**: they are in the environment | `project_env.rs` `rebuild`, `process.rs` `host_env` |
| A token written in the remote's address | **open**: `.git/config` can be read | `confine.rs` `checkout` |

- `Running::build_env` (`runner.rs`) takes nothing away. It adds core limits and `maintenance.auto=false`.
- So an SSH remote is mostly closed in the sandbox, and an HTTPS remote with a stored sign-in is open. Without the sandbox everything is open.
- A push still works although the project's `.git` can't be written: only the note of what was pushed (`refs/remotes`) fails.

## Proposal: members hold no push credentials, the factory pushes
**Not taken.** The orchestrator decided otherwise; see "Pushing is closed through Git's settings" at the end. Kept only as a record.

Not built: only step 3 is in my files, and alone it changes nothing. A running agent's environment can't be changed for one command, so credentials can't be handed out after a grant. The factory has to do the granted push itself.

**1. Take the credentials out of the environment.** `resources.rs`, new, used by `Running::build_env` (`runner.rs`, 08) in place of its `GIT_CONFIG_*` block, and by `checks::run` (`checks.rs`) with `cmd.envs(…)` before `prepare`, because checks and hooks don't get `build_env`:

```rust
/// Takes the person's sign-ins from what a member runs: Git asks no helper and nobody, and `gh` gets a token that opens nothing.
pub fn withheld() -> Vec<(String, String)> {
    let set = ide_core::process::host_var_os("GIT_CONFIG_COUNT");
    let from: usize = set.and_then(|n| n.to_str()?.parse().ok()).unwrap_or(0);
    // An empty helper drops those named before it, also the ones for one address.
    let config = [("maintenance.auto", "false"), ("credential.helper", "")];
    let mut env = vec![("GIT_CONFIG_COUNT".to_owned(), (from + config.len()).to_string())];
    for (n, (key, value)) in config.into_iter().enumerate() {
        env.push((format!("GIT_CONFIG_KEY_{}", from + n), key.to_owned()));
        env.push((format!("GIT_CONFIG_VALUE_{}", from + n), value.to_owned()));
    }
    let closed = [("GIT_TERMINAL_PROMPT", "0"), ("GIT_ASKPASS", "false"), ("SSH_ASKPASS", "false"), ("SSH_AUTH_SOCK", "")];
    let tokens = ["GH_TOKEN", "GITHUB_TOKEN", "GH_ENTERPRISE_TOKEN", "GITLAB_TOKEN", "AZURE_DEVOPS_EXT_PAT"];
    env.extend(closed.into_iter().chain(tokens.map(|name| (name, "withheld"))).map(|(k, v)| (k.to_owned(), v.to_owned())));
    env
}
```

This works on every system and stops every script that simply pushes. A script that clears its environment gets past it, so step 2 is needed too. Check a Copilot member: it may sign in with one of these tokens.

**2. Close the way back in the sandbox.**
- `ide-core/src/sandbox.rs`: a rule `NeverRun(PathBuf)`. macOS: `(deny process-exec (literal …))` and `(deny file-read-data (literal …))`, so that it can't be copied either. Linux: `--ro-bind /dev/null <path>`.
- `confine.rs` `common`: `NeverRun` for each `git-credential-*` in `git --exec-path` and on the search path, and for `gh`. Hide the socket of `ide_core::process::host_var_os("SSH_AUTH_SOCK")` too, not only the one of `std::env`. On Linux hide the socket of `DBUS_SESSION_BUS_ADDRESS`.
- `/usr/bin/security` has to stay: Claude Code may read its own sign-in with it. Whether macOS then asks the person before it gives out Git's password has to be tried.
- Tests in `confine.rs`: a script that pushes, and one that runs `env -u GIT_CONFIG_COUNT git credential fill`, get nothing.

**3. The factory carries out a granted push.** `tools.rs` (05): `board_push { task, branch }`. It needs a live access for the push, asks `committer::may_leave` for the exact commit, and calls `review::push` with that commit. That also closes the time between the look and the push. The Builder's text then names this tool. I build it when steps 1 and 2 are decided.

**Owners:** `runner.rs` 08, `resources.rs` 04, `checks.rs` 07, `tools.rs` 05 (me). No brief has `confine.rs` or `ide-core/src/sandbox.rs`: the coordinator has to name someone.

**What it costs:** a member can no longer fetch private repositories or private packages that use these sign-ins. That changes what works today, so the person should decide it.

**What stays open:** a token in the remote's address or in a file of the project, other keys in the environment, and `security` as said above. Without a sandbox only step 1 holds. Only a network that lets members reach named hosts alone would close all of it, and that is a much larger change.

## Pushing is closed through Git's settings, and the factory pushes
The orchestrator's decision, built in my files. **Nothing was compiled or run. It has no effect until 08 and 07 add the two lines below.**

### What I built
- `permit::without_push(dir, env) -> Vec<(String, String)>`: reads the remotes of the repository and returns `GIT_CONFIG_COUNT`, `GIT_CONFIG_KEY_n` and `GIT_CONFIG_VALUE_n`. They come after settings that are there already. A push fails with Git's own error, which names `openidea-factory-no-push`.
- A granted push is done **by the factory**, with the new tool `board_push { command }`. This is the smaller and safer way: a running agent's environment can't be changed for one command, and a shell without the block could push more than what was looked at.
- `board_push` takes only `git push [-u] <remote> <branch>[:<name there>]`. It needs the access for exactly that command, asks `committer::may_leave` for the branch's commit, and pushes that commit by its id. A commit made meanwhile stays here. `-u` is accepted and sets no upstream.
- The same command in a shell is refused with "call board_push", before an access given once is used up. The Builder's rules in `prompts.rs` say it too.
- No longer possible for a member, also with access: force, tags, deleting a branch, several branches in one push, `subtree push`, `lfs push`. The person does those.

### Lines for the others
- **08, `runner.rs`, `Running::build_env`**, directly before the last `env`: `env.extend(super::permit::without_push(&self.places.root, &env));`
  The count is then in the list twice, and `seat_member` keeps the last. It starts one short Git process, although `FactorySeats::env` says "Doesn't block". It is called once for each start of an agent.
- **07, `checks.rs`, `run`**, directly before `ide_core::process::prepare(&mut cmd);`: `cmd.envs(super::permit::without_push(dir, &[]));`
  This covers `board_check`, the tests before a merge, the commands tried at setup, and the commit hooks, because all go through `checks::run`.
- **04, `resources.rs`**: nothing. Its `build_env` only makes the list that `Running::build_env` starts from.
- **`process.rs` `host_env`**: must stay as it is. It is also used for the person's own terminals and the factory's own pushes.
- A command that the app runs for a member's shell keeps the variables (`agent_exec.rs`, `forwarded_env`).

### What I relied on
Read in Git's documentation (`config/url.txt`, `config/remote.txt` of 2.46) and in `remote.c` of 2.31, 2.45 and 2.46. Not tried.
- Settings from the environment are read like those of a file, after them. Git has this from 2.31 on.
- `pushInsteadOf` changes the address for pushing only, also for an address written in the command. It goes by how the address begins. The longest rule wins, and of two as long the first.
- **It is ignored for a remote with a `pushurl`**, as the decision says. But setting `remote.<name>.pushurl` as well does not stop such a remote: a push goes to **all** its push addresses, so the real one would still get it. Only from 2.46 on does an empty value take back the earlier ones.
- So for a `pushurl` I use `url.<blocked>.insteadOf = <that address>`, which Git applies to push addresses in every version. Fetching is untouched, because the remote fetches from its other address.
- By name (an empty `pushurl`, then the blocked one) only where the address can't be used: it is also what is fetched from, it holds a sign-in, or a rule of the person would win.
- Going by address and not by name lets a project's tests push to repositories they make themselves.
- An address with a sign-in is not repeated in the variables. `https://` as a whole is closed for pushing there instead.

### What still gets through
- A script that clears its environment, or sets Git's settings itself (`git -c remote.origin.pushurl=…`).
- Another spelling of the address than the project's own (SSH in place of HTTPS), unless the project's address holds a sign-in and `https://` as a whole is closed.
- `git send-pack` and `git http-push` with an address: they don't use these rules. Seen by `permit.rs` in a command, not in a script.
- Programs that don't use the `git` program: a library, or the website's interface with a token.
- A push from inside a submodule, when Git starts it: Git takes these variables away there.
- A remote whose push address is the same as its fetch address, or holds a sign-in, with Git before 2.46. Everything with Git before 2.31.
- A remote added after the agent has started, until its next start.
- A token in the remote's address does not open a push by itself: the block is about the address. But a program that reads the token can use it without Git.
- **Without a sandbox it is no different here**: the block works the same on every platform, and so do these gaps.

It stops scripts that push as part of their work. It does not stop a program that wants to get around it.

### Tests (not run), `permit.rs`
- `a_script_cannot_push_and_can_fetch`: a script by name, with `--all` and by address; fetch, `ls-remote` and clone work; the same script without the settings pushes.
- `a_remote_with_an_address_of_its_own_for_pushing_is_closed_too`: a separate address, and the same address twice (that part only with Git 2.46 or later).
- `a_rule_of_the_person_for_pushing_does_not_open_it`, `the_settings_join_those_that_are_there_and_repeat_no_sign_in`.
- `the_factory_carries_out_a_plain_push_only`, `a_checked_push_goes_out_from_the_factory`: real repositories; a commit made after the look is not sent.
- **No test:** `board_push` as a whole (access, look, push) and the two lines above. 08 has the runner's tests: a check that runs a script with `git push` must fail and leave the remote as it was.

### New sentences, read by agents only
- "You have access for this push, and nothing it sends holds a secret. A shell can't push here: call board_push with the same command, and the factory carries it out."
- "The factory carries out only `git push <remote> <branch>` or `git push <remote> <branch>:<name there>`, without force and with nothing else in the line. Ask for access to exactly that command."
- "The project has no remote {name}." · "{name} is not a branch here." · "The factory pushes branches only." · "Pushed {branch} at {commit} to {remote} as {name}."

## Gap round

Nothing was run: no build, no test, no format.

- **B1: closed.** `crates/ide-host/src/factory/tools.rs`: after the Committer has made the commits and before the hand-over is recorded, `tests_committed` looks for the file of each `tests[].test` in the tree of `facts.commit`, from the project's folder and from the top of the repository. One that is missing is refused with the check, the file and the reason from the sheet. As before for `tested`, this is for Builders, and not for tasks that only find things. Test: `a_test_that_is_in_no_commit_is_refused_by_name` (left out: refused by name; committed: passes; with `why`: passes; also a line number, a test name, an absolute path, a folder, another spelling). It tests `in_commit` on a real repository, not `board_built` as a whole.
- **B7: closed.** `tools.rs`, test `a_granted_push_goes_out_and_never_with_a_secret`, through `call(…, "board_push", …)` with a real session, a workspace and a bare remote: without access nothing goes out; with access the branch arrives at its commit; with a secret in one commit that the next takes out again it is refused by file and line, without the value, and the remote is unchanged.

### For the integrator
- Run both: `cargo nextest run -p ide-host a_test_that_is_in_no_commit a_granted_push_goes_out`. The B7 test creates an idle session of the agent `claude`; by the code this starts no agent and needs none installed, but it was not tried.
- When B1 refuses, the commits are already made on the task's branch. The next `board_built` sorts again.
- `tools.rs` also has changes in the working tree that are not mine (`answerProposal` taken out, the look back's proposals in `record`). One of those lines is 134 characters long; the formatter will not break it by itself inside the text.

### For the translation table
Read by the agent. The person can see it only as the answer of a tool in the agent's conversation.
- "The commits don't have the test of: {check} ({file}: {reason}); … . Nothing was handed over, because the Tester gets only what is committed. Change what keeps the file out, or ask with board_ask to have it taken in, and call board_built again. If the project can't have the test, give `why` instead of `test`."
- The reason when the sheet has none: "{file}: Git ignores it, or knows it by another name".

### For package 22
- The same refusal, if the agent's conversation shows answers of tools in words.

### For the docs
- Nothing.
