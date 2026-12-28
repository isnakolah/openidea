# Keep the computer awake

A setting that stops a Mac from going to sleep under running agents and long runs, if wanted also
with the lid closed.
Written without building or running anything; the checks are listed below.

## What was built

| Part | Where |
| --- | --- |
| The setting `general.keepAwake`: `never` (default), `whileWorking`, `always` | `crates/ide-core/src/settings.rs`, `src/features/settings/model/behaviorSchema.ts`, `src/platform/clientSettings.ts` |
| Its row: Appearance & Behavior › System Settings, under "Confirm before exiting the IDE" | `src/features/settings/pages/behavior.tsx` |
| The decision, the one hold at a time, the macOS assertion | new crate `crates/ide-keep-awake` |
| What this backend works on (`Host::work_in_progress`), and which events change it | `crates/ide-core/src/work.rs`, `crates/ide-host/src/work.rs` |
| The same question to a remote host: command `host_work` | `crates/ide-host/src/ops/host_metrics.rs`, `Connection::work` in `src-tauri/src/remote_dev.rs` |
| Glue: reads the setting and the work when something changes, releases on exit | `src-tauri/src/keep_awake.rs`, `state.rs`, `lib.rs` |
| "Also with the lid closed": the rule, the commands, reading the battery and the lid, the watchdog | `crates/ide-keep-awake/src/lid.rs` |
| Its checkbox and what the backend says of it: commands `keep_awake_status`, `keep_awake_set_lid`, event `KeepAwakeChanged` | `behavior.tsx`, `src/platform/keepAwake.ts`, `src-tauri/src/keep_awake.rs` |
| The status bar item (`app.keepAwake`) | `src/features/app/KeepAwakeStatus.tsx` |
| Guide | `docs/{en,zh}/reference/settings.mdx`, and the crate list in `docs/{en,zh}/contribute/architecture/crates.mdx` |

Nothing in the IDE kept the machine awake before. (`keep_awake_behind` in `src-tauri/src/macos.rs`
is about hidden web views, and `caffeinate` in the factory policy is only a command name.)

## What counts as running

| Kind | Signal | Told by |
| --- | --- | --- |
| Agents: chats, factory members, automations, chats without a project | status Starting or Running, or background tasks that outlive the turn (`AgentManager::is_working`), over every open project and the managers without a window | the agent managers' own task events, through an internal `__work__` subscriber |
| Runs and tests | `ProcessManager::has_live_runs` | `RunsChanged`, `RunExited`, `CheckoutActivity` |
| Debug sessions that are not suspended | `DebugManager::sessions` and `session_suspended` | `Debug` events (started, stopped, continued, ended) |
| Builds | a build record with a build under way | `BuildsChanged` |

Not counted: indexing, language servers, completion, downloads, clones, commands in a terminal.

## Decisions

- **In the backend, not in the windows.** The windows' own lists (`runningProcesses`,
  `runningAgentTasks`) miss work without a window, and macOS slows the pages of covered windows,
  which is the case this is for: the person left and the display is off.
- **An agent that waits for an answer does not count, nor does a suspended debug session.** Nothing
  gets on until the person is back. `has_live_work` counts them, so there is a separate `is_working`.
- **The hold lasts 30 seconds after the work.** Between two steps (one factory member ends, the next
  starts) nothing runs for a moment, and a computer idle for hours could go to sleep right then.
  Changing the setting to Never, and quitting, release at once.
- **Changes are followed; there is also one look a minute.** A checkout no window shows has its
  events muted, a remote host does not tell the desktop about its agents, and the battery is read
  then. There is no timer with Never, nor with Always on a computer without a battery.
- **Bursts of changes are read at most once a second**, and a change that asks for the same as
  before runs no program until the minute is over.
- **A remote host counts**, because the laptop is what sleeps. A server without `host_work` counts
  as doing nothing. Work of that server for other clients counts too.
- **A new crate.** `ide-host` also runs on servers, and no desktop crate (`ide-cli`, `ide-clipboard`,
  `ide-drag-out`, `ide-fonts`) is about power.
