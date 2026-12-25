# Inventory: turning an existing project into a factory

Read from the working tree on branch `dogfood` (uncommitted changes included). Nothing was built, run or edited. Another agent is changing that tree, so line numbers can move by a few lines.
Pictures: `shots2/all/all-Setup*.png`. Canvas: `design/work-board/canvas-source/src/setup.mjs`, `design/work-board/canvas-source/logic/setup.js`.
Paths are relative to the repository. `F/` = `src/features/factory/`, `C/` = `crates/`, `H/` = `crates/ide-host/src/factory/`.

**In one line:** the backend already reads, saves, stops, resumes and re-applies corrections; almost every screen is new, and seven backend parts do not exist (found cards with a column and branch, an "own work" card that is not a Jira ticket, trying main, a Lead before the start, Git for an existing project, agent install inside setup, a true undo).

**What the design replaces:** the separate tab `factory.setup` ("Factory setup") with three steps `read` > `check` > `review` (`F/setup/SetupTab.tsx`, `Reading.tsx`, `Findings.tsx`, `Review.tsx`). The design has no steps and no own tab: everything stands on the Work tab.

---

## A. Artboards

### 1. SetupFind (Search Everywhere)

| Element | State | Where, and the difference |
|---|---|---|
| No Work tab in a project without a factory | done | `F/board/tabs.ts` `keepTabs()`; asserted by `tabs.test.ts:55` |
| No status-bar team item before it is begun | done | `F/board/Status.tsx` `FactoryActivity`; `F/setup/SetupStatus.tsx:14` returns null without a setup |
| Action "Make orders a Factory" | partial | `F/setup/activate.ts:65-79` id `factory.setup.enable`. Title is "Enable Software Factory…"; must carry the project's name. Use `retitleAction(id, title)` (`src/platform/actions.ts:151`) with `tx\`Make ${name} a Factory\`` on every project change and locale change |
| Its icon `board-columns` | partial | now `hot-reload` |
| Its note "A team of agents works on this project" beside the title | missing | `SearchEverywhere.tsx` case "action" (~1027) draws title, shortcut, category only. `description` shows only in the footer (`describe()` ~912). A note in the row changes every action's row: either add it for all or accept the footer |
| Right side "Software Factory" | done | category is drawn right |
| Query "factory" lists "New Factory Project…" | done | `activate.ts:55-64`; icon is `hot-reload`, design has plus |
| Order: "Make … a Factory" above "New Factory Project…" | unverified | `matchActions` (`everywhere/model.ts:399`) scores by title match; the design's order must be asserted in a test |
| Settings hit "Software Factory", right "Settings" | done | `settingsPages.tsx:91-98` id `factory` is searchable; `matchSettings` `model.ts:453` |
| Files hit `OrderFactory.cs` | done | existing |
| "Nothing found" | done (own wording of Search Everywhere) | keep the IDE's |
| Enter: Work tab opens on the start page, focus on the begin button | missing | the action now opens the `factory.setup` tab **and starts reading at once** (`activate.ts:75-79`). Must open `BOARD`, start nothing, and focus the button |
| Popup measures (640 wide, tabs 36, input 40, rows 28) | trap | the canvas draws a mock. The app's Search Everywhere is 44 px header, 600 px max height, filters, preview, footer. Do **not** restyle it |

### 2. SetupSettings

| Element | State | Where, and the difference |
|---|---|---|
| Page "Software Factory" in Settings | done | `F/manage/settingsPages.tsx:91` |
| Row: folder icon, project name (600), "Not a factory", primary "Make It a Factory" (h28, px16) | missing | `page()` (`settingsPages.tsx:24-50`) shows `EmptyState` "This project has no factory" / "Open a project with a factory to change its settings." for `null` on all five pages |
| Text "A team of agents reads the project and shows you a plan on the Work tab. Nothing changes before you start." | missing | same place |
| Text "Also in Search Everywhere: press Shift twice and type factory." at the bottom | missing | same place; take the shortcut from the keymap, not a literal |
| Button closes Settings and opens Work on the start page | missing | close helper of the settings dialog: `useSettingsDialog` (`src/features/settings`); features may not import each other, so go through an action |
| The four other pages (Delegation, Limits, Sources, Skills) without a factory | not designed | keep `EmptyState`; its body should point to the first page |
| A factory that was turned off (kept record) | not designed | the page must not offer "Make It a Factory" then: `activate` refuses while a record is kept (`C/ide-factory/src/factory.rs` `activate_at`). Offer Turn On |
| Page list hidden at 620 px and less | trap | belongs to the Settings dialog, not to this area |

### 3. SetupStart

| Element | State | Where, and the difference |
|---|---|---|
| Work tab without a factory, showing the start page | missing | `BoardEditor` (`F/board/Board.tsx:65-90`) `null` branch says "This project has no software factory." + "Set Up a Software Factory…". The page goes there |
| Tab stays open while there is no factory | missing | `closeAll()` / `keepTabs()` (`tabs.ts:51-78`) close it. A restored tab is also closed |
| Column 440 px, spacer `0 1 200px`, h1 13/600 "Make orders a factory" | missing | |
| Text "A team of agents reads the project and shows you a plan. Reading changes nothing, and nobody starts before you say so." | missing | now `SetupTab.tsx` has "Enable Factory" / "Read This Project" |
| Primary "Make It a Factory ⌘↵" (h28, px16) and ghost "Not Now" | missing | Mod+Enter exists only on the review step (`SetupTab.tsx`) |
| "Not Now" closes the tab and goes back to the file | missing | `factory.setup.later` is another thing: it closes the setup tab and notifies "The review is saved" |
| List "C# and TypeScript, 5 branches with open work" | missing | needs a fast look before reading (stack: `discovery/files.rs` `facts()`; branches: none). New command |
| List "Jira and Azure DevOps, signed in" | missing | only known today when a source is read (`SourceState::NotSignedIn`) |
| List "Claude Code, signed in" | missing | `AgentProvider.installed` exists; **signed in is not knowable** without starting the agent (section E) |
| No Lead panel | trap | `openFor` (`tabs.ts:48`) shows the Agents window when the window is 1100 px or wider; do not reuse it for the start page |

