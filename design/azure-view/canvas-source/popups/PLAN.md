# The rest of the popups, by designer

**Done.** The eight groups drew it: `COVERAGE.md` has every row, `DECISIONS.md` what the owner decides. Boards split off because they grew too high:
`PopSetup`, `PopCommitMessage`, `PopLogFilter`, `PopReviewMore`, `PopSessionCards`, `PopSearchKinds`, `PopThread`. The boards about sessions, projects and commands, and the Explorations board for one search window, are merged into the last two search boards. Checked in dark only: the owner uses no light theme.

Eight groups. Together they cover the inventory's 631 rows; the anchor boards `PopSystem`, `PopMenu` and `PopHover` are done and are the models.

**Where a new board goes.** A board that shows code goes to the first row of the Popups page, `pop_code` in `layout.py`: the owner wants everything with code in one place. All others go to the row of their group.

**For everyone**

- Read `BRIEF.md`, `STANDARD.md`, `POPKIT.md`, the three anchor boards, then your rows of the inventory with their menus in part 3.
- A board shows the new design only, as if it were the product. No before-and-after, no "today", no notes about changes.
- Every popup stands on its surface. 1440 wide, cells in bands, at most about 2,000 high: split a board rather than let it grow.
- A row that repeats another (pointer and keyboard, with and without the ask box) is drawn once.
- Menus that share a pattern and differ in a few words are drawn side by side as menus without a surface, up to five in a band.
- Your report has a table: inventory row or menu number → board and cell. Every row of yours is in it. That table is the proof of coverage.
- Interactive where it helps, with a state flag for each thing that opens. It passes the checker in dark.
- A bold variant bets on one idea; its first line of the report says which.
- If the standard does not fit a case, say so in the report and draw it to the standard anyway. Do not invent a kind.

| Id | Group | Inventory | Rows |
| --- | --- | --- | --- |
| `code` | In code | 2.1 (64), 2.1.1 (55) | 119 |
| `find` | Navigation and search | 2.2 | 36 |
| `chrome` | The window's chrome | 2.3 | 62 |
| `vcs` | Project, version control, reviews | 2.4: Project (10), Commit and Git (66), GitHub (25), Azure DevOps (3) | 104 |
| `run` | Agents, run, debug, build | 2.4: Agents (46), Run and tests (25), Debug (13), Maven and Gradle (5), Build (1) | 90 |
| `data` | Data and the other tool windows | 2.4: Database (23), Terminal (7), Browser (9), Services (4), Problems and usages (5), Find, Structure, Bookmarks (7), TODO (2), Logcat (1), Python Packages (2), Profiler (1), Inspection results (2), Remote Host (1) | 64 |
| `feat` | Features | 2.5 without Factory: Settings (24), Tools (1), Templates (1), Viewers (7), HTTP Client (14), Comments (4), Game (2), Plugins (9), Deployment (1), Performance (1), .NET (1), Notebook (1), Remote Development (1), Vim (1), Welcome (6) | 74 |
| `base` | Factory, fields, news, questions | 2.5 Factory (62), 2.6 (7), 2.7 (13) | 82 |
| | | **All** | **631** |

## `code`: in code

| Board | Holds |
| --- | --- |
| `PopComplete` | Code completion with its documentation, while loading and with nothing found; Parameter Info; rename in place with its names; name popup; completion in the workspace file |
| `PopFixes` | Show Context Actions with preview and an open submenu; Import; Refactor This; Generate; Unwrap/Remove; Surround With and live templates; the 15 "choose how" lists as two examples; Smart Step Into |
| `PopTargets` | Choose a target with its count; Show Usages with preview; Quick Definition; Quick Preview; the 21 target lists as two examples; places and hosts (8); navigation bar and breadcrumb children |
| `PopHoverMore` | The other cards: value while debugging with its tree, blame, changed lines, plugin mark, flow variable, column hint, fold, replace, image, ⌘ hover, macro and type |
| `PopGutter` | Menus of the gutter, code lens, inlay, blame column, endpoint, Spring, npm, run, Docker; URL and colour notation; breakpoint popover; tool strips (Send to Agent, Run to Cursor, plugin buttons, font zoom); editor hint |
| `PopEditorTools` | Find options, filter, Highlighting Level; Check RegExp; colour picker; Go to Line; Paste from History; Ask about a selection |

