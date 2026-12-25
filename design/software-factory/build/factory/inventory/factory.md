# Inventory: the Factory tab merged with Health

Read-only comparison, 23 Dec 2026, working tree of the repository (branch `dogfood`, uncommitted changes included). Nothing was run.

Paths: `F/` = `src/features/factory/`, `M/` = `F/manage/`, `B/` = `F/board/`, `P/` = `F/place/`, `E/` = `crates/ide-factory/src/`, `H/` = `crates/ide-host/src/factory/`.
Status: **done** / **partial** / **missing**.

Which pictures count
- `shots2/all/all-<Name>.png` for all but one. `all-FactoryLimitsNarrow.png` was rendered at 1440 px and shows the wide page: use `shots2/narrow/FactoryLimitsNarrow.png` (900 px).
- `shots2/factory/walk/*.png` is from an EARLIER round (11:37): two-line Health block at the top of the section list, "Open Health" in the Lead window, tab count 2, `#52` in place of ticket keys, a floating toast. Use it only for the bodies of edits, versions, skills and sources, which have no artboard. The canvas source (13:24) wins.
- `shots2/wide/<Name>-1100.png` and `-900.png` are current.

## 0. The structural change

| Today | Design |
|---|---|
| Health is a view of the Work tab: `registerWorkView({ id: "health", … })` `M/activate.ts:139` | One view "Factory", last in the row, holds Health and the seven other sections |
| Factory is an editor tab of its own: kind `factory.manage` (`M/state.ts:61`, registered `M/activate.ts:131`) with `ManageTab` | No separate tab |
| Retrospective is a section id that jumps to the Plan tab (`M/activate.ts:179`) | No section. Its times, models and "found late" are "Looking back" in Health; its proposals join "The Lead suggests" |
| Limits, team and delegation are edited in dialogs (`M/EditDialog.tsx`) | Edited in place, with Save and Cancel in the head |
| No message box on the page; no rule can be reworded | A talk box under Health; rewording in place; proposals that come from a message |

## 1. Artboard by artboard

### 1.1 View row and section list (all 20 artboards)