### 4. SetupReading

| Element | State | Where, and the difference |
|---|---|---|
| Header 40 px: blue dot, "Reading orders", status line, "Stop" | missing | `Reading.tsx:173` has a page titled "Enable Factory" with a list of sources |
| Status texts per step ("Branches and worktrees", "Jira tickets, 14 of 31", "Finished work, 412 commits", …) | partial | `readingLine()` `Reading.tsx:38-44`: "Reading the history · {title}, {place}". Data is there: `Source.title/read/total` |
| "Building a copy of main", "Running the tests in the copy" | missing | nothing builds or tests during setup |
| Stop, tooltip "What was read is kept" | partial | `cancelReading()` `store.ts:121`; host keeps it (`discovery.rs`, test `stopping_keeps_what_was_read`). UI text differs: "You can cancel at any time. What was read is kept, and Enable Factory continues from there." |
| 2 px progress bar, `role=progressbar` | missing | derive from sources done and `read/total` |
| Facts grid, 3 groups of 3 rows (26 px, name 82 px, meta 12 px) | missing | nothing like it. Data per fact in section C |
| Shimmer while a fact is not known | missing | |
| `aria-label` "Build: dotnet build, not tried yet" | missing | |
| Arrow keys between facts; Down from the last row goes to the first card | missing | card keys: `MOVES` in `Board.tsx` |
| Cards arrive while it is read | partial | the host saves and tells after each source (`open.end` > `told()`), so `setup.found` **does grow**. The UI shows only the last 6 as "Found so far" (`Reading.tsx:193`) |
| Cards in their true columns | missing | `FoundTask` has no column |
| Ghosts: fill to 2 in each column, none in Testing | partial | `Lane` has `ghosts`; `GHOSTS` (`Board.tsx:92`) has Testing 2, Review 1. Ghost height 112 px is the same |
| No "+" in the column head, no Hand to Team while reading | missing | follows from own props: omit `headerAction`, `onHand` |
| Done strip without a count until commits are read, then 21 > 38 | partial | `DoneRail counted` exists (`Lane.tsx:189`); it takes `TaskCard[]` only for its length |
| Lead window: "Lead", "only reads until you start", text and typing line | missing | `LeadPanel`, `LeadTitle`, `factorySource.home/rows/owns` all return nothing without a factory (`place/source.tsx:130-147`) |
| Composer placeholder "Ask about the plan, or change it" | missing | `WorkTalk` needs a `FactorySnapshot` |
| Status bar "Reading orders" | partial | `SetupStatus.tsx`: other text, icon `hot-reload` |
| Stopped: "Stopped", "What was read is kept.", primary "Go On", "…" | partial | store has `stopped`; `goes_on` continues Waiting/Failed sources. `stopped` lives in memory only: after a restart it reads as not started |
| Pause button of the Lead: stops while reading, else toast "Nobody works yet, so there is nothing to pause." | missing | `LeadHeader` (`Lead.tsx:41`) returns null |

### 5. SetupReady and SetupReadyLight

| Element | State | Where, and the difference |
|---|---|---|
| "Ready to start", "Nothing is changed yet. Starting adds one folder, .openidea/factory." | missing | `Review.tsx`. True today: `preview()` lists only files under `AGREEMENT` |
| Primary "Start on 3 Tasks ⌘↵", singular form | partial | `start()` `Review.tsx:362` + `acceptSetup()`; other text |
| "Hand a card to the team to start." when no team card | missing | `blockers()` `store.ts:155` has other rules (corrections, goal) |
| "…": Read Again | partial | `startSetup` again re-reads only commits, worktrees, docs, checks and notes, and only when older than 60 s (`discovery.rs:220`). Finished sessions, GitHub, Jira and Azure DevOps are **not** read again |
| "…": Show the Files It Adds… | done, move it | `FilesDialog` `Review.tsx:375` ("Files the factory will write"), not exported |
| "…": Forget What Was Found | missing | no command deletes `setup.json` |
| Team cards solid and first, tags First / Second / Third | missing | `CardTag` knows Next, Following and the size |
| Check ring "0/3", tip "3 checks are drafted" | partial | `CheckRing` in `Card.tsx`. The number exists (`FoundTask.checks`) but checks come only from ticket boxes; the design wants the Lead's drafted ones |
| One-line reason on each team card | missing | needs the understanding agent; `Understood` has names and merges, no reason and no order |
| Own and foreign cards dashed | partial | `.mirror` style (`card.module.css:30`) fits; shown for `mirror` or `review` only |
| Refs: branch name, "Conversation", "PR 8790" | partial | `Refs` (`Card.tsx:216`): Jira key and `PR n` done; branch name and conversation missing |
| Lines "Your branch, 6 commits, the last one 9 days ago", "You and Claude on Friday, 3 files not committed", "Your pull request, 2 comments to answer" | missing | data partly in `Evidence` (section C), never on `FoundTask` |
| Jira status line, tag "Following", "Noor Bakr asks for your review" + Review | done for a running board | `Ticket`, `CardTag`, `review` card; setup's evidence has no assignee and no review requests |
| "Hand to Team" on own cards; toast "<title> is in the plan. Your branch stays as it is." + Undo | partial | button exists for `mirror.kind==="assigned"`; `factory.ticket.handOver` needs a running factory |
| Card menu: Show Where It Came From ↵, Hand to Team / Leave It Alone, Do First, Same as Another Card…, Take Off the Board | partial | `F/board/menu.ts` has other entries. Setup's edits cover: Accept (off the board), Propose/Merge (same as), Attach. No order edit, no "whose" edit |
| Toast "<title> is off the board. Nothing else changed." + Undo | missing | `SetupEdit::Accept{accepted:false}` carries it |
| Lead's summary and "I would start with …" with links to cards | missing | `understand` gives what/users/now/risks as fields, never as a talk |
| Changing the plan by writing to the Lead | missing | needs a Lead before the start |
| "Finished work" menu (3 entries), "Limits" menu (3 presets, Set Each Limit…) | missing as menus | the values exist: `SetDelegation`, `SetLimits`; editing opens `factory.manage.edit` (`Review.tsx`) |
| Status bar "Plan ready, not started" | partial | "Factory not started · review saved" |
| Light theme | n/a | all colours are tokens; nothing special |