Bold: `PopHoverIdea` (a pinned card docks in the editor's margin beside its line and stays with the file) and `PopFixesIdea` (the fixes stand in the text as a preview you step through with ↑ ↓, without a list).

## `find`: navigation and search

| Board | Holds |
| --- | --- |
| `PopSearch` | The one search window, ⇧⇧: All, Symbols with the filter, Text with the preview, loading, nothing found, the result menu; the Ask row |
| `PopSearchKinds` | Its other tabs: Sessions, Projects, Commands with Maven and Gradle, Actions with shortcuts and Vim ids, Files, Endpoints, History |
| `PopFind` | Find in Files and Replace, with preview, mask and scope pickers, pinned |
| `PopRecent` | Recent Files, Switcher, Recent Locations, Recent Changes, File Structure (and loading), Show Bookmarks with mnemonics |
| `PopChoose` | New file and template pickers, scratch file; Copy Path/Reference; File Path; revisions; configurations for Debug; stream chain; choose one, choose several; quick list; Quick Switch Scheme; stop background processes |

Bold: none left. The one window for everything was the bold board; the owner chose it and it is now `PopSearch`.

## `chrome`: the window's chrome

| Board | Holds |
| --- | --- |
| `PopTitle` | Project, branch (with a submenu), place, run configuration (with row actions), session pickers; the gear; window menu on Windows and Linux |
| `PopTargetsRun` | Device, Flutter, iOS, Android variant, CMake, Unity, schema, PHP and Python pickers |
| `PopStatus` | In the Background, memory, language servers, scheduler, host resources, encoding, line separator, indent, This File, Vim, hidden items; remote connection |
| `PopTabs` | Tab actions, hidden tabs, tab without a file, project tabs and rail, project colour, breadcrumb menus, Agents popup |
| `PopStripe` | Tool window ⋮ with its submenus, title menu, stripe button, more windows, status bar and title bar menus; drag marks and drop zones; Presentation Assistant; Question from the team; phone quick menu as a sheet |

Bold: `PopStatusIdea` (one status popover with everything about this window: file, servers, background, host).

## `vcs`: project, version control, reviews

| Board | Holds |
| --- | --- |
| `PopProject` | Project menus: folder, group, solution, empty area; Select In; rename error; row popout; speed search; drag mark |
| `PopCommit` | Commit options, history, amend, changelist, message completion, view options; changelist and the versions of the changed file menu |
| `PopLog` | Commit menu, commit card, log filters, columns, branches in the log, file in a commit, tags, incoming and outgoing |
| `PopDiff` | Diff, merge, comparison and staging menus and settings; next file hint; TODO filters |
| `PopStash` | Stash, shelf, patch, worktree, Subversion, VCS Operations; push target, repository and path pickers |
| `PopReview` | GitHub and Azure DevOps: people and labels, submit review, reactions, suggestion, person card, checks, all menus |

Bold: `PopLogIdea` (the commit card holds the whole story: files, checks, tasks, and stacks two commits to compare).

## `run`: agents, run, debug, build

| Board | Holds |
| --- | --- |
| `PopComposer` | Composer completion by kind, Add Context, stashed prompts, model and effort, permission mode, tools and skills, who gets this, ticket, branch to merge |
| `PopSession` | Session, task, conversation, message and image menus; session settings; context and usage; files and links; Resume in; turn outline; reference card and large image; compare models |
| `PopRun` | Run console and test menus with options and sort; before launch; configurations; stop process; Tomcat; macros; argument completion |
| `PopDebug` | Variable, frame, breakpoint, console, tab and More menus; history; expression completion; view value |
| `PopBuild` | Build menu; Maven, Gradle and sbt nodes; dependencies |

Bold: `PopDebugIdea` (a value card that keeps the last five values and says where each was set).

## `data`: data and the other tool windows

| Board | Holds |
| --- | --- |
| `PopData` | Database node menu for four node types; New ▸; table card; schemas; diagram; colouring |
| `PopGrid` | Cell menu with Copy As ▸; column filter; columns; aggregate; WHERE history and completion; result tabs; export; filter pill and pager; column drag |
| `PopTerminal` | Terminal, tab, command block, new session; rename; drop wash; Browser tab, page, console, network, request and trace menus |
| `PopLists` | Problems, usages, hierarchy, find results, bookmarks, structure, TODO, inspections, packages, profiler, logcat, services, remote host |

Bold: `PopGridIdea` (the header of a column is its popover: sort, filter, values and a small histogram in one).

## `feat`: features

| Board | Holds |
| --- | --- |
| `PopSettings` | Scheme, profile and keymap menus; add menus of the project structure; fonts; themes; connection check; servers' languages; template contexts; file type |
| `PopHttp` | Endpoint picker, step completion, ask about a request, environment, request, response and file menus, filters |
| `PopReading` | Reading settings; rich text menus and link popover; symbol peek; image and diagram, large |
| `PopThread` | The comment thread: open, minimized, new, long, in code, on a picture; the Comments window; its menu and the page's |
| `PopPlugins` | Plugin list, gear, sort, review; plugin overlay and screenshot; notebook, .NET, remote process, Vim, game with its note; upload wash; performance |
| `PopWelcome` | Project, settings and more menus of Welcome |

Bold: `PopReadingIdea` (one strip for selected text everywhere: format, link, comment, ask).

## `base`: Factory, fields, news, questions

| Board | Holds |
| --- | --- |
| `PopBoard` | Board card menu; filters; standup; New Task; Needs you; Set aside; found work; card links |
| `PopTask` | Task page, comment, reply, message, activity and pull request menus; mentions; votes; priority; plan card; table in full |
| `PopTeam` | Members, roles, limits, health, rules, repositories, setup, sign in, usage; design canvas menus and strips; Azure confirm; cost tip |
| `PopFields` | Select, small and long; editable combo; recent searches; mentions; text menu; tooltips: button, clipped, greyed, status mark |
| `PopNews` | News in the status bar: one card, and others behind it as pages |
| `PopAsk` | Confirms: plain, that loses something, with a check, with a command, error, one text with an error; agent asks to run; open a file |

Bold: `PopNewsIdea` (no confirm at all for what can be undone: a page in the status bar that counts down with Undo) and `PopBoardIdea` (the card menu as one line: say what should happen, with the likely actions offered as you type).

## Order

`base` first or at the same time as `code`: Select, tooltip, news and confirm are what the others show at the edges. The rest side by side.
Two designers never edit one board. `STANDARD.md`, `POPKIT.md` and the anchors change only through the lead.
