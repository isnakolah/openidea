# Agents on Azure, followed: the exploration

Not a design yet. The owner asked to explore this before anything is drawn. This file holds what
was found, the shape proposed, and each answer of his as it comes.

## His words

"and with this things we have build its the mechanisms our agents will be interacting with azure
as well, and we can follow them as well, and we highlight what they are looking at. Before design
or anthing ... lets explore this"

## What exists (read from the code, not run)

| Fact | Where |
| --- | --- |
| Agents have IDE tools for the database, browser, API requests, debugger, run, commit, push, search and pages. None for Azure | `crates/ide-host/src/mcp/` |
| The Azure reads behind the pages are commands only the UI calls | `crates/ide-host/src/ops/azure*.rs`, `crates/ide-azure/` |
| `az` is on the list of outside-reaching programs an agent needs permission for | `crates/ide-host/src/factory/permit.rs` |
| Follow shows an agent's steps by place: code, page, find, database, build, run, terminal, api, browser, debug, commit, push. No Azure place | `src/features/agents/follow/steps.ts` |
| The same rule is built for APIs: Claude's requests go through the Endpoints window even when it starts with `curl`; a script that calls the API by itself is stopped; "Claude's Requests" follows them | `docs/en/guide/api-testing.mdx` |
| Role colours exist as tokens (Lead, Builder, Tester) | the kit, `--role-*` |

## The shape proposed

1. **Agents use the mechanism, not the screen**: the same data and actions as the pages, as tools.
   One set of facts, one set of rules (no secrets, no dead-letter bodies, every change asks with
   the exact command), one record in Activity.
2. **"Looking at" is the target of a tool call**: this revision, these 50 of 2,140 log lines, this
   key, this stage. That target is what is highlighted, exactly.
3. **Three strengths of presence**: quiet (a face in the role's colour on the tab and the thing;
   his view does not move), Follow (he chooses; the view goes with the agent, paced), trail
   (afterwards, the path in order, replayable with the pages' time control).
4. **Beyond watching**: a read whose every sentence links to what was looked at, as it was then;
   the gap (what nobody looked at, with one action to have the Lead look); pointing both ways;
   a change asks on the thing itself; watches left on a thing.

Worries: live highlights turn to noise (30 reads a minute), so quiet is the default and the trail
folds; Builders and Testers show as the Lead's workers and cannot be addressed; reads cost and
agents need a budget.

## Decided by the owner

| # | Question | His answer | Date |
| --- | --- | --- | --- |
| 1 | May an agent still call `az` by itself? | No. "I would want to keep track of what the agents have done, so stop the curl, we have one optimized path, you can optimize for the agents." One path through the IDE's tools, every use recorded, and that path is shaped for agents (compact answers, named targets, shared reads) | 27 Dec 2026 |
| 2 | May agents change things in Azure, or only read? | Read; changes ask him. Agents read freely within the rules (no secrets, no dead-letter bodies). Every change comes to him as a confirm on the thing itself with the exact command, and nothing in prod happens without his own PIM activation | 27 Dec 2026 |
| 3 | What do the pages do while an agent reads and he is not following? | Quiet, plus an offer. A small face in the agent's colour on the tab and on the thing it reads; his view never moves by itself. When the Lead finds something it thinks matters, one line in the status bar offers to take him there, and he decides each time. Follow is his to press; the trail is there afterwards | 27 Dec 2026 |
| 4 | Azure only, or every place? | Everywhere at once: Azure, database, browser, API requests and terminal are drawn in the same round, as one rule | 27 Dec 2026 |

The exploration is settled by these four answers. The design round's brief is `BRIEF.md` in this folder.