### 6. SetupCard and the fact popovers

| Element | State | Where, and the difference |
|---|---|---|
| Popover 392 px, radius 10, title 600, right of the card +4 px, clamped | missing | build on `src/ui/Popup.tsx` (anchor, focus, Esc). Check its radius and border tokens instead of literals |
| Rows of evidence with icon, meta and × "Not part of this" | missing | closest: evidence side of `Findings.tsx` (sources, commits, files). Reuse its row texts |
| × removes a source from a card | partial | `Propose{kind:Split}` (`Findings.tsx` "split into pieces") moves it to another card; there is no "not part of this" that lets the Lead sort it |
| Buttons Hand to Team / Leave It Alone / Review, Take Off the Board | missing | |
| Build / Tests popover: command input, "Try It", result rows | missing | `checks::suite`, `checks::run`, `counts` are there (section C) |
| Run popover: configurations, "Edit Configurations…" | missing | `commands.runConfigs()`; action `run.editConfigs` (`src/features/run/index.ts:807`) |
| Only you: paths with ×, input, Add | partial | `Delegation.protected` and `always_ask`; editor in `F/manage/EditDialog.tsx`, `Delegation.tsx` |
| Follows: CLAUDE.md with line count, docs, skills, Add a File… | missing | documents are read as plain docs; `.agents`/`.claude` are excluded; no line count |
| Tickets: counts, Read Again, Add a Folder or File…, connect a tracker | partial | sources list in `Reading.tsx`, `AddSource`, `refreshSources` (running only) |
| Left alone: folders with uncommitted files, old branches | partial | `Setup.untouched: CleanupLine[]` (`Review.tsx` shows it). "3 branches older than 60 days" missing |
| Focus stays inside; Esc closes and goes back to the card or fact | done by `Popup` | verify return to the exact card button |

### 7. SetupStarted

| Element | State | Where, and the difference |
|---|---|---|
| The same tab goes on as the running board | partial | now: setup tab closes, `factory.board.open` + `factory.lead.open` (`factory.setup.started`) |
| Strip 34 px "Started just now. Your files and branches are as they were." | partial | `Notes.tsx:48-63`: "{n} files were added in .openidea/factory/. Nothing else in the project changed.", until dismissed or restarted |
| "What Was Found ⌄" opens the facts again | missing | `setup.json` stays on disk, but `Open::setup()` (`H/discovery.rs:87`) hides an accepted review, so `factory_setup` returns `None` after the start |
| "Undo the Start…", Dismiss | missing | |
| Strip stays for the first day / until the first task is finished | missing | needs a kept flag; `started` is in memory only |
| Tag "Next" on the second card, "The Lead is writing its checks" | done | `CardTag`, `line` |
| Testing empty: "Work comes here when a Builder hands it over." | missing | no empty text for Testing (`Board.tsx:420-440`) |
| Lead: "You started the team.", placeholder "Message the Lead" | partial | `activated()` posts "Taken over from the project's history: …" on each task |
| Status "1 task" | done | `FactoryActivity` |
| View "Factory" in the bar | other area | the app says "Health" (`workViews.ts`) |

### 8. SetupUndoLight

| Element | State | Where, and the difference |
|---|---|---|
| Dialog 440 px, "Undo the start?", rows Removed / Stays, Cancel has the focus | missing | `Dialog` primitive; `TurnOff.tsx` is the model for the code |
| Removes the folder, the team's copies and what it wrote | missing | see C.7 |
| Back at the plan, toast "The factory is gone. orders is as it was." | missing | needs `accepted_ms = None` on the kept review |

### 9. SetupNoGit

| Element | State | Where, and the difference |
|---|---|---|
| Title bar "No Git Repository" | done | existing branch widget |
| "Create a Repository and Continue ⌘↵" | missing | reading already works without Git and says "The project is not in Git yet" (`discovery.rs`). Nothing creates one for an existing project |
| "Not in Git", "The first commit takes 214 files, without bin, obj and .env." | missing | count + ignore list: no generator of a `.gitignore` anywhere in `C/ide-vcs` |
| "Choose Files…" | reuse | `ConfirmDialog` in `src/features/github/share/shareProject.tsx:100-205` lists files with checkboxes and a message. It belongs to another feature: move it to a shared place or offer it as an action |
| Later: "The repository is made. Starting adds one folder, .openidea/factory." | missing | |

