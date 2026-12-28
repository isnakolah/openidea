# run: agents, run, debug, build

`PopDebugIdea` bets on one idea: a value card that keeps the last five values and shows the line that set each.

| Board | Height | Holds | Flags |
| --- | --- | --- | --- |
| `PopComposer` | 1767 | The one completion list; model, mode, tools, stash, recipient, ticket, merge branch; the box's own menus | tweak `ticket`: `list`, `loading`, `failed`; state `q` (type after the /), `eff` 0 to 4, `cur` |
| `PopSession` | 1277 | Every menu of a session, its changes, replies, automations and pages | `sub`: `swarm:Switch Model`, `swarm:Switch Agent`, `swarm:Move to Another Machine` |
| `PopSessionCards` | 1732 | Settings, usage, files, compare, turns, resume, reference cards, large image, four states | state `pick` (models compared), `ctx` 0 or 1, `cur` |
| `PopRun` | 1856 | Consoles, tests, configuration pickers, before launch, form popups, Tomcat | `sub`: `tst:`, `opt:`, `bl:` and a submenu's name |
| `PopDebug` | 1453 | Variable, watch, frame, breakpoint, console and tab menus; value; expressions | `sub`: `mo:Force`, `mo:Diagnose`; state `plain` |
| `PopBuild` | 1096 | Build menu in three states; Maven, Gradle, sbt; dependencies | none |
| `PopDebugIdea` | 982 | The value card with its history; changed members; stop when; after a step; nothing earlier | state `cur:{"past":0…4}` |

The plan's `PopSession` would have been about 3,000 high, so it is two boards: `PopSession` (menus) and `PopSessionCards`. `canvas.json` needs the second one.

## Checked

`check.mjs --strict`: 0 problems and 0 warnings on all seven boards, in both themes, by default and with 27 states in each theme (every submenu and flag above).
Widths of rows were measured with the font's own advance widths, not by eye; band widths and heights are summed by the script that wrote the boards. Nobody has seen a render.

## Coverage: 90 of 90 rows

**Agents and agent chats** (46)

| Row | Board | Cell |
| --- | --- | --- |
| Composer completion: / commands, @ files, # pull requests, shell | `PopComposer` | /, @, # and ! cells; Still loading; Nothing found |
| Stashed Prompts | `PopComposer` | Stashed prompts |
| Session settings | `PopSessionCards` | Session settings |
| Model and effort | `PopComposer` | Model and effort |
| Permission mode | `PopComposer` | Permission mode |
| Tools and skills of the session | `PopComposer` | Tools and skills |
| Session files and links | `PopSessionCards` | Files and links; No files yet |
| Context and usage | `PopSessionCards` | Context and usage; Usage did not load |
| Compare Models | `PopSessionCards` | Compare models; Reading the models |
| Who gets this | `PopComposer` | Who gets this |
| Resume in | `PopSessionCards` | Resume in |
| Ticket | `PopComposer` | Ticket (tweak `ticket`: list, loading, failed) |
| Turn outline | `PopSessionCards` | Turns; No such turn |
| File or image reference card | `PopSessionCards` | A file in a message; An image in a message |
| Large image | `PopSessionCards` | Large image |
| Composer drop overlay | `PopComposer` | Dropping a file |
| M018 Agent branch menu | `PopComposer` | Its branch |
| M019 Plugin options | `PopSession` | Agent plugins |
| M020 Reply / Message Actions (phone) | `PopSession` | A reply (a sheet on the phone) |
| M021 Automations page menu | `PopSession` | Automations |
| M022 Automation menu, right-click | `PopSession` | An automation |
| M023 Automation menu, ⋮ | `PopSession` | An automation (same menu) |
| M024 Composer text menu | `PopComposer` | Text in the box |
| M025 Add Context | `PopComposer` | Add context |
| M026 Image menu (preview) | `PopSession` | An image |
| M027 Image menu (thumbnail) | `PopSession` | An image (same menu) |
| M028 Image menu (phone thumbnail) | `PopSession` | An image (same menu, a sheet) |
| M029 Code block menu | `PopSession` | Code in a reply |
| M030 More Actions, MCP servers | `PopSession` | Tool servers |
| M031 Task menu (parallel comparison) | `PopSession` | A session; Three sessions |
| M032 Swarm member menu | `PopSession` | A swarm member (`sub`) |
| M033 Steps | `PopSession` | Steps |
| M034 How Steps Turn | `PopSession` | Step pace |
| M035 Conversation menu | `PopSession` | A session; Three sessions |
| M036 Session actions | `PopSession` | Own conversation |
| M037 Task changes: selection menu | `PopSession` | A changed file (several: head with the count, rows for one greyed) |
| M038 Task changes: file menu | `PopSession` | A changed file |
| M039 Task changes: more | `PopSession` | Changes |
| M040 Comparison changes: file menu | `PopSession` | A changed file (its first two groups) |
| M041 Session menu | `PopSession` | A session |
| M042 Session branch menu | `PopSession` | Branch in the head |
| M043 Conversation text menu | `PopSession` | Text in a conversation |
| M044 Branch to merge into | `PopComposer` | Branch to merge into |
| M045 External session menu | `PopSession` | Another tool’s session |
| M046 Session row menu | `PopSession` | A session |
| M047 Send to Agent | – | Gone by the standard: the Ask line, in every menu and card. Choosing among sessions is `PopComposer`, Who gets this |