| Element | Status | Where, and the exact difference |
|---|---|---|
| Order Board, Standup, Design, Browser, Factory | partial | `B/workViews.ts:13-19`: last is `["health", "Health"]`. Title must be "Factory" |
| Never overflows, never shrinks | missing | `useOverflow` `B/WorkBar.tsx:37-73` drops the LAST tabs first, so this one goes first. It needs a pinned tab beside the current one |
| Count chip: min-width 16, h 16, pad 0 4, r4, 11/16, `--fg-strong` on `--info` 22 %, tabular, only when > 0 | missing | `B/WorkBar.tsx:141` draws a 6 px dot. `WorkViewEntry` has `dot` and `tone`, no count |
| Tooltip "Health: 3 suggestions" / "Health: 1 suggestion"; without any: "Health, limits, team and versions" | partial | `healthDot` `M/healthNumbers.ts:213` gives "The Lead has suggestions" or null |
| Accessible name "Factory. Health: 3 suggestions" / "Factory" | partial | The name is the title plus an `<i role="img" aria-label>` |
| A click reopens the section it was left at, the first time Health | missing | `useSection` starts at "usage" and is not kept; `B/view.ts:36` keeps only `view` and `doneOpen` |
| Anything named Health always lands on Health | partial | Goes to the view (`openWorkView("health")`); must also set the section |
| Search the History stays in the view row (designer's note, not drawn) | partial | In the tab's own header `M/ManageTab.tsx:101`. The view row has a slot for a view's controls: `slot` of `WorkBar`, class `.own` |
| Section list 212 px, pad 8 6, right border; rows 28 h, pad 0 8, r5, gap 8, icon 16 | partial | `M/ManageTab.tsx:115`, `M/manage.module.css`: other sizes |
| Order Health, Limits and use, Team and delegation, Access given, Your edits, Versions, Skills, Sources | partial | `M/state.ts:58` `["usage","team","edits","versions","retro","access","skills","sources"]`: no health, retro too many, access in another place |
| Icons pulse, gauge, people, lock, edit, commit, bulb, layers | partial | `src/ui/icons.tsx` has people 453, lock 472, edit 487, commit 712, bulb 499, layers 412. No pulse, no gauge (`toolwindow-profiler` 617 is what `P/source.tsx:112` uses for limits) |
| One tab stop; ArrowUp, ArrowDown, Home, End move and open | missing | Plain buttons, each a tab stop |
| Counts: health = open suggestions; limits = 1, amber, only when processor, memory or disk is at its limit; edits = unassigned | partial | `waiting()` in `M/ManageTab.tsx`: edits right; usage counts limit DECISIONS; access counts active grants (design: no count) |
| Tooltips: "3 suggestions wait, 7 rules in effect", "Memory at 73%, $25.50 spent today", "Memory is at its limit, 2 starts wait", "1 edit of yours the team has not taken up yet" | missing | Parts exist: `tightest`, `ringText`, `spendNow` in `M/limits.ts`. The number of rules in effect is only in `Health`, not in the snapshot |
| Empty states "Reading the factory…", "This project has no factory" + button | done | `M/ManageTab.tsx:81-92`. The Work tab has its own no-factory state, so check which one shows |
| Notes: read by another tool; "{host} is out of reach. This is a copy for reading." | done | `M/ManageTab.tsx:105-112`; must move with it |

### 1.2 Page frame

| Element | Status | Difference |
|---|---|---|
| Page max 1040, left aligned, pad 8 16 16, gap 8, container inline-size | partial | `M/Health.module.css:11` `.page` and `M/manage.module.css` have their own widths |
| Head: h1 13/600, fact 12 muted with ellipsis, actions right, min-h 28 | missing as one part | Health has `.top`; the others `<Section title note action>` (`M/parts.tsx:6`) |
| Tables: head 24 h, rows 25 to 30 h, gap 12, pad 0 6, hover | partial | `.table` in `M/manage.module.css`, taller rows |
| Tiers on the page: 700, 640, 520, 400 | partial | Only 980 and 720 (`M/manage.module.css:882, 889`) |
| Section list becomes a 44 px icon rail at view width 700 or less; name in the tooltip; count becomes a 6 px dot top 3 right 3 | missing | |

### 1.3 Factory, FactoryLight, FactoryOpen, FactoryBoard, FactoryApplied

| Element | Status | Where, and the difference |
|---|---|---|
| h1 "Health" | done | `M/Health.tsx` HealthPage |
| Period button "Last 7 days" | partial | `RangeMenu`, `RANGES`. Today's "This week, 17 to 23 December" already is the last seven days (`SPANS.thisWeek`, days 7, end 1): same data, other label; the dates go to the tooltip |
| Menu "Show Health of": Last 7 days, Today, separator, "Look-backs", one item per look-back ("Tasks #33 to #41, yesterday") | partial | Has This Week, Last Week, Last Two Weeks, Last Four Weeks. Today and the look-backs are missing; the last three are not drawn |
| Five tiles joined in one strip, r8, borders between, pad 6 10 7 | partial | `.tiles` has gaps and separate boxes |
| Bars 4 wide, gap 2, max 18, peak in full hue, others 45 % | partial | Same data and `TALLEST = 18`; check width and mix |
| Done "7 tasks" / "5 at first try" | partial | Note says "5 went through first time" (`M/healthNumbers.ts` tilesOf) |
| Sent back "6 times" / "4 for a missed edge" | partial | "6 of 14" / "4 for the same reason". `sentBack` counts TASKS, so "times" would be a wrong unit. The name of the reason is not sent |
| Restarts "2" / "in a long test run" | partial | Note "both in one task". What it was doing is not sent |
| Wait for a Tester "38 min" / "at worst 61" | partial | Note "on average, 61 at worst" |
| Asked you "11 times" / "5 for one thing" | partial | Note "5 for the same permission" |
| "The Lead suggests", fact "Each changes one thing, and can be taken back" | partial | "Each one changes one thing, and can be taken back", plus a count after the heading that the design does not have |
| One bordered list, all rows folded, one open at a time | missing | `Suggestion` in `M/Health.tsx` is always open, with an evidence panel at the right |
| Folded row: min-h 46; badge 22 r6; title 600; count muted; task chips; second line = the exact words; yes button (secondary); chat; more; chevron | partial | `Head`, `LOOKS`, `frequency`, `TaskRef`, `YES` exist. Missing: fold, chat button, chevron. The yes button is primary today; the design makes it primary only when opened |
| Whole row is one button with `aria-expanded` | missing | |
| Opened: cause 13/20 max 72ch | done (text) | `causeOf` |
| Words block with green left edge and label "Adds a check to every new task" / "Changes a permission" / "Changes the team" | partial | `changeOf` draws a `+` line. New labels |
| "From the record: 4 of 12 tasks", Show All / Show Less over 3 | partial | `noteOf`, `Evidence`; all lines are shown |
| Evidence lines: icon 12, task link, whole text with code | partial | Text is cut with a tooltip; the task is plain `#n`, not a link |
| Bars by day (max 400; over 30 min in full colour) | done | `Evidence` with `e.ms`, `LONG_WAIT` |
| Yes / no labels | done | `YES`; "Keep Asking" / "Not Now" |
| More menu: Ask the Lead About It ⌘L, separator, the "no" | partial | The menu is "More Answers" with "Don't Suggest It" (not again for a month). See 5 |
| ⌘L on a row asks the Lead | missing | Check the key against `src/platform/keymaps/` |
| Toasts ("The check is in every new task.") with Undo | partial | `AGREED`: "New tasks get this check from now on" and so on |
| "Put off. It stays at the end of the list." with Undo | missing | Put off says nothing today (`M/Health.test.tsx:166` asserts that) |
| Put-off rows stay at the end of the same list, muted, Bring Back | partial | A block of its own "Put off" |
| Empty: "Nothing to suggest right now. The Lead writes here when something keeps happening." | partial | Longer sentence today |
| "Fixed by itself": rows as above, "Stop Doing That" only when it can be undone; opened: cause, tech code, note | partial | `Repair`, `repairWords`, `repeated`; always open. The rule for the button is the same (`lesson !== null`) |
| Toast "Stopped. The Lead will ask next time." | partial | "Stopped" / "Nobody is told this any more." The design's sentence is not true: nothing asks; the lesson is only not told |
| Lead window row, one link with a bulb "3 suggestions wait in Health" | partial | `B/HealthLine.tsx`: icon `code-link`, a sentence with a full stop, then a link "Open Health" |
| Context chip "Health" in the Lead window's box | missing | `P/context.ts:75` `WORK` leaves health out on purpose; tested `P/context.test.ts:97` |

### 1.4 FactoryRules, FactoryRulesLight, FactoryManyRules, FactoryReword

| Element | Status | Difference |
|---|---|---|
| Heading "In effect", fact "What every agent reads when it starts a task" | partial | "In effect, and what it changed". The fact is not true today: see 5 |
| `learned.md` link at the right with a tooltip | partial | `KeptIn` in `M/Health.tsx` shows the whole path at the top of the page |
| Search "Find a rule", only over 8 rules; no hit: "No rule says that. Ask the Lead below, it can make one." | missing | `SearchField` in `src/ui` |
| Groups over 4 rules: "How the team works", "How it reports to you", "What it must not touch", with counts | missing | No group in `Rule`, `HealthRule` or `Lesson` |
| Row: name, start of the text, date; chat and more on hover or focus (space kept) | partial | `Rule` shows title, metric, before/since and Remove. No text and no short name: `ruleTitle` is the proposal, or for a lesson its WHOLE text |
| Opened: whole text; "You decided it yesterday at 16:20. 3 tasks have run under it." | partial | `decidedBy` gives who and when. Tasks told: `Lesson.given`, for a lesson sent as `since.of`; not sent for the other kinds |
| Before/since numbers in one line | partial | `compared`, `measured`, `metricOf` exist, as a block |
| Show Less; More menu: Ask the Lead About It, Change the Wording…, Copy Text, Remove This Rule | partial | Only a Remove button |
| "Removed. It no longer applies to new tasks." with Undo | done | `removedOf`, `putBack` |
| Links in a rule show the host and an external icon, address in the tooltip | missing | `LinkedText` `F/shared/ui.tsx:242` |
| Reword in place: textarea, Save ⌘↵, Cancel Esc, "Applies from the next task. The Lead is told.", disabled when empty or the same, focus back on More | missing | No command changes the text of a rule |
| After it: "You changed the wording just now", counts from zero | missing | See 3 |

### 1.5 FactoryAsk, FactoryProposal, FactoryProposalLight

| Element | Status | Difference |
|---|---|---|
| Talk box under Health only: context "Health", placeholder, send 24, Enter sends, Shift+Enter breaks, quote chip, Esc or Backspace in an empty box drops the quote | missing | The parts are in the Lead window: `P/context.ts` `useBox`, `aboutOf`; `P/About.tsx`; sending = `act({ type: "askLead", text, about, proof })` |
| Chat button and ⌘L put the thing in THIS box | partial | `askLeadAbout` (`B/leadAsk.ts`) always opens the Lead window (`openBox`) |
| Last exchange over the box: "You: …", the answer, "Lead is reading it", "Open the Conversation" | missing | Data is in `factory.leadTalk` (`about`, `replyTo`, `deliveries`), but no message says it came from Health |
| "Not delivered yet. It is sent when the Lead answers again." | partial | Same state as `isHeldBack` in `P/Conversation.tsx`, other words |
| In the Lead window: "You 15:12, from Health", "About “…”: …", the answer with **Show in Health** | missing | The quote is shown over a message (`about.quote`); no origin, no button |
| Proposal rows first: chat badge, "New wording: …" / "New rule: …", "From your message, 15:12" | missing | No such thing in the engine |
| Opened: "You wrote: “…”", **Now** and **New wording** side by side with changed words marked | missing | No word diff in this area. `diffWords` in `src/features/vcs/cm.ts:378` is an editor extension, not a function on text. `@codemirror/merge`, already a dependency, exports a text diff (`presentableDiff`) |
| Use the New Wording / Keep the Old; Add the Rule / Not Now; their toasts with Undo | missing | |
| A newer proposal for the same rule takes the place of the older | missing | |

### 1.6 "Looking back" (end of Health)

| Element | Status | Difference |
|---|---|---|
| Fact "7 finished tasks, made today at 10:15" | partial | `Retro.done`, `Retro.toMs`; page `M/Retro.tsx` in the Plan tab |
| **Look Back Now**, tooltip "It is also made after every ten finished tasks and when the goal is met" | partial | `retroMake` (`M/Retro.tsx:215`). The tooltip is true: `look_back` in `E/engine/goal.rs`, constant `LOOK_BACK` |
| Notice "The Lead looked back at 7 finished tasks. It found nothing new to suggest." | missing | |
| Time rows: Building, Testing, Waiting for a Tester, Waiting for you, Building again | partial | `Retro.time[].what` are English host strings: "Building", "Testing", "Waiting to be tried out", "Fixing returns", "Waiting for you" (`E/retro.rs` make), and rows of zero are left out |
| Table Size, Model, Tasks, Sent back, Cost | partial | `RetroModel.work` is a string "Large tasks". `costUsd` is null as soon as ONE task is unknown, so "$19.05+" cannot be shown |
| "Found too late: slow photos on #40, fixed by CRT-741" | partial | `Retro.foundLate[]` is a ready English sentence |
| Not drawn: what came back, limits hit, access asked, costs per task, earlier retrospectives | app has more | `M/Retro.tsx` |

### 1.7 FactoryLimits, FactoryLimitsLight, FactoryLimitsNarrow, FactoryFull

| Element | Status | Difference |
|---|---|---|
| Fact "New starts wait at a limit. Nothing that runs is stopped." | partial | Said elsewhere, other words |
| One table: name, bar, In use, IDE, project, Reserved, Peak today, Limit | partial | `Meters` in `M/Usage.tsx` are cards with tall bars; `meterRows` `M/limits.ts:149` has use, reserve, peak and limit |
| IDE and project columns, two-tone bar | missing | `Usage.parts[]` splits by PLACE, not by what runs. See 3 |
| Rows Builders, Testers | partial | `placesOf` `M/limits.ts:225`; shown as `Places` |
| Rows Plan 5 hours, Plan week with "resets 16:10" | done (data) | `planRows` `M/limits.ts:323`; in the popup, not on the page |
| Row Spend "since 17 December" | partial | `Limits.spendUsd` is a limit "in all"; first day = first entry of `usage.days` with spend |
| Notes "2 starts wait", "#53 waits for one", "the next one waits" | partial | `usage.queue`, `queueText`, `reasonOf` |
| Reserved hatched, peak mark 1.5 × 12, legend 11 px with tooltips | partial | Bars have reserved and peak; no legend |
| "What uses it": OpenIDEA / project with sums, worktrees indented under the project | partial | `Held` and the popup's table are flat lists |
| "Finished tasks" Task, Version, Cost | done | `M/Usage.tsx:118`, titled "Cost of finished tasks" |
| "By day" Today first, 7 days, Spend, Cores, Memory | partial | Has Peak disk too, headings "Peak cores", "Peak memory" |
| "Record", repeated lines grouped and expandable | partial | Ungrouped, `M/Usage.tsx:327` |
| "Where the cleaned-up things went": receipts | app has more | `receipts`, not drawn |
| At the limit: amber row, count 1 at the section, ring full with a dot | partial | `toneOf` 100, `ringText`; the section count is missing |
| Decisions about a limit on this page | app has more | `M/Usage.tsx`; the design leaves them to "Waits for you" |
| Narrow: 700 drops Reserved and Peak; 640 one column; 520 drops IDE and project; 400 drops bar and legend | missing | |

### 1.8 FactoryLimitsEdit

| Element | Status | Difference |
|---|---|---|
| Edit turns the Limit column into fields (52 × 22, right aligned, unit after) and Builders/Testers into menus 1 to 5 | missing on the page | Reading and rules exist: `draftOf`, `readLimits`, `consequences`. The popup edits one value in its place |
| Error: red edge, tooltip "Type a number, or leave it empty for no limit" | partial | Texts in `readLimits`, also "{host} has 16 cores. Type 16 or less": keep |
| Cancel Esc, Save ↵, focus back on Edit | missing | |
| "The limits are changed. Nothing that runs is stopped." with Undo | missing | No notice and no undo for the person's own `setLimits`; undo = send the old `Limits` |
| Review date | partial | In `LimitsForm` today; the design has it in Team and delegation |

### 1.9 Limits popup (status bar)

| Element | Status | Difference |
|---|---|---|
| Popup 404 px, rows, plan, spend, queue | done | `M/LimitsPopup.tsx` |
| "editor, servers, agents" | partial | `whatOf` `M/LimitsPopup.tsx:344`: "editor, servers, index". Change only together with the measuring (3) |
| Change… opens the Limits section in edit mode | partial | `M/LimitsPopup.tsx:579` `editNow("limits")` = dialog |
| By Day and Task opens the Limits section | done, new target | `M/LimitsPopup.tsx:529` `openSection("usage", "days")` |
| Clean Up… opens the section and the dialog | partial | Opens the dialog over the popup; Escape goes back to the popup (tested) |

### 1.10 FactoryTeam, FactoryTeamEdit

| Element | Status | Difference |
|---|---|---|
| One page, one Edit | partial | `TeamView` `M/Delegation.tsx:320` has two sections, each with "Change…" |
| Table Role, At once, Model, Effort, If it is not available, Works on | partial | No "Works on" (from `members[].task`); "Waits" when there is no fallback |
| Effort menu Low, Medium, High, Max | partial | `EFFORTS` `M/team.ts:29` also has xhigh: keep, or a team set to it loses its value |
| Model menu | partial | Free text with suggestions (`modelsOf`); a closed menu would lose other models |
| Lead and Reviewer fixed at 1 | partial | `readTeam` keeps one Lead only; a Reviewer count of 0 to 20 is allowed today and used as it is (`wanted`, `E/engine/team.rs:52`) |
| Goal, May change, Protected, Review date with "then nothing new starts until you renew it" | partial | `DelegationView`. `protected` is only shown in `EditDialog` (`:334`), which also refuses a "may change" that overlaps it (`:220`); `setDelegation` takes it |
| "The Lead decides alone", "Comes to you" | partial | `M/Delegation.tsx:81-98`, other lines. "Let Builders edit flows/**" comes from Health |
| "What it decided lately" with Undo, then "Undone" | done | Titled "Recent uses" `:114`; `undoChange` |
| Link Access Given | partial | Opens a dialog (`showPopup("access")`) |
| "Saved. Work that runs finishes on the model it started with." with Undo | missing | Undo = the old team, delegation and limits: three actions |
| By request, always ask, landing and branch, "adds tasks", "adds specialists", lands by itself | app has more | In `DelegationForm`; not drawn. See 5 |
| "Passing its checks is not permission to merge." | app has more | `M/Delegation.tsx:106` |

### 1.11 FactoryAccess

| Element | Status | Difference |
|---|---|---|
| Fact "1 active now, on top of what each role always has" | missing | |
| Columns Task, What, Given, Used for, state; active first | partial | `AccessView` has Until as its own column; order done (`inLedgerOrder`) |
| "14:18, until this run ends", "13:05 to 13:40" | partial | `worded(g.until)`, "Ended {stamp}" |
| Revoke; "Taken back. The Tester is told." with Undo | partial | `revokeAccess`. NO action gives it back |
| Standing permission as a row "All", "now, until you revoke it", "From Health, for Builders" | missing | Is a `HealthRule` with `about.type === "asked"`; not in `grants`, so the page must read Health too |
| "What the Lead May Decide" goes to the team section | partial | Opens a dialog |

### 1.12 Sections without an artboard

| Section | Status | Difference |
|---|---|---|
| Your edits | partial | `M/Edits.tsx`. Card question, Attach, Make It a Task, Leave It exist. Design: 4 buttons in a row without explanations, "Another Task…" as a button (today a select), "On a task" as a table. App has more: diffs, "Give It Back", "Left as drafts" (localStorage `openidea.factory.editsLeft`) |
| Versions | partial | `M/Versions.tsx`. Design: table Version, Task, Pull request, When, Current / Restore…. App has more: workspace panel with Recreate (opened by `factory.manage.versions {task}`), restart report, earlier cleanups, "needed by", "brings back". Dialog 400 px with one sentence; app 560 px with files and a box to tick when something cannot be undone |
| Skills | partial | `M/Skills.tsx`. Design: Skill, What for, Used by (faces), Last 7 days, Turn Off. App has a mode Auto / Slash only / Off, roles, same-name conflicts, updates to read, versions, roll back, search |
| Sources | partial | `M/Sources.tsx`. Design: table, Read All Now, one refresh per row. App has sign-in, "Changed there" with Drop, permission notes |

## 2. Seams

### Rust types (exact)
`E/health.rs:75-210`
```rust
#[serde(rename_all = "camelCase", default)]
pub struct Kept { pub incidents: Vec<Incident>, pub noted: u32, pub rules: Vec<Rule>, pub removed: Vec<Rule>,
    #[serde(deserialize_with = "readable")] pub answers: Vec<Answer>, pub told: Vec<Pattern>, pub seen: u64 }
pub struct Pattern { pub kind: HealthKind, pub subject: String }
#[serde(tag = "type", …)] pub enum Fix {
    Check { text: String, paths: Vec<String> }, Rule { text: String, paths: Vec<String> },
    Member { role: Role, count: u32 }, Access { role: Role, action: String, target: String },
    Skill { skill: String, name: String } }
pub struct Rule { pub id: String, pub pattern: Pattern, pub fix: Fix, #[serde(default)] pub about: Option<HealthAbout>,
    pub lesson: Option<String>, pub title: String, pub at_ms: f64, pub tasks: Vec<u32>, pub before: HealthMeasure }
pub struct Answer { pub pattern: Pattern, pub refused: bool, pub at_ms: f64, pub proposal: String, pub suggestion: HealthSuggestion }
```
`E/model.rs`: `Lesson` 1855, `Retro`/`RetroProposal` 2024-2054, `HealthSuggestion` 2129, `HealthMeasure` 2153, `HealthSource` 2162, `HealthRule` 2166, `Health` 2238, `Limits` 1337, `Usage` 1371, `UsagePart` 1417, `TalkAbout` 663, `TalkQuote` 675, `Delegation` 1634, `RoleSetup` 1665, `Grant` 1063, `Skill` 2262, `Version` 1707, `Source` 1911.
```rust
struct Lesson { id: String, text: String, why: String, paths: Vec<String>, task: Option<u32>, by: String, at_ms: f64,
    given: Vec<u32>, came_back: Vec<u32>, retired: bool }
struct HealthRule { id: String, source: HealthSource /* Change | Proposal | Lesson */, about: Option<HealthAbout>, title: String,
    by: String, at_ms: f64, tasks: Vec<u32>, before: HealthMeasure, since: HealthMeasure }
struct TalkAbout { label: String, task: Option<u32>, ticket: Option<String>, file: Option<String>, quote: Option<TalkQuote> }
```

"In effect" is three stores in one list (`rules` `E/health.rs:1036`)

| source | Kept in | Text agents get | Taken back by | Put back by |
|---|---|---|---|---|
| Change | `book.health.rules` | check, lesson, team count, permission or skill | `undoChange` | `putBack` |
| Proposal | `retros[].proposals` with `approved == true`; the setting is in its id (`<retro>/testers.3`) | check, or a line in the Builder's `responsibility` | `answerProposal approve: false` | `putBack` |
| Lesson | `book.lessons`, not retired, not by "Factory" | the lesson | `forgetLesson` | `putBack` |

### Actions (all through `act(FactoryAction)`)
`askLead {text, about, proof}`, `answerSuggestion {suggestion, answer: accept|refuse|putOff|bringBack}`, `answerProposal {proposal, approve}`, `putBack {rule}`, `remember {text, why, paths, task}`, `forgetLesson {lesson}`, `undoChange {change}`, `setLimits {limits}`, `setTeam {team}`, `setDelegation {delegation}`, `revokeAccess {grant}`, `cleanUp`, `setSkill {skill, enabled, byNameOnly, roles}`, `restoreVersion {version}`, `assignEdit {edit, task}`.
Reads: `factoryClient().health(edges)`, `.retros()`, `.retroMake(fromMs | null)`, `.cleanupPreview()`, `.restorePreview()`, `.refreshSources(id | null)`, `.skills()`.
Who may: `E/policy.rs`. The Lead may `Remember`, `ForgetLesson`, `AnswerProposal`, `SetSkill`; only the person may `AnswerSuggestion`, `PutBack`, `SetLimits`, `SetTeam`, `SetDelegation`, `UndoChange`. `check_person` lets the person `Remember` as well: then `by = "You"`.
Lead's tool list: `LEAD_ACTIONS` `H/tools.rs:36`, described `:457`; duties `H/prompts.rs:155`; what it reads `record()` `H/tools.rs:1796` (last 15 lessons, open proposals of the last look-back).

### How a rule reaches an agent today
- `learn::give` when work begins: the lessons that apply (`relevant`), at most `TOLD` = 3 plus every agreed one. `prompts.rs:300` lists them for that task as "Earlier work here taught".
- `learned.md` is written for people (`E/files.rs:610`, `E/health.rs:1229`). Its own text says "Each agent is told what applies to its task when it starts."
- `learn.rs:37` holds a `TODO(human)` about how lessons are ranked. ROUND2 says to leave it.

### Frontend
```ts
// M/state.ts
export const SECTIONS = ["usage","team","edits","versions","retro","access","skills","sources"] as const;
export const MANAGE_TAB = "factory.manage";
export const sectionOf = (data: unknown): SectionId
export const useSection = create<{ section: SectionId; part: "days" | null }>
export async function openSection(section: SectionId, part: "days" | null = null): Promise<void>
export const useManage // { popup: "limits"|"delegation"|"access"|"memory"|null, edit, restore, cleaning, query, overlays }
export function editNow(what: "limits" | "team" | "delegation"): void
// B/workViews.ts
export type WorkView = "board" | "standup" | "design" | "browser" | "health";
export interface WorkViewEntry { id: Exclude<WorkView,"board">; dot?: (f: FactorySnapshot) => string | null; tone?: "warning"|"info"; render: () => ReactNode }
export async function openWorkView(view: WorkView): Promise<void>
// B/leadAsk.ts
export function askLeadAbout({ label, text, task = null, what }: Quoted): void
// P/context.ts
export const useBox = create<{ quote: TalkQuote|null; asked: "comment"|"step"|"design"|null; task: number|null; dropped: string|null }>
export function aboutOf(page: Page | null, quote: TalkQuote | null): TalkAbout | null
export function openBox(words = "")
// M/Health.tsx: HealthView, once(), say() (notice with Undo), focus on a heading when a row goes
```

### Every place that opens Health or a section (all must keep working)

| Call | file:line |
|---|---|
| `openWorkView("health")` | `B/HealthLine.tsx:14`, `M/activate.ts:190` |
| `factory.health.open` | registered `M/activate.ts:185`; `M/Retro.tsx:186`, `F/sample/health.ts:299` |
| `factory.manage.${section}` | registered `M/activate.ts:169`; `P/source.tsx:104` (`open()`): usage 112, versions 113, skills 114, access 115, edits 116, sources 117, memory 118, team 119 ("Factory Settings") |
| `factory.manage.open {section}` | `M/activate.ts:161` (Search Everywhere) |
| `factory.manage.versions {task}` | `M/Memory.tsx:194`; sample `F/sample/scenes/manage.ts:99` |
| `factory.manage.restore {version}` | `F/game/Versions.tsx:12` |
| `factory.manage.retro` | `M/Health.tsx:593`; sample `scenes/manage.ts:111`. Goes to `factory.plan.retro` (`B/activate.ts:253`), pane in `B/Plan.tsx:204` |
| `factory.manage.memory` | `M/Health.tsx:596`; `P/source.tsx:118`; sample `scenes/manage.ts:91` |
| `factory.manage.delegation`, `.ledger` | dialogs, `M/activate.ts:203, 209`; samples `scenes/manage.ts:74, 78` |
| `factory.manage.edit` (forms before there is a factory) | `F/setup/Review.tsx:57` |
| `openSection(…)` | `M/LimitsPopup.tsx:529`, `M/ManageTab.tsx:123`, `M/search.ts:102`, `M/activate.ts:165, 180` |
| `factory.limits.open` | `B/Update.tsx:131`, `B/Team.tsx:485`, `F/task/UsagePage.tsx:492`, `M/SpendStatus.tsx:36`; asserted `F/task/UsagePage.test.tsx:150` |
| `editNow(…)` | `M/LimitsPopup.tsx:579`, `M/Usage.tsx:296`, `M/Delegation.tsx:294, 333, 366`, `M/settingsPages.tsx:49` |
| `MANAGE_TAB` as a page of the Lead's row | `P/source.tsx:21, 34` (`OTHER_PAGES`) |

Kept by an earlier version, must still open
- `localStorage["openidea.factory.board.<project>"].view === "health"` (`B/view.ts:39` drops ids it does not know and falls back to the board).
- Restored editor tabs of kind `factory.manage` with `data.section`, "retro" included (`restorable: true`).
- Shortcuts bound to the action ids above, "retro" included.

## 3. Backend needs

| The design shows | Sent today? | Who knows it |
|---|---|---|
| Short name of a rule | no; `title` is a sentence or the whole lesson | Nobody. The Lead must give one; old rules need a fallback |
| Group work / report / hands | no | `Fix::Access` could be "hands"; the rest nobody |
| The exact text of a rule | only for lessons (= title) | `Fix::{Check,Rule}.text`; `ledger.checks`; the `responsibility` line of a look-back proposal |
| Who decided and who suggested | partly (`by`: "You" for every Change) | `Rule` always comes from a suggestion; for a lesson `by` is who wrote it |
| "3 tasks have run under it" | only for lessons, as `since.of` | `Lesson.given`; for checks, tasks that carry the check id; for the rest, tasks started since |
| Earlier wordings, "You changed the wording just now", counts from zero | no | New data on lesson and rule. `Message.earlier` is the pattern in this code base |
| Change the wording directly | no command | `learn::keep` cannot do it: it finds a lesson by equal text and otherwise makes a new one |
| Proposals "new rule" and "new wording" with the person's message | no | New record, new Lead tool, new answers. Message ids exist |
| `healthWaiting` counts these proposals too | no | `E/engine/view.rs:386` counts `health::open` only |
| Numbers of rules in effect (tooltip of the section) | only through `health()` | `health::rules(state, now).len()` |
| The reason in "4 for a missed edge", "in a long test run", "5 for one thing" | counts only | `failures()`, `incidents().what`, `asked_person()` in `E/health.rs` |
| A message came from Health | no | `TalkAbout` has no place, and `label` is a TRANSLATED word: do not compare it |
| Look-back as numbers: size, model, cost "at least", what was found late | English strings, cost null | `models()`, `found_late()`, `cost_of().at_least` in `E/retro.rs` |
| Look-back proposals among the suggestions | separate type | `RetroProposal {id,title,why,from,approved,effect}` has no evidence, no `about`, no put off. `look_back` sends them to the LEAD, who may carry them out without the person |
| IDE and project apart | by place only | See below |
| Undo of Revoke | no | `revoke` ends the grant; nothing opens it again |
| Pull request of a version | not in `Version` | Card of `Version.task` (its pull request). Check restored and very old versions |
| "Brought: 2 changes" | done | `Source.changes` |
| Skill use in the last 7 days | done | `Skill.uses[].atMs` holds "the latest sessions": may be cut, so the number can be too low |

### Can the host tell the IDE from the project?
`H/resources.rs` `owners()` gives every process to `Ide` or to a folder:

| Process | Today |
|---|---|
| OpenIDEA itself, its web views, the project's language servers | `ide` |
| An agent's session and everything it starts | its worktree (the Lead: `main`) |
| Builds, tests, runs | the folder they work in |
| Disk | `ide` = the factory's own data folder; a worktree = its folder |

So `place === "ide"` against the rest is ready, for processor, memory and disk. But the design counts AGENTS as IDE. The agents' process ids are known (`running.agent_pids()` → `roots`), so the agent process itself can be told apart from what it starts. Not certain from the ids alone: helpers an agent starts for itself (MCP servers, shells) look like the project's work. `UsagePart` would need the agents' share as its own numbers; the totals and `E/limits.rs` `refresh` (reserved memory uses `place != Worktree`) must not change with it.
Rounding: `cpuCores` and `memoryGb` are rounded per part, so IDE + project can miss the total by 0.1.

### What must still load
- `Rule`, `Lesson`, `Retro`, `TalkAbout`, `Usage` are in the saved record. Every new field needs `#[serde(default)]`; `Lesson` and `RetroModel` have no struct-level default.
- `Rule.pattern` is required. A dictated rule has none: keep it as a `Lesson`, or make it optional. An older app cannot read a record without it.
- `answers` has a tolerant reader (`readable`), `rules` and `removed` do not: one unreadable rule and the record does not open.
- Tests to extend: `E/health/tests.rs:372` (record without health).

## 4. Files touched

| File (lines) | What lands there |
|---|---|
| `B/workViews.ts` (67), `B/view.ts` (86) | view id and title, old "health", section kept per project |
| `B/WorkBar.tsx` (166), `B/work.module.css` (186) | count chip, pinned tab, tooltip. **Contested**: run and setup packages use the same row |
| `B/HealthLine.tsx` (20), `B/lead.module.css` (499) | one link with a bulb. **Contested**: Lead window |
| `P/Conversation.tsx` (298), `P/context.ts` (194), `P/About.tsx` (31) | Health as a page, "from Health", Show in Health. **Contested**: chat dock of the task page |
| `B/leadAsk.ts` (18) | ask in the page's own box |
| `M/state.ts` (80), `M/activate.ts` (239), `M/ManageTab.tsx` (138) | sections, old tab kind, actions. **Contested by every part of this area** |
| `M/Health.tsx` (609), `M/Health.module.css` (588) | nearly all new: rows, rules, reword, proposals, looking back, talk box. Split it before several people work on it |
| `M/healthNumbers.ts` (215), `M/healthWords.ts` (344) | periods, tile notes, texts |
| `M/Retro.tsx` (289), `B/Plan.tsx` (575), `B/activate.ts` (332) | Retrospective leaves the Plan tab, or stays there as well (decision) |
| `M/Usage.tsx` (418), `M/limits.ts` (414), `M/limits.module.css` (503), `M/LimitsPopup.tsx` (613) | table, edit in place, tiers, IDE and project |
| `M/Delegation.tsx` (375), `M/team.ts` (79), `M/EditDialog.tsx` (360) | one page, edit in place. `EditDialog` stays for setup and Settings |
| `M/Edits.tsx` (329), `M/Versions.tsx` (310), `M/Skills.tsx` (418), `M/Sources.tsx` (265) | tables |
| `M/manage.module.css` (948), `M/parts.tsx` (158) | page head, table, tiers. **Contested** |
| `P/source.tsx` (menu 107-120, `OTHER_PAGES` 34) | targets, "Health" in the menu |
| `src/ui/icons.tsx` (1734) | pulse, gauge |
| `F/sample/{health 307, manage 639, limits 102, lead 84, client 588}.ts`, `F/sample/scenes/manage.ts` (130) | sample data and scenes for the new states |
| `src/platform/locales/text/en.json` (13534), `zh.json` (20201); `F/shared/hostSentences.ts` (563) | every new string in both. **Contested by everybody** |
| `E/health.rs` (1296), `E/engine/heal.rs` (269), `E/engine/learn.rs` (176), `E/model.rs` (3191), `E/engine/view.rs` (468), `E/policy.rs` (828), `E/retro.rs` (1227), `E/engine.rs` (1117) | rules, wording, proposals, look-back as values |
| `H/tools.rs` (2127), `H/prompts.rs` (827), `H/resources.rs` (1576) | Lead tool and duty, measuring |
| `src/bindings.ts` | generated |
| `docs/en` and `docs/zh` `guide/software-factory/{index,limits,recovery}.mdx` | `index.mdx:27` "see Retrospective", `:29-31` Health and Show the Tasks, `limits.mdx:12` Change… |

## 5. Tests that will break

| file:line | Asserts |
|---|---|
| `B/WorkBar.test.tsx:58, 72-79, 83-88, 94, 105` | view id and title "health"/"Health"; Browser and Health overflow first; five tabs |
| `B/Board.test.tsx:334, 340, 342` | a view "health" with a dot named "3 suggestions" |
| `B/Lead.test.tsx:162-189` | "3 suggestions wait in Health. Open Health", button "Open Health", view "health" |
| `P/context.test.ts:97` | Health is no page for the Lead |
| `M/Health.test.tsx:83-103` | tile texts |
| `M/Health.test.tsx:122` | "The Lead has suggestions" |
| `M/Health.test.tsx:138-151` | evidence visible at once, `check: …` line, notice texts |
| `M/Health.test.tsx:160-166` | region "Put off", no notice on Not Now |
| `M/Health.test.tsx:176-182` | "Don't Suggest It" |
| `M/Health.test.tsx:189` | Show the Tasks |
| `M/Health.test.tsx:202, 218` | headings that take the focus |
| `M/Health.test.tsx:256-257` | "Last two weeks" |
| `M/limits.test.tsx:290` | "OpenIDEA\neditor, servers, index" |
| `M/limits.test.tsx:300, 307-308` | section "usage" part "days"; Change… opens the dialog with Review date |
| `M/manage.test.tsx:123-139` | limits form as a dialog (stays true for setup and Settings) |
| `M/manage.test.tsx:426-478` | own edits: diff, Left as drafts |
| `M/manage.test.tsx:484-522` | skills: conflicts, update, roles, roll back |
| `M/manage.test.tsx:533-551` | answer a proposal in the Retrospective; earlier ones left to Health |
| `M/manage.test.tsx:556-557` | unknown section gives "usage"; "retro" is a section |
| `e2e/factory-health.spec.ts:13-14, 17-28` | regions and `article` rows with today's names |
| `e2e/factory-health.spec.ts:30-39` | Show the Tasks |
| `e2e/factory-health.spec.ts:41-57` | "In effect, and what it changed" focused; "Nobody is told this any more." |
| `e2e/factory-health.spec.ts:59-69` | region "Put off" |
| `e2e/factory-health.spec.ts:71-80` | "This week" and "Last Four Weeks" |
| `e2e/factory-health.spec.ts:82-91` | finds the scroller two parents over `header` |
| `e2e/factory-board.spec.ts:178-191` | at 700 px Health is hidden and under More Pages |
| `e2e/factory-lead.spec.ts:38-39` | "3 suggestions wait in Health. Open Health"; no context chip on the board |
| `e2e/factory-limits.spec.ts:150-154` | "editor, servers, index" |
| `e2e/factory-limits.spec.ts:157-168` | Change… then "Builders at once" and Save in a dialog |
| `e2e/factory-limits.spec.ts:170-178` | "By day" in view, group "By Day and Task" focused |
| `e2e/factory-limits.spec.ts:117-128` | "Clean up finished work?", "Clean Up 2.3 GB Now" |
| `e2e/factory.spec.ts:11` | scenes Usage, Retro, Delegation, GrantLedger, ManualEdits, Restore, SkillsView open without errors |
| Rust `E/engine/tests.rs:2245` | one look-back at the tenth task |
| Rust `E/engine/tests.rs:2307, 2326` | "One suggestion waits in Health."; learned.md contains the check |
| Rust `H/tools.rs:2016-2017` | the Lead's `remember` writes at once |

## 6. Cannot be built as designed, and decisions

1. **"What every agent reads when it starts a task" is not true.** Only the Builder of a task is told, and only what applies to it (3 lessons plus the agreed ones). Either the engine tells every agent all rules, or the sentence changes. The same for "Every agent reads it from the next task."
2. **Rules like "Answer me in two sentences" have no reader.** They are for the Lead, and nothing puts lessons into the Lead's instructions; it only sees the last 15 in `board_read`.
3. **IDE with agents**: see 3. Ready today is "IDE without agents".
4. **"5 for one thing", "a missed edge"**: the reason is a sentence somebody wrote in a failed check. It does not fit in a tile and is not translated.
5. **Undo of Revoke, "Stopped. The Lead will ask next time."**: nothing behind them.
6. **"Read every minute or so"**: sources are read every 15 minutes, Jira tickets every 3, pull requests every 2 (`H/runner.rs:48-58`). The app's sentence is right for the sources.
7. **The Task column of Access is 34 px**: "CRT-733" is cut in the picture. It needs about 64 px.
8. **The project column is 44 px and its head is the project's name**: "orders" fits, most names do not. Ellipsis and tooltip, or "Project".
9. **`--line` of the canvas is not `--border`.** Canvas #33353b / #dddfe4 (the owner asked for stronger borders); app `--border` #26282c / #e9eaee. Dark equals `--border-popup`; light has no border token of that value. A token decision for all packages.

What the design leaves out and the app has. Somebody must say: keep, move or drop
- Don't Suggest It (not again for a month), Show the Tasks.
- Last week, two weeks, four weeks.
- Delegation: by request, always ask, landing and branch, lands by itself, Lead may add tasks and specialists, "Passing its checks is not permission to merge."
- Skills: modes, roles, conflicts, updates, roll back. Without the conflict question no agent uses either skill.
- Versions: workspace and Recreate (history search opens it), what a restore cannot undo.
- Sources: sign in, changes and Drop.
- Your edits: diff, Give It Back, Left as drafts.
- Retrospective: what came back, limits hit, access asked, earlier ones.

Questions of the designer that are still open: does the Plan tab keep its Retrospective; two message boxes at once (page and Lead window) are meant; are rules about reporting for all agents.

## 7. Traps

| Trap | Why |
|---|---|
| Renaming the view id without a map | Everybody who left the Work tab on Health lands on the board |
| Removing the kind `factory.manage` | Restored tabs of that kind find no editor |
| Removing `EditDialog` or `editNow` | Setup's review and Settings use them; Settings may be a window without the overlays (`useManage.overlays`) |
| "Today" as a new entry of `SPANS` | `edgesOf` splits whole days into 7 parts: with `days: 1` the borders repeat and the host refuses ("The parts of the time must follow each other") |
| Adding a look-back period by days | Its borders are times (`fromMs`, `toMs`); the host takes 2 to 32 rising borders |
| Changing a wording through `forgetLesson` + `remember` | New id, `Rule.lesson` points to the old one, so `in_effect` is false and the rule leaves the list; the suggestion comes back |
| Changing only `Lesson.text` | `Rule.fix.text`, `Rule.title`, `ledger.checks[].text` and `TaskCheck`s of planned tasks hold copies; tasks with locked checks must stay as they are |
| Long rules | `learn::keep` cuts at 400 characters and puts everything on one line; `retro::short` cuts at 160 |
| Many rules | `KEPT` = 60 lessons: retired ones go first, then those of "Factory", then the OLDEST, a rule of the person's included |
| Counts from zero after a new wording | Emptying `Lesson.given` also changes what running tasks were told: `told()` reads the same list |
| The Lead's `remember` | Writes at once. A rule the person dictates needs a proposal in its place, and the prompt (`H/prompts.rs:155`) must say so, or both appear |
| Text sent from Health goes through `orders::carry_out` | `ask_lead` (`E/engine/talk.rs`) carries out plain orders before anybody reads them. "Those are done" typed under Health closes tasks |
| Sending the page box through `useBox` | It is ONE store with the Lead window's box: a quote put in one shows in the other |
| Host sentences | `F/shared/hostSentences.ts:272-273` and zh translate "… wait in Health." by exact text. Old messages keep the old words |
| Health line in the Lead window | Two places draw it: among the lines and, when there is none, after them (`P/Conversation.tsx:156, 236`) |
| `useOverflow` measures children | A count that appears changes the width; the observer is set again only when ids or the current tab change |
| Saving team and delegation with one button | Up to three actions (`setTeam`, `setDelegation`, `setLimits` for the review date). The second can be refused after the first was saved |
| Builders and Testers have TWO counts | `team[].count` and `limits.builders` / `limits.testers`; the engine takes the higher one (`wanted`, `E/engine/team.rs:52`). Lowering it only in Limits, or only in Team, changes nothing. The design edits it in both places |
| Saving limits | `readLimits` keeps values the person did not touch, also over the machine's size. Do not check them all again |
| Esc | Closes the edit, the reword box, the quote, a menu, the popup: only the innermost |
| Words | Commands in Title Case ("Look Back Now"), headings and sections in sentence case. New strings in en and zh; "In use", "Since", "Done" have second meanings: `factory.*` keys |
| Task names | Ticket key when linked, else `#n`, through the one shared helper, not `TaskRef` with `#` written by hand |
| Light theme | `--warning` is #a56906 and `--bg-counter` #8b8e94 there: use tokens for the two-tone bar (`--bg-counter`, `--info`, `--bg-progress-track`) |