### 10. SetupRemote

| Element | State | Where, and the difference |
|---|---|---|
| Crumbs "shop-server › orders" | partial | `FactoryCrumbs` (`Status.tsx`) shows the project only and needs a factory |
| "Install Claude Code and Continue" | missing here | the command exists: `agentCliInstall(provider, approvedCommand, request)`; runs on the project's host, so it works over SSH |
| "Another Agent…" | missing here | `AgentList.tsx` in the agents feature |
| "On shop-server over SSH", "The team lives there and goes on while this computer sleeps." | partial | texts in `HostChoice.tsx`; `HostChoice` itself is not in the design any more |

### 11. SetupTool

| Element | State | Where, and the difference |
|---|---|---|
| Build: amber ".NET 9 is missing"; Tests "can't run yet" | missing | `ide_sdk::dotnet::status(root)` gives sdks, `--version` fit and `global.json`. Only .NET has this; other tools are seen as exit 126/127 (`checks::could_not_run`) |
| Popover with the command that installs it, Install / Not Now | reuse | `InstallDialog` and `commandIn` (`MissingRunner.tsx:106-125`), run by `terminal.runLines`. No code knows `dotnet-install --channel 9.0` |
| Start stays possible | done | nothing blocks on checks |

### 12. SetupFailing

| Element | State | Where, and the difference |
|---|---|---|
| Tests: amber "2 of 311 fail" | missing | `checks::counts()` gives passed and total |
| Rows with test name and reason | missing | no parser names the failing tests, only counts. Coverage/flow parsers do not help |
| First card "Repair 2 failing tests" | missing | a found card without evidence of its own; needs a new origin |
| "no task is blamed for them" | done | `landing.rs` `known_suite` / `worse` compare with main before (section C) |
| "Try Again" / "Leave Them" | missing | |

### 13. SetupNothing

| Element | State | Where, and the difference |
|---|---|---|
| "One question left", no Start until it is answered | missing | `plan_of` fills the goal from the first open card; an empty goal blocks (`blockers`) |
| Amber question card "What should come first?" with two answers | partial | `SetupQuestion{question, options, answer, note}` exists, shown in `Review.tsx` as a choice, always with an answer |
| Free text "Say what should come first" makes card #1 | missing | no edit adds a card (`SetupEdit` has none) |

### 14. SetupNarrow

| Element | State | Where, and the difference |
|---|---|---|
| Ghost button "Ask the Lead" when the Lead window is closed | missing | `toolWindowService().show(AGENTS_WINDOW, true)` |
| Grid folds to fewer columns | missing | CSS of the new grid, `auto-fit` |
| Board scrolls sideways, Done strip sticks | done | `board.module.css` `.lanes`, `.rail`. Column min is 180 px in the app, 240 px in the canvas: keep the app's |

---

## B. Seams (current, copied)

### TypeScript
```ts
// F/setup/store.ts
export type SetupStep = "read" | "check" | "review";
interface SetupState { setup: Setup|null|undefined; step: SetupStep; shown: string|null; busy: boolean;
  error: string|null; moved: boolean; stopped: boolean; before: Pick<Setup,"limits"|"team"|"delegation">|null }
loadSetup(): Promise<Setup|null>; startSetup(start: SetupStart): Promise<Setup|null>;
editSetup(edit: SetupEdit): Promise<boolean>; cancelReading(): Promise<void>; acceptSetup(): Promise<boolean>;
blockers(setup: Setup): string[]; planned(setup): FoundTask[]; delivered(setup): FoundTask[]; startSetupStore(): () => void
// F/client.ts
setupStart(start: SetupStart): Promise<Setup>; setup(): Promise<Setup|null>; setupEdit(revision: number, edit: SetupEdit): Promise<Setup>;
setupCancel(): Promise<void>; activate(revision: number): Promise<void>; hosts(): Promise<FactoryHost[]>;
turnOff(): Promise<void>; kept(): Promise<boolean>; turnOn(fresh: boolean): Promise<void>
// F/board/tabs.ts
export const BOARD = "factory.board"; openTab(kind: string, focus = true); openFor(hasOpened: Set<string>, project: string);
closeAll(): Promise<void>; keepTabs(): () => void
// F/board/Lane.tsx  (usable without a factory, as Coming() in Board.tsx does)
export interface LaneProps { project; lane: LaneModel; title; count: number|null; note?; empty?; ghosts?; now; selected: number|null;
  tabbable: number|null; stale; unsized; still; holders: ReadonlyMap<number,Holder|null>; asks; stuck; arrived; headerAction?; footer?;
  onOpen; onSelect; onMenu; onGrab?; onHand?; onDrop? }
export function DoneRail({ cards, title, counted, onOpen, onBack })
// src/platform/actions.ts:151
export function retitleAction(id: string, title: string | undefined)
// agents, install on the project's host
agentCliInstall(provider: string, approvedCommand: string, request: RequestId): AgentCliInstallResult   // Installed | NodeRequired | Error{code}
agentLoginSpawn(id: string, cols: number, rows: number, onEvent: Channel<AgentLoginEvent>): TerminalInfo
```