**Run and tests** (25)

| Row | Board | Cell |
| --- | --- | --- |
| Add a configuration to run together | `PopRun` | Run together; No configuration matches |
| Add New Configuration | `PopRun` | Add New Configuration |
| Expanded field | `PopRun` | The whole field |
| Argument completion | `PopRun` | Arguments |
| M199 Before launch: Add Task | `PopRun` | Before launch (`sub`) |
| M200 Task Actions | `PopRun` | A task in it |
| M203 Macros | `PopRun` | Folder macros |
| M204 Modify options | `PopRun` | Modify Options |
| M205 Run console menu | `PopRun` | Run console |
| M209 Filter Levels | `PopRun` | Filter levels |
| M210 More Actions | `PopRun` | More, when the bar is narrow |
| M211 Run tab menu | `PopRun` | A run tab |
| M212 Archived agent tabs | `PopRun` | Archived agent runs |
| M213 Test menu, with ask box | `PopRun` | A failed test (`sub`) |
| M214 Test menu | `PopRun` | A failed test (same menu; no foot when agents are off) |
| M215 Test sort | `PopRun` | Test sort |
| M216 Test options | `PopRun` | Test options (`sub`) |
| M217 Tomcat JRE | `PopRun` | Tomcat JRE |
| M218 Tomcat: Add deployment | `PopRun` | Tomcat deployment |
| M219 Unit test node menu | `PopRun` | A unit test |
| M220 Update Application | `PopRun` | Update a running app |
| M221 Run context: choose | `PopRun` | What to run |
| M222 Stop Process (debug) | `PopRun` | Stop (debug sessions are rows in it) |
| M223 Stop Process | `PopRun` | Stop |
| M226 Open service in browser | `PopRun` | Open in browser |

**Debug** (13)

| Row | Board | Cell |
| --- | --- | --- |
| Evaluate: history | `PopDebug` | Recent expressions |
| Watch field: history | `PopDebug` | Recent expressions (same picker) |
| Expression completion | `PopDebug` | Completion in an expression; Nothing found; Not now |
| View value | `PopDebug` | The whole value |
| M086 View Options, memory | `PopDebug` | Memory |
| M087 Console history | `PopDebug` | Console history |
| M088 Debug console menu | `PopDebug` | Debug console |
| M089 Debug: More | `PopDebug` | More (`sub`) |
| M090 Debug tab menu | `PopDebug` | A debug tab |
| M091 Variables tab menu | `PopDebug` | The Variables tab |
| M092 Frame menu | `PopDebug` | A frame |
| M093 Breakpoint menu | `PopDebug` | A breakpoint |
| M094 Variable menu | `PopDebug` | A variable; A watch |