- **Not shown on Windows and Linux**, as "Switch only between windows on the current desktop" is.
  A new system needs: one file with a `System`, `SUPPORTED`, and the condition in `KeepAwakeOption`.
- **A program started from Run counts for as long as it runs**, a development server included. The
  guide says so below the `[general]` table, in both languages, with what does not count (an agent
  waiting for an answer, a command in the terminal). The help line in Settings stays short.
- **Read from the global settings only**, and stored on this computer from a remote window.

## The lid

An idle assertion does not stop the sleep of a closed lid. `pmset -a disablesleep 1` switches sleep
off for the whole system, and needs root.

- **The checkbox acts at once, not on Apply.** The password prompt belongs to the click, and the
  line that says why it stayed off would be gone with the window after OK. Cancel in Settings does
  not undo it. The box shows the setting and the installed rule together: settings copied from
  another Mac do not show it as on.
- **It can be turned off with Never chosen**, though not on. Otherwise the rule could stay behind.
- **What runs as root is a fixed text** with the user name (from `id -un`) as its one argument. The
  name is checked before, and again in the script. Beyond the asked pattern, `ALL` and a leading `-`
  are refused: `ALL` in a sudo rule is every user. The rule is written to a temporary file inside
  `/etc/sudoers.d` with a dot in its name, which sudo skips and only root can write, checked with
  `visudo -cf`, and moved.
- **Any program of the user can now run the three commands**, the agents included. They can switch
  sleep off and on and remove the rule, nothing else.
- **One rule file per computer.** A second user who turns it on replaces the rule of the first,
  whose option then does nothing until it is turned on again.
- **A closed laptop in use on a display is not put to sleep** when the work ends:
  `AppleClamshellCausesSleep` is No then. Without this, an agent that finishes would put the
  computer to sleep under the hands of the person.
- **A restart of the app does not put a closed laptop to sleep**: the new process takes over.
- **The charge can't be read**: the lid is not held, the idle hold is.
- **App Nap is off while anything is held**, with the option that allows idle sleep: the other one
  would show as a second assertion in `pmset -g assertions`.
- **`sun` and `moon` in the status bar**: awake, and may sleep. No icon was drawn for it.

### Never left on

| Safeguard | Tested by |
| --- | --- |
| `SleepDisabled` was 1 before: not touched, not restored, no marker. The status bar says the lid holds, as it does | `someone_elses_setting_stays` |
| A marker (`keep-awake-lid` in the local data folder) is written before sleep is switched off and removed after it is restored. The first look after a start restores what it finds, or takes it over | `what_a_crash_left_is_restored_at_the_next_start`, `a_sleep_that_was_not_restored_is_tried_again` |
| A detached `/bin/sh` loop. It knows the app by process id and start time, so a reused id does not fool it, and its hold by the text of the marker, so it ends within 5 seconds of a normal release | its text and order: `the_watchdog_waits_for_the_process_and_the_marker`; the real script ending: `the_watchdog_ends_when_the_hold_was_let_go`; that it is started with the right arguments: `sleep_is_off_only_while_the_hold_needs_it`. The restore after a crash is a hand test (below) |

Not covered: the app hangs but lives, or the power goes and the app is never opened again. The
line in the guide restores it.

## Does the factory go on with the lid closed?

Yes by reading, for what the factory itself does: its loop (`crates/ide-host/src/factory/runner.rs`),
its steps, its agents, commits and checks run in Rust and in child processes. Its page only shows them.

What needs a window that answers are the tools an agent calls through one (`McpUiRequest` in
`crates/ide-host/src/mcp`): the built-in browser and its screenshots, the game, the API client, stage
pictures, commands and runs started through the window, test results, and debugging. A page is slowed
by WebKit when its window is covered or the display is off, and App Nap off does not change WebKit's
own rule; `keep_awake_behind` does, but only for windows behind another tab. A call that gets no
answer fails after 3 minutes, so a member is held up or goes on without a picture; the factory does
not stop. No capture job that a window claims was found on this branch.

## Not confirmed by reading

