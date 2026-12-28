# What following costs an agent

The count behind rulings 16 to 22. Paths are from the root of the repository, lines as of 28 Dec 2026.

**In one line:** Follow costs an agent almost nothing today except for one thing nobody had counted: a plain session is told to write a caption before every step. The large cost is elsewhere: about 70,000 characters of tools that every session carries from its first turn, whether it uses them or not.

## How it was counted

- A tool is its name, its description and its input schema as compact JSON, read from the Rust source by a script. Nothing was built or run. What the script could not work out exactly (three schemas made by a function) is counted within about 100 characters.
- A token is taken as 4 characters, as the product does (`crates/ide-host/src/factory/usage.rs:24`). Tokens below are that estimate, not a measurement.
- "Up front" is in the context from the first turn, and read again on every turn, mostly from the cache. "Held back" is only a name until the agent asks for it.

## a. How Follow gets its steps today

| | Costs the agent | Where |
| --- | --- | --- |
| Steps of a session, made from its conversation | nothing | `src/features/agents/follow/controller.ts:1`, `steps.ts:126` |
| Steps of the factory, made by the host from the calls | nothing | `crates/ide-host/src/factory/tools.rs:93` |
| An edit waits until a following window shows where it lands | up to 250 ms an edit, only while a window follows | `crates/ide-host/src/mcp/stage.rs:23`, `mod.rs:587` |
| **The caption before each step** | 398 characters of prompt, and about 60 to 130 written before every edit, run, page or request | `crates/ide-agent/src/native/claude/mod.rs:2657` |
| `step` on four browser tools, `element` on two: "the user sees it" | about 700 characters of schema, and the words in each call | `crates/ide-host/src/mcp/browser.rs:115`, `:135`, `:183` |
| Descriptions that say he follows or sees it | one clause each | `api.rs:77`, `:104`; `terminal.rs:339`; `run/test_runs.rs:180`; `run/agent_tools.rs:29` |

The director's finding holds for the steps, the wait and the descriptions. It misses the caption. That one is in the prompt of a session that works through the IDE, not of the factory's members, and it is the only place where an agent writes words for Follow. Without a caption the product already titles the step from the call (`steps.ts:166`), so it can go.

Two more facts. Follow is **on** by itself today: the store starts as following (`followStore.ts:104`). And reads never wait (`stage.rs:5`).

## b. What each kind of agent carries today

The IDE has 132 tools, 167,300 characters. It marks 69 of them to be loaded up front (`crates/ide-mcp/src/descriptors.rs:98`, sent at `protocol.rs:480`): 77,800 characters, or 70,400 in a project without the ticket workflow. The board has 30 tools, 31,300 characters, the same 30 for every role (`factory/tools.rs:80`), and none is marked.

| Agent | Prompt of the IDE | Tools up front | Names held back | Together, about |
| --- | --- | --- | --- | --- |
| Session through the IDE | 6,100 | 70,400 | 2,100 | 78,600 = 19,600 tokens |
| Session with its own tools | 2,300 | 70,400 | 2,100 | 74,800 = 18,700 tokens |
| The Lead | 13,300 | 70,400 | 2,700 | 86,400 = 21,600 tokens |
| A Builder | 8,500 | 70,400 | 2,700 | 81,600 = 20,400 tokens |
| A Tester | 7,900 | 70,400 | 2,700 | 81,000 = 20,200 tokens |

Prompts: `claude/mod.rs:2522`, `:2552`, `:2611`; `factory/prompts.rs:189`, `:238`, `:309`, `:333`; `factory/craft.rs`. Not in the table: the agent's own system prompt, the project's files for agents, skills, the task. A pull request project adds 800 for members, a game 600. A member gets the IDE's server like any session (`crates/ide-agent/src/lib.rs:970`), except on a task in another repository (`factory/runner.rs:2061`).

Up front, by place:

| Place | Tools | All | Up front |
| --- | --- | --- | --- |
| Run, build, test, terminal | 18 | 28,200 | 21,100 |
| Game | 20 | 15,500 | **15,500, in every project** |
| Browser | 13 | 10,000 | 10,000 |
| API requests | 9 | 10,700 | 8,700 |
| Files, search, code | 28 | 39,400 | 8,700 |
| Ticket workflow | 4 | 7,300 | 7,300, only with its file |
| Git | 9 | 9,400 | 5,700 |
| Database | 5 | 7,000 | 0 |
| Debug, containers, automations, plugins, session | 26 | 39,600 | 700 |