### Rust
```rust
// C/ide-factory/src/model.rs
struct SetupStart { idea: Option<String>, kind: Option<String>, sources: Option<Vec<String>>, host: Option<String> } // host is never read
enum SetupEdit { Correct{correction,apply:Option<bool>}, Answer{question,option:u32}, Accept{task,accepted}, EditTask{task,title,size,priority},
  SetLimits{limits}, SetTeam{team}, SetDelegation{delegation}, SetPlan{plan}, SetKind{kind}, Skip{source}, Unsure{correction},
  Propose{kind,tasks,note}, AddSource{path} }
struct Setup { id, revision, idea, reading, sources: Vec<Source>, found: Vec<FoundTask>, corrections: Vec<Correction>, questions: Vec<SetupQuestion>,
  kind, host, plan: Plan, delegation: Delegation, team: Vec<RoleSetup>, limits: Limits, files: Vec<SetupFile>, skills: Vec<Skill>,
  untouched: Vec<CleanupLine>, external: ExternalMode, error: Option<String> }
struct FoundTask { id: String, title, size, priority, state: FoundState /*ToDo|Started|Delivered|Verified*/, origin: String, who: String,
  sources: Vec<ExternalRef>, commits: Vec<String>, checks: Vec<String>, partial: bool, accepted: bool }
struct Source { id, title, detail, state: SourceState /*Waiting|Reading|Done|Skipped|NotSignedIn|Failed*/, read: u32, total: Option<u32>, last_ms, changes }
struct Delegation { goal, may_change, by_request, protected, always_ask, auto_land: bool, branch, lead_may_add_tasks, lead_may_add_specialists, landing: LandingMode }
enum LandingMode { Merge /*default*/, PullRequest { target: Option<String> } }
struct Limits { spend_usd, cpu_cores, memory_gb, disk_gb, builders: u32, testers: u32, review_ms }
struct Mirror { kind: MirrorKind /*Assigned|Following*/, key, status, category, issue_type, assignee, updated, pull_requests, comments, gone }
struct Workspace { state, path: Option<IpcPath>, branch: Option<String>, note, running }          // on TaskRecord, not on TaskCard
// C/ide-factory/src/setup.rs
struct Review { setup, evidence, edits, understood, machine, accepted_ms: Option<f64> }            // <data>/setup.json, whole file, 0600
Review::{new, load, save, conclude(&Rules), edit(revision, edit, &Rules), acceptable(revision), source(id)}
// H/discovery.rs
Discovery::{start(host, window, &paths, SetupStart), edit(&paths, revision, edit), cancel(&paths), current(&paths), accept(host, window, &paths, revision)}
// C/ide-factory
engine::begin(title, &Setup, now) -> State;  start::taken_over(id, &FoundTask, now) -> TaskRecord;  engine::activated(c, &Setup)
engine::mirror::sync(c, Vec<MirroredTicket>);  mirror::hand_to_team(c, id);  FactoryAction::{HandToTeam{task}, StartReview{pull_request}, SetAside, TakeBack, CleanUp}
// H helpers to reuse
git::detached(root, path, commit); git::drop_checkout(root, path); git::identity(root); git::commit_all(dir, message)
checks::suite(dir) -> Option<String>; checks::install(dir) -> Option<&str>; checks::run(dir, line, sandbox, limit, cancel) -> Ran
checks::counts(output) -> Option<(u32,u32)>; checks::could_not_run(&Ran); confine::check(&Places, dir)
landing: struct Suite { commit, command, passed, counts } in <data>/suites.json (private: suites, known_suite, remember_suite, worse)
mirror::read(host, root, prs, cancel)      // the running board's reader; needs only host and root
versions::set_aside(root, stamp)
```
Commands (`C/ide-host/src/ops/factory.rs`): `factory_setup_start` (trusted), `factory_setup` (always), `factory_setup_edit` (trusted), `factory_setup_cancel` (always), `factory_activate(revision)` (trusted), `factory_hosts`, `factory_turn_off`, `factory_kept`, `factory_turn_on(fresh)`.
Event: only `IdeEvent::FactoryChanged { revision: 0, tasks: [] }`; the UI then reads the whole `Setup` again. `progress()` is in memory only.

---

## C. Backend needs

### C.1 How reading works today
- Order, strictly one after the other: commits, worktrees, docs, checks, notes, (added), sessions, github, jira, azure, agent.
- Saved and told after every source. Corrections are kept as a list of edits and applied again after each source, so they survive reading.
- No time limit on trackers. Only the agent has one (180 s).
- Accept refuses while reading (`acceptable`). The design also starts only when it is ready: fine.

### C.2 To correct while it is read
- `Review::at(revision)` refuses every edit whose revision is not the newest, and each finished source raises it. A person's click will often fail with `OutOfSync`, and `store.ts:86-99` then shows the newer review and drops the click.
- Needed: accept edits that name their target by id at any revision while the target exists. Keep the strict revision for `accept`.
- `editSetup` also ignores a second edit while one is on its way (`busy`): quick clicks are lost.

### C.3 What a found card needs
Add to `FoundTask` (or a new struct): column, whose (`team | person | other`), reason line, order, branch, worktree path, uncommitted file count, commit count and last date, session id, pull request (id, author, review asked, open threads), Jira status/category/assignee.

| Data | Today |
|---|---|
| Branch, uncommitted files | `WorktreeFact { branch, dirty }`, used in `cards.rs`, dropped in `card()` |
| Last commit date, count on a branch | `CommitFact` dates; "ahead of main" is not computed |
| Session: agent, dates, title | `SessionFact` |
| Assignee | not in `TicketFact`; the running reader has it (`Mirror.assignee`) |
| Pull requests of others, review asked | `H/reviewing.rs:40-45` (running board, Azure DevOps only) |
| Comments to answer on own pull request | running board only |