**Maven, Gradle, sbt** (5)

| Row | Board | Cell |
| --- | --- | --- |
| M062 More Actions | `PopBuild` | What did not fit |
| M063 Maven / Gradle node menu | `PopBuild` | A Maven project; A Gradle project; A goal or task; Dependencies; A dependency |
| M064 Dependency menu | `PopBuild` | A dependency |
| M065 Dependency analyzer options | `PopBuild` | Analyzer options |
| M066 sbt node menu | `PopBuild` | An sbt project; A goal or task |

**Build** (1)

| Row | Board | Cell |
| --- | --- | --- |
| M061 Build menu | `PopBuild` | Build, three times: passed, failed, running |

## Ideas of my own

| Idea | Drawn |
| --- | --- |
| The mark in the leading column is the key that calls that kind (/ @ # !), and one small word at the right names the kind. Seven lists become one | `PopComposer`, first band |
| Model, effort, mode and tools are in the / list too: "/fable" or "/plan" sets them without leaving the text. It filters as you type on the board | `PopComposer`, first cell |
| The plus menu teaches the marks: each row shows its key | `PopComposer`, Add context |
| ← → change the effort while ↑ ↓ choose the model | `PopComposer`, Model and effort |
| The message in the Ask line says the likely question: "why it failed", "why days is −3", "how it got here". This replaces Diagnose with Agent | `PopRun`, `PopDebug` |
| Completion in an expression shows each name's value now, not only its type | `PopDebug` |
| Space marks several in Stop, so two of four can be stopped at once | `PopRun`, Stop |
| Break When It Changes, from the variable itself | `PopDebug`, A variable |
| Stop When makes the condition from the value (falls, is 0, this item) | `PopDebugIdea` |
| After a step, one card with only what moved | `PopDebugIdea` |

## Rename for the owner to confirm

- **Who gets this**: in the Factory it offers the Lead only; Builders, Testers, Reviewers and Designers are no longer recipients. A Builder shows only as status ("a Builder is on ORD-812"). Plain sessions stay in the list.
- The swarm member menu (Switch Model, Switch Agent, Move to Another Machine) is left as it is: a swarm is plain sessions, not the Factory.

## Where the standard did not fit

- **→ in a picker** opens the row's actions, but in Model and effort it changes the effort. The pin there is reached by pointer or Tab.
- **Text menu of the message box** (M024) is "actions on a thing" and should end in the Ask line. Asking Claude about the text you are writing to Claude makes no sense, so there is no foot.
- **Menus of one row** (Copy Image, Copy Branch Name, one check) follow the order and get the Ask line where there is a thing. For the one-check menus (Changed Only, Show Group ID, Focus on Breakpoint) a toggle button in the bar would be better.
- **Set Value… keeps F2.** Part 4 drops F2 for Rename only, and F2 is Set Value in the keymap and in IDEA.
- **Completion rows** take option roles and `aria-selected`; the kit's `list()` always gave checked rows a menu role. My boards let the role that is passed in win, and add row actions (`act`), which the kit lacks: a row holding a main button, at most two 20 px buttons and the value.
- **Run and Debug on tests and goals** have no key on the row: the inventory found none.

## New, so it needs code beyond the popup

- Break When It Changes needs data breakpoints from the debugger; not every one has them.
- Past values are not recorded today. The board assumes values seen at stops plus logging at the lines that set the variable; "Keep Its Values from Now On" is the honest case.
- Values in expression completion cost an evaluation per row: only for names that are cheap to read.
- Stopping several processes and counting "8 of 31" are new; so are "Fork from Here" in the reply menu and the search hints "Search Replies Too" and "Search in Files".
- Copy Path and Copy File Name: the first becomes Copy Path/Reference…, the second stays because the session's changes have it as its own row.

## Open questions

1. Should the / list set model and mode, or only run commands? I drew that it does both.
2. Archive stands in the last group above Delete…, not red. Is that right, or is it Set Up?
3. The boards use the current model names; the product reads them from the agent.