- That `disablesleep` keeps this version of macOS awake with the lid closed. `man pmset` does not
  mention it.
- That `pmset -g` prints `SleepDisabled 1` after it. The line is missing on a Mac that never had it.
- That `pmset sleepnow` works without root and with the lid closed.
- That `AppleClamshellCausesSleep` is No with a display on it. It was seen as Yes without one.
- That `sudo -n -l <command>` asks for no password once the rule is there. If it does, turning the
  option on reports that sudo does not accept the rule.
- That a managed Mac lets an administrator add a sudo rule.
- That App Nap is off (Activity Monitor › Energy has the column), and that a detached shell outlives
  the app's crash.
- Whether `textCatalog.test.ts` sees the status bar texts, which are constants in a table.

- That it compiles, and the test results. `Cargo.lock` was edited by hand.
- That a debugger which resumes without a `continued` event is noticed sooner than the next look.
- That a run whose leftover child processes go on is what a person expects to count:
  `has_live_runs` includes them.
- A `settings.toml` edited by hand while the app runs: whether the global settings are read again.
- The Chinese texts were not read by a native speaker. Other locales show English.

## What the builder runs first

1. `cargo check -p ide-keep-awake -p ide-host -p openidea` (then see that `Cargo.lock` has no further change)
2. `pnpm gen:bindings`: `src/bindings.ts` and `src-tauri/tests/commands.snap` are generated and were left alone.
   They need `keepAwake`, `keepAwakeLidClosed`, `Work`, `host_work`, `KeepAwakeStatus`,
   `KeepAwakeLidAnswer`, `keep_awake_status`, `keep_awake_set_lid` and `keepAwakeChanged`.
3. `cargo nextest run -p ide-keep-awake -p ide-core`
4. `cargo nextest run -p ide-host -E 'test(work) | test(one_folder_is_built) | test(rpc)'` and
   `cargo nextest run -p ide-agent -E 'test(waits_for_the_user_is_live)'`
5. `pnpm vitest run src/features/settings src/features/app src/platform/locales src/platform/remoteSettings.test.ts`
6. `cargo fmt --all`, `pnpm format:check`, `pnpm typecheck`, `pnpm lint`, `pnpm knip`
7. In the app: choose each value and read `pmset -g assertions`. The lines are
   "OpenIDEA: agents or tasks are running" and "OpenIDEA is open".

No test runs `sudo`, `osascript` or `pmset -a`; one runs `pmset -g assertions`.

## What only the owner can test

1. Settings › System Settings: choose "While agents or tasks are running", Apply, click "Also with
   the lid closed", and cancel the prompt. The box stays off and a line says why.
2. Click it again and give the password. `sudo cat /etc/sudoers.d/openidea-keep-awake` shows the
   rule from the guide, `ls -l` shows `-r--r----- root wheel`.
3. Let an agent work. The sun shows in the status bar and says that the lid holds;
   `pmset -g | grep SleepDisabled` says 1.
4. Note the time, close the lid for ten minutes with the agent at work, open it. The factory's
   record, or the agent's chat, has steps from those minutes, and
   `pmset -g log | grep -E 'Entering Sleep|Wake from'` has nothing from them.
5. Close the lid and let the work end. Half a minute later the computer sleeps: the same log has
   "Entering Sleep" at that time.
6. While it holds: `kill -9` the app. Within some ten seconds `pmset -g | grep SleepDisabled` says 0.
7. With an external display on it, lid closed: when the work ends the computer stays on.
8. On battery, near 20%: the moon shows, and the computer may sleep.
9. Turn the box off: the rule's file is gone.

## Suggested

- **Pictures with the lid closed.** Keep the windows an agent uses awake while the hold lasts, as
  `keep_awake_behind` does for tabs, if step 4 shows browser or game calls that time out.

- **Terminal commands.** An agent CLI or a long build started in the terminal does not count. The IDE
  only knows that a command runs, and an agent CLI that waits at its prompt looks the same, so it
  would keep the computer awake for good. The terminal knows more about agent CLIs in the window; it
  could tell the backend.