Assigned tickets: setup reads Jira by the project keys that commits and conversations name (`discovery/trackers.rs`); the board reads `assignee = currentUser()` and followed ones, and only when `.openidea/workflow.toml` has `[jira]` (`H/mirror.rs`). The two show different tickets. Use the board's reader in setup too.

### C.4 Whose a card is after the start
- **Today every accepted open card becomes the team's**: `begin()` puts each into Planned (`start.rs:25-29`). The design: only team cards; own cards stay the person's.
- Column is always Planned or Done; branch, worktree, pull request and `card.ticket` are not set. `external` is set, and for Jira it counts as owned (`mirror.rs:23`), so the same ticket does not appear twice.
- What can carry an own card:

| Kind | Mechanism | Fits? |
|---|---|---|
| Jira ticket | `Mirror` Assigned / Following | yes, as it is |
| Colleague's pull request | review card, `StartReview{pull_request}` | yes, Azure DevOps only |
| Branch only, conversation only, own pull request without a ticket | none | **no**. `Mirror.key` is a Jira key; `sync` marks each mirror whose key is not in the search as `gone`; `unchanged`, `ticket()`, `hand_to_team` ("Jira ticket …" as goal), `Refs`, `Ticket` and `files.rs` all assume Jira |

- Smallest way: new `MirrorKind`s (`Branch`, `Conversation`, `PullRequest`) and skip them in `sync`, `unchanged` and `ticket()`; or a separate field `own: Option<OwnWork>`. A separate field touches less Jira code.
- Work on an existing ticket is linked already for running boards (`engine/worked.rs`, `H/worked.rs`: conversations, branches, commits, pull requests by key). Its reading can feed C.3.

### C.5 "Goes on from your 6 commits, in its own copy"
- A Builder's worktree starts on `review::base_ref` = the factory's branch, or `origin/main` in pull-request mode (`runner.rs:1334-1370`).
- If `workspace.branch` names an existing branch, the worktree checks out **that branch itself**, or is refused/reused when it is checked out elsewhere. That breaks "Your branch stays as it is".
- Needed: a start commit on the record, and a new branch from it. Uncommitted files (3 files of the conversation) are not in any commit: decide whether they are copied.

### C.6 Trying main
- Copy: `git::detached(root, <worktrees>/setup-main, commit)`; remove with `drop_checkout`. `mod.rs` `trial()/try_candidate()` is the closest existing use.
- Packages: `checks::install` + `Repo::clone_dependencies` (see `landing.rs` `packages()`).
- Tests: `checks::suite` + `checks::run` in the sandbox of `confine::check`, 20 min limit.
- Result: write it with `remember_suite`; then the first landing finds main's result by commit and command and blames nobody. `start_over` already moves `suites.json` away. `Suite` is private to `landing.rs`.
- **Two detectors disagree**: setup uses `discovery/files.rs facts()` (`ProjectFacts.tests`), landing uses `checks::suite`. `facts()` knows a `.csproj` at the root (`files.rs:216`), `suite` knows a `.sln`/`.slnx` at the root. Neither looks into `src/`. Use one.
- Build command: nobody detects one. No failing-test names: only counts.
- A command corrected by the person has nowhere to live: landing always calls `suite()`. It needs a field in the agreement (`files.rs` CONFIG) that landing, the Tester's tool (`tools.rs:1218, 1285`) and setup read.
- Trust: running the project's build before Start runs its code. `factory_setup_start` requires trust already.
- Cost: time and disk before the person agreed to anything. The owner's notes recommend yes.

### C.7 Undo the start
Turn Off keeps everything (record, files, worktrees, versions). Start Over sets the record aside under `replaced/<ms>/` and renames branches `factory/*`. Neither removes anything. A true undo has to:

| Remove | Where | Exists? |
|---|---|---|
| Stop members, close sessions | `Running::shut`; `reseat` + `archive` in `mod.rs start_over` | yes |
| Record, proof, runs, `suites.json`, `landing-*`, `sources.json`, `project.json` | `<data>/` | moving aside exists, deleting does not |
| `.openidea/factory/` | `files.rs set_by` moves aside | no removal. Only remove files the factory wrote; keep what the person changed |
| Worktrees and branches of tasks | `versions::set_aside` covers `factory/*` only | **branches named after a ticket (`fix/CRT-…`) are missed** |
| Refs of versions and candidates | `set_aside` renames | no removal |
| `.git/openidea-factory-<key>.json` | `Owner::give_up` | yes |
| Boot service | `sync_boot` | yes |
| `accepted_ms` back to `None` | `setup.json` | no |

Not undoable: a pushed branch, an opened pull request, a comment in Jira, a version merged into main. So offer it only until the first of these or the first finished task, and say which happened.
In `Merge` mode the agreement folder is committed with each version (`landing.rs with_own_files`): after one landing, Undo would have to change main.

### C.8 Finished work
| Design | Setting | Default today |
|---|---|---|
| Pull request to main | `LandingMode::PullRequest { target: None }` | set only when origin or workflow is Azure DevOps (`discovery/files.rs by_pull_request`) |
| Merged into main | `Merge` + `auto_land: true` | every other project |
| You decide each time | `auto_land: false` (`goal.rs asks_first`) | only through the setup question "land" |