202 characters of every tool are the same sentence about `projectPath` (`crates/ide-host/src/mcp/tool.rs:14`): 13,000 of what is loaded up front.

**Can the product hold a schema back? Yes, today.** A tool without the mark is held back by Claude Code's tool search, which is on by default: only names and the server's instructions are loaded, and the agent gets a schema by asking for it (Claude Code's documentation, "Scale with MCP tool search"). Both sorts of session keep the tool that asks (`claude/cli.rs:29`, `:34`). Copilot has a search of its own (`native/copilot/translate.rs:161`). For the other agents it is not known.

## c. What revision 2 of the design put on an agent

| What | How much | For whom | Now |
| --- | --- | --- | --- |
| 13 Azure tools and `propose_sql_change` | 4,900 characters, written out in full; 7,700 with `projectPath` | every session | held back; one line a place, 330 characters for five places; 460 for the names (ruling 20) |
| `point_at`, `offer_finding`, `write_answer` | 1,100; 1,700 with `projectPath` | every session | none of the three exists (17, 21) |
| `target` and `read at` in every result | 73 a read: 2,300 for the Lead's 31 reads; 126,000 for the busy day's 1,726 | who reads | kept by the IDE with the call, not sent (20) |
| An answer through `write_answer` | one more call, and the answer half as long again (293 to 427) | the Lead, each answer | plain text; the IDE lists the steps (21) |
| "Where?" through `point_at` | one more call | the Lead, each time | the IDE finds the thing the answer names among the steps (21) |
| An offer through `offer_finding` | one more tool | the Lead | `board_note` with `to_person`, which it has (`factory/tools.rs:186`); one line of prompt, about 120 |
| Sources of each sentence | in every answer | the Lead | on his click: one turn, about 1,300 characters in and 35 out, and its conversation from the cache |
| A stopped command says "the user follows it" | about 40 a stop | who tried | gone; the tool's name stays, it is what the agent needs |

First use of a place costs one call: the search that brings the schema. A stopped command names the tool, so then the agent asks for exactly that one.

## d. The budget

Characters of name, description and schema. A test holds each place to its limit, as the design book does for its own (4,400 for six tools: `MOST_SCHEMA` in `factory/tools.rs` on the design book's branch).

| Place | Today | Limit | Loaded |
| --- | --- | --- | --- |
| Azure, 13 tools | – | 5,000 | on first use |
| Database, 6 | 7,000 | 7,500 | on first use, as now |
| API requests, 9 | 10,700 | 10,700 | on first use; 8,700 up front today |
| Browser, 13 | 10,000 | 9,500 | on first use; up front today |
| Terminal, 2 | 2,400 | 2,400 | up front, as now |
| The line of a place | – | 90 each | up front |

New tools do without `projectPath`: a session has its project.

| Agent | Tools up front today | With the design | |
| --- | --- | --- | --- |
| Session, own tools or the IDE's | 70,400 | 36,100 + 1,900 of names and lines | 32,400 less, about 8,100 tokens |
| The Lead, a Builder, a Tester | 70,400 | the same | 32,400 less, about 8,100 tokens |

36,100 is code, run, build, terminal, git and the session's name. The Game tools leave too: they go up front only in a game project. So the page adds Azure to every agent and each still starts lighter than today.

## Tokens he can see (ruling 22)

| Number | Does the product have it | Where |
| --- | --- | --- |
| Per task | yes, as the agent reports it, turn by turn | `crates/ide-factory/src/model.rs:1893`, `:1966` |
| Per agent on a task | yes, the same per session | `model.rs:1937` |
| Per tool in a turn | an estimate: what the calls returned, 4 bytes a token | `model.rs:1854`, `factory/usage.rs:213` |
| Per place | not kept, but it is the sum of its tools, so also an estimate | |
| Per single read | the size of its result is kept | `crates/ide-agent/src/model.rs:1030` |

It is shown today on a task's Usage view (`src/features/factory/task/UsagePage.tsx`). A turn that was not reported stays unknown and is never shown as 0 (`crates/ide-factory/src/usage.rs:6`). The Lead's turns count for the task they were about (`usage.rs:31`).

## Not known

- Whether Codex and the other agents hold schemas back. Where they do not, everything is up front, and the limits per place are all that helps.
- What a caption costs in practice: the 60 to 130 characters are the length the prompt asks for, not a measurement.
- How much of the up-front part is read from the cache at which price. The product reports cached tokens per turn, so it can be measured on a real task.
