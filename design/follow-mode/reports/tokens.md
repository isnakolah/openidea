# Fewer tokens for agents: what changed

The rule: nothing is in an agent's context, and an agent writes nothing, only so that the user can watch.
Nothing here was compiled or tested.

## Changes

| File | What |
| --- | --- |
| `crates/ide-agent/src/native/claude/mod.rs` | The caption instruction is gone from the prompt of a session that works through the IDE. Kept: a result can say that the user is editing, took the lead or gave something back; the end-of-turn summary. Two "the user watches/follows" clauses went too (game, API). No other agent's prompt asks for captions |
| `crates/ide-host/src/mcp/browser.rs` | `step` removed from `browser_navigate`, `browser_click`, `browser_type`, `browser_tab_new`. `element` kept, shorter. Two watching clauses cut |
| `crates/ide-host/src/mcp/api.rs`, `terminal.rs`, `run/test_runs.rs`, `run/agent_tools.rs`, `game.rs` | Clauses that say the user follows or sees it are cut. `send_run_input` and `game_run` were not on the list but had one |
| `crates/ide-host/src/mcp/tool.rs` | `projectPath` is described as "Folder in another project to work in" |
| `crates/ide-mcp/src/descriptors.rs` | Browser, API and game tools are no longer `core`. `up_front(name, game)` decides; `PLACES` has the line of each held-back place |
| `crates/ide-mcp/src/lib.rs` | `ToolRegistry::is_game`, false by default |
| `crates/ide-host/src/mcp/game.rs`, `mod.rs` | `is_game`: `find_game` (the product's own test for `project.godot`) on the folder, or on the top of its checkout |
| `docs/en/guide/mcp.mdx`, `docs/zh/guide/mcp.mdx` | One paragraph on what a client with a tool search loads at the start |

### In `crates/ide-mcp/src/protocol.rs` (another branch changes it too)

- New constant `PROJECT_PATH_GUIDANCE`: the whole `projectPath` rule, once.
- `own_folder()` and `listed()`: code moved out of `initialize` and `tools/list`, same behaviour.
- `initialize`: adds the rule and the lines of `PLACES`, each only when its tool is listed. Both come before the
  code guidance. Two sentences that repeated the `projectPath` rule are gone.
- `tool_json` takes `game` and asks `up_front`.

## Characters

Counted with a read-only script that reads the Rust source: name + description + compact schema, before and after with
the same script. It could not read two arguments of `game_physics`; about 160 were added to Game by hand for them.
The "before" numbers differ a little from TOKENS.md: up front it says 70,400, this count says 72,100.

| Place | Before | After | Limit in the test |
| --- | --- | --- | --- |
| Browser, 13 | 10,037 | 7,692 | 7,800 |
| API requests, 9 | 10,716 | 9,451 | 9,600 |
| Terminal, 2 | 2,134 | 1,856 | 1,900 |
| Database, 5 | 7,045 | 6,380 | 6,900 (room for the sixth tool TOKENS.md plans) |
| Game, 20 | 17,350 | 14,650 | 14,900 |
| **Up front, no game, no ticket workflow** | **72,100** | **32,121** | **32,600** |
| Up front in a game project | 72,100 | 46,800 | none |
| All listed tools, 129 | 164,400 | 145,800 | none |

- `projectPath`'s description: 166 characters before, 36 after.
- Prompt of a session through the IDE: 5,262 before, 4,786 after (without the question prompt).
- The server's instructions grew by the rule (215) and two lines (82 and 80). See "The 2,048 characters" below.
- TOKENS.md expected 36,100 up front; the shorter `projectPath` makes the difference.

## The 2,048 characters

Claude Code cuts a server's instructions, and the description of a tool that loads up front, at 4,096 characters in current
versions and 2,048 in older ones (from a summary of its documentation). Built for the smaller number.

**The instructions.** The order is now: what the tools are for, the `projectPath` rule, the lines of the places, the
attached projects, the code guidance, which tools need a window. Of the two conditions the first holds: with attached
projects, both places and a project path of 120 characters the whole text is 2,024 characters. The lines of the places end at
648. A path up to 144 characters fits; a longer one costs the end of the window guidance first. To fit, "in this
session" was cut from "after 3 timeouts in a row stop using them in this session".

**Descriptions up front.** Three were longer than 2,048:

| Tool | Was | Now | |
| --- | --- | --- | --- |
| `run_command` | 2,155 | 2,036 | A reason and a second example cut, one sentence shortened |
| `execute_run_configuration` | 2,264 | 2,005 | Said twice which arguments go together and what a missing override means; now once |
| `workflow_card` | 3,934 | 3,934 | **Still 1,886 over.** It lists the data of 16 kinds of card, so it can't be shortened without telling the agent less |

`workflow_card` loads only in a project with the ticket workflow. The test holds it to 4,096 and all others to 2,048. An
older Claude Code loses the second half of it. Moving the data of each kind into the schema, or into the answer to
a wrong call, would fix that; it needs its own change.

## Arguments kept

- `element` on `browser_click` and `browser_type`: a session with its own tools asks permission for a click, and the
  question's title is made from it ("Clicked the Delete button"). Without it the question names only a ref such as `e12`.
- `reason` on `browser_navigate`, `browser_tab_new`, `browser_tab_request`: it is in the question to the user.
- `summary` of `propose_flow`: part of the flow that is kept.

## Tests

- New in `crates/ide-host/src/mcp/mod.rs`: `each_place_keeps_to_its_limit_of_characters`,
  `what_every_session_carries_keeps_to_its_limit_of_characters`.
- Also new there: `no_description_up_front_is_longer_than_a_client_keeps`, game tools included.
- New in `crates/ide-mcp/tests/server.rs`: `the_longest_instructions_fit_a_client_that_cuts_them`, the length and the order.
- New in `crates/ide-host/src/mcp/game.rs`: `a_game_project_is_known_from_any_folder_of_its_checkout`.
- New in `crates/ide-mcp/tests/server.rs`:
  `tools_held_back_have_a_line_in_the_instructions_and_a_game_gets_its_own_up_front`.
- Changed in `crates/ide-mcp/src/descriptors.rs` and `protocol.rs`: what is up front, with and without a game; a line has
  at most 90 characters.
- Changed in `crates/ide-agent/src/native/claude/tests.rs`: it required the caption text; now it requires that no prompt asks
  for captions.

## For the builder to look at first

1. The limits. They leave 1 to 8 percent over a count made from the source. If a test fails by a little, compare its
   number with the table before changing the limit.
2. `protocol.rs`: the `PLACES` iterator in `initialize`, and `listed()`, which `initialize` now calls as well. The
   integration tests say that `initialize` opens no project; `tools/list` already made the same call without opening one.
3. `run_command` is 12 characters under 2,048 and the instructions about 24: both counts are from the source.
4. `cargo fmt`: prompts and descriptions were wrapped by hand.
5. `src/bindings.ts` should not change.

## Open

- `src/features/browser/agentTools.ts` still reads `args.step`, and its test passes one. It now never comes, so the count
  "3/6" on a browser tab does not show. That code can go; it is on the other coder's side.
- `src/features/http-client/api/tools.ts:469` still tells an agent "where the user follows it" when a command is
  stopped. The clause can go; the tool's name has to stay.
- A project that becomes a game during a session gets the game tools up front only in the next session.

## What I would do differently

- `element` is needed only where a click asks for permission. The IDE has the page's elements, so it could name the
  element in the question itself; then the argument can go as well.
- `run_command` alone is 3,400 characters, a tenth of what is up front. It is the next one to shorten.