- **Pull requests are opened in Azure DevOps only**: `review.rs ado()` fails with "The project's origin is not an Azure DevOps repository: pull requests are opened there". For GitHub, GitLab, and projects without a remote the entry must be off with that reason, or be built.
- With `PullRequest`, `auto_land` still decides whether the person is asked before the pull request is opened. Say which of the two the menu sets.

### C.9 Limits
Default depends on the machine (`default_limits`): about 24 GB and more gives 3 Builders, 2 Testers; 16 GB gives 2 and 1. $40 always. So the designed default "3 Builders, 2 Testers, $40" is not always the checked entry; a fourth, current entry is needed.

### C.10 Agent and Git
- Install: `agent_cli_install` (npm into a folder of the IDE) works on this computer and over SSH, because it runs on the project's host. Needs Node there, else `NodeRequired`. The caller must pass the exact `cliInstallCommand` the provider reports.
- Sign in: `agent_login_spawn` runs in a terminal of the IDE; over SSH a browser sign-in needs the code flow.
- Only `claude` can do the understanding (`ask_agent`); without it that source is skipped and Start stays possible. `default_team()` names Claude models.
- Git: `ide_vcs::init` and `begin_at()` exist, for new projects only; it makes an **empty** first commit and leaves the person's files uncommitted. Worktrees made from it would be empty. For an existing project: init, ignore list, `git add` of the chosen files, commit with `git::identity`.
- "Without bin, obj and .env": `is_secret_file` (`evidence.rs`) knows secrets; build folders need a list per stack.

### C.11 The Lead before the start
No agent holds a conversation during setup. The design needs one that only reads, answers, and proposes edits as `SetupEdit`s. Two honest steps:
1. Lines written by the program from `Understood` (what, users, order, reason) and events of reading. No composer.
2. A read-only session with tools that make `SetupEdit`s; its talk is kept in `setup.json` and handed to the factory's Lead at the start.

---

## D. Files touched

| File | Lines | What changes | Contended |
|---|---|---|---|
| `F/board/Board.tsx` | 585 | start page and plan in `BoardEditor`, Testing's empty text, ghosts | **yes**: board area |
| `F/board/Card.tsx` | 426 | refs, tags, own card, setup menu | **yes**: board, ticket areas |
| `F/board/card.module.css` | 346 | tags, own card | yes |
| `F/board/tabs.ts` | 78 | Work without a factory | **yes** |
| `F/board/activate.ts` | 332 | `when` of `factory.board.open`, context `factorySetup` | yes |
| `F/board/Status.tsx` | 156 | crumbs with the server, setup texts | yes |
| `F/board/Lead.tsx`, `F/place/source.tsx`, `place/context.ts`, `place/Conversation.tsx` | 180, 180, 194, 298 | Lead without a factory | **yes**: Lead area |
| `F/board/Notes.tsx` | 172 | the strip after the start | yes |
| `F/setup/SetupTab, Reading, Findings, Review, HostChoice` | 108, 287, 548, 485, 220 | replaced; keep `FilesDialog`, evidence rows, `limitRows` | no |
| `F/setup/activate.ts`, `store.ts`, `SetupStatus.tsx`, `tabFollows.ts` | 163, 193, 21, 57 | title, open `BOARD`, no steps, texts | no |
| `F/setup/setup.module.css` | 978 | mostly dead afterwards; `pnpm knip` does not see unused CSS | no |
| `F/manage/settingsPages.tsx` | 132 | first page without a factory | yes: settings area |
| `F/sample/setup.ts`, `sample/scenes/setup.ts` | 361, 274 | scenes for the 15 artboards | no |
| `F/client.ts`, `src/bindings.ts` | 145, generated | new commands | yes |
| `src/platform/locales/text/en.json`, `zh.json` | – | about 90 new texts, old ones out | **yes**: everyone |
| `C/ide-factory/src/model.rs` | 3191 | `FoundTask`, `Setup`, `SetupEdit`, own-work card | **yes** |
| `C/ide-factory/src/setup.rs`, `setup/cards.rs`, `setup/evidence.rs` | 1025, 938, 438 | C.2, C.3 | no |
| `C/ide-factory/src/engine/start.rs`, `engine/mirror.rs` | 198, 201 | C.4 | mirror: yes |
| `C/ide-factory/src/factory.rs`, `files.rs` | 955, 906 | undo, commands in CONFIG | yes |
| `H/discovery.rs`, `discovery/files.rs`, `discovery/trackers.rs` | 1302, 571, 345 | C.1, C.3, C.6 | no |
| `H/landing.rs`, `H/runner.rs`, `H/mod.rs` | 750, 2559, 765 | share `Suite`; start commit; undo | runner: **yes** |
| `C/ide-host/src/ops/factory.rs` | 521 | new commands + `domain!` | yes |
| `docs/{en,zh}/guide/software-factory/start.mdx` | – | names "Set Up a Software Factory…" (en:8, zh:8) | no |

The same button "Set Up a Software Factory…" stands in four more places that run `factory.setup.enable`: `Plan.tsx:37`, `Lead.tsx:127`, `design/DesignEditor.tsx:65` ("Set Up a Factory…"), `manage/ManageTab.tsx:90` ("Enable Factory"). `Inspecting.tsx:129` names it in a text.

---

## E. Tests that will break or need new expectations

| Test | What it asserts |
|---|---|
| `F/board/tabs.test.ts:55` | no tab for a project without a factory (stays true until begun) |
| `F/board/tabs.test.ts:101` | the tab is taken away when the factory is gone: conflicts with Undo, which goes back to the plan in the same tab |
| `F/setup/tabFollows.test.ts:25,34,44,55` | the `factory.setup` tab follows to another window |
| `F/setup/setup.test.tsx:60` | an edit after a conflict is not repeated |
| `F/setup/setup.test.tsx:87` | accept waits for required answers |
| `F/setup/setup.test.tsx:98-104` | `setup` is `null` after the start: "What Was Found" needs it |
| `F/setup/setup.test.tsx:107` | `started` is null when an existing file changed |
| `F/setup/setup.test.tsx:205,215,233` | steps, the keyboard answer, `limitRows` |
| `F/board/TurnedOff.test.tsx:40` | Start Over runs `factory.setup.enable`: that action will no longer start reading |
| `F/board/Lead.test.tsx:63-77` | no Lead text and no status without a factory |
| `F/board/Board.test.tsx:294,305` | ghosts while Jira is read; first-day text |
| `F/board/Status.test.tsx:19-33` | counts (only if own cards count) |
| `e2e/factory.spec.ts:9,24-26` | scenes `Welcome NewFactory Enable Rebuild Activation HostChoice QuipuLinked` open without page errors |
| `e2e/factory-board.spec.ts:123` | first day and first reading of Jira |
| `C/ide-factory/src/setup/tests.rs:194` | an older revision is refused and changes nothing |
| `C/ide-factory/src/setup/tests.rs:432` | Azure DevOps suggests landing by pull request |
| `C/ide-factory/src/factory/tests.rs:141,153,396,578,611` | what `activate` takes over and refuses |
| `C/ide-factory/src/engine/tests/on_word.rs:352` | tasks begun before the start |
| `H/discovery/tests.rs:216,230,282,297` | stopping keeps; no Git says so; first commit of a new project; the person's files stay theirs |
| `C/ide-host/tests/integration/factory.rs:255-690` | the whole life through `activate` |
| `src/platform/locales/textCatalog.test.ts` | every new text in en and zh, none left over |

No test names "Enable Software Factory…" or "Set Up a Software Factory…". There is no e2e spec for setup beyond opening the scenes.

---

## F. Cannot be built as designed

| Design | Why | Suggestion |
|---|---|---|
| "Claude Code, signed in" on the start page | sign-in shows only when the agent runs | say "Claude Code is installed"; report a failed sign-in where reading asks the agent |
| "Pull request to main" outside Azure DevOps | no other provider is implemented for the factory | entry off, with the reason |
| Names and reasons of failing tests for every stack | only counts are parsed | names for .NET and Jest/Vitest first; else "2 of 311 fail" and the log |
| ".NET 9 is missing" with a ready command, for any tool | only .NET reports its SDK, and no installer is known | show the tool's own error and the command field empty |
| Undo that leaves nothing, at any time | pushes, pull requests, Jira comments and merged versions stay | offer it until the first of them |
| "The folder … removed" when the person edited a file in it | their work would be lost | keep that file and name it |
| Drafted checks and reasons without an agent | they come only from `ask_agent` (`claude` only) | without it: checks from ticket boxes, reason = `origin` |

## G. Traps

1. **Card ids.** `Lane`, `Card`, `data-card`, drag, selection and `useFactory.selected` use numbers; found cards have string ids (`branch:…`, `doc:…`) and there is no `#n` before the start. Map them to negative numbers in the UI, or number them in the host.
2. **`Card` takes a `TaskCard`** with about 35 fields. Build one adapter `found > TaskCard` instead of a second card component; the text must be ready for a card without a number (`Refs` writes `#${card.id}`).
3. **`factory.setup.enable` starts reading at once.** The design asks first on the start page. `TurnedOff` (Start Over) relies on the present behaviour.
4. **A kept record blocks the start.** With `factoryKept`, Work shows `TurnedOff`; Find, Settings and the start page must respect it.
5. **`factoryChanged` with revision 0** is used for setup and for the factory. `store.ts:180` reloads the setup only when one is open.
6. `SetupStart.host` is sent by `HostChoice` and never read by the host.
7. **`setup.json` is written whole** after every source and edit. With large histories and more frequent progress this gets slow; keep progress in memory.
8. The accepted review is refused for every later edit (`accepted_ms`), so "What Was Found" after the start is read-only, or its edits must go to the factory's own settings.
9. SetupNarrow is titled 1000 px, but the picture is 1440 px with the Lead closed. Check 1000 px by hand.
10. "nothing is changed before you start" stops being true once a copy of main is built: a worktree appears in `git worktree list`, and in no-Git projects a repository is made. Word it: "Your files are not changed."
11. The canvas says "Merge Into main"; the setting is the branch in `Delegation.branch`, which is not always `main`.
12. `New Factory Project` (a sentence, `idea`) uses the same `Setup`, store and `Review.tsx`. Removing the review step breaks it unless it gets the new page too. It is not in these artboards.
13. The Quipu case (`external: inspect`) skips all sources and can never start. The start page needs a text for it.
14. Tab restore: `BOARD` is `restorable` and `keepAlive`; after a restart in the middle of setup the tab must come back on the plan.

## H. Open questions for the owner

1. Which agent talks before the start: written lines (C.11 step 1) or a real read-only Lead (step 2)?
2. May the project be built and tested before Start? (The notes recommend yes.)
3. Does a handed-over branch with uncommitted files take those files along?
4. GitHub projects: is landing by pull request to be built now, or is the entry off there?
5. Should `New Factory Project` move to the same page, or keep today's review?
