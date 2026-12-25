# Contracts: Follow

How a person watches what a member of the factory does on a task. Design: `../../factory/reports/design-follow.md`. Boards, with the exact words: `design/work-board/canvas-source/src/follow.mjs` (markup), `design/work-board/canvas-source/logic/follow.js` (states, tooltips, sample steps), `design/work-board/canvas-source/boards-follow.mjs` (which state each board shows).

Paths are in the checkout `../openidea-repos/`. `F/` = `crates/ide-factory/src/`, `H/` = `crates/ide-host/src/factory/`, `U/` = `src/features/factory/`. Packages `FA` to `FF` are in `FOLLOW-PACKAGES.md`; packages with a number (`2B`, `3F`) are in `../PACKAGES.md`. Line numbers are of 2026-12-24 and move; find the function by its name.

"Rules for every package" in `../CONTRACTS.md` and all of `../CODERS.md` apply here too. A contract has one owner, who writes it as printed. Everybody else codes against the printed text.

**Decided by the owner:** "Watch It Live", All Live and the task's Live view go. A followed Jira ticket is called "Watching". The Follow tab may set the place in the title bar while it is in front. Steps are kept as long as the task's worktree. Follow does not go on to the member's next task by itself.

---

## Chosen here

| # | Choice | Why |
|---|---|---|
| 1 | The Follow view reads only the host's **step log**. It never reads an agent session. | One source for hand-overs, restarts, the Committer (which has no session), remote hosts and hiding of secrets. |
| 2 | The log is files in the factory's private folder (`<data>/steps/`), not rows in the factory's record. | Steps come every few seconds. Each write to the record makes a new revision and makes every window read the board again. |
| 3 | A step has a light part (one line) and a **body** (diff, output, tests). Only the step in view has its body loaded. | The list of 300 steps stays small, also over a slow line. |
| 4 | Steps reach a window through a **channel of the command `factory_follow`**, not through a new `IdeEvent`. Unfollow is `cancel_request`. | An `IdeEvent` goes to every window. Only who follows should pay. It is the rule of `CLAUDE.md` for streams, and it already works remotely. |
| 5 | What is followed, the position and what is new belong to the **window** and are kept there. The host stores nothing about them. | Two windows follow on their own. Following is looking, not a change of the factory. |
| 6 | One masker: `ide_factory::secrets`, extended. A stored text is of the type `MaskedText`, which can only be made through it, so an unmasked text does not compile into a step. | A rule that people have to remember is forgotten. Two maskers exist today (`F/secrets.rs`, `scrub` in `F/setup/evidence.rs`); a third would drift. |
| 7 | The host sends a step's sentence in parts (`verb`, `object`, `count`). The window makes the sentence. | It has to be said in two tenses and in every language, without patterns over English. |
| 8 | The key stays the action `agents.toggleFollow` (⌃⌥F), and ⌃⌥P, ⌃⌥[ and ⌃⌥] stay the actions they are. The factory **registers as a follower** and the four actions ask it first. | All four keys are taken by the chat's follow today, two tests forbid a second action on them, and Windows, Visual Studio and VS Code presets have other keys. One action means one key everywhere. |
| 9 | One line under the work. While the factory is followed its line shows; the chat's line comes back after Stop Following. | The slot holds one line today, and two lines would name two things "followed". |
| 10 | The members' own conversations in the Agents window are masked too, where they leave the agent manager. What the agent program itself writes to disk is not ours and stays. | Otherwise "Open the Session" shows what Follow hides. |
| 11 | "Stop at Its Next Step" is the existing `HoldMember`. "Take Over the Page" is the same, and then opens the page in the task's browser view. | There is no other way to take a browser from a Tester. |
| 12 | The Lead's steps (which have no task) are kept 7 days, at most 500. | "As long as the worktree" says nothing about them. |
| 13 | The size limits in S2. Beyond them the oldest **bodies** go first; the lines of the list stay. | Looking back stays whole; only old content is missing, and it says so. |
| 14 | Steps begin with this version. There is none for earlier work: the tab says "No steps were kept before this version" and offers the task's Activity. | Old sessions could be read again, but unmasked and without hand-overs. |
| 15 | "Watch the Product Run" (the Browser and Game view) keeps its name. | It shows the product, not a member. The owner was not asked about it. |

---

## S1. Steps — owner **FB**

New `H/steps/model.rs`. Written with the full derive (`Clone, Debug, PartialEq, Serialize, Deserialize, Type`, `#[serde(rename_all = "camelCase")]`), not with `ipc!`. These names are free in `src/bindings.ts` today; check again.

```rust
/// Text that went through the masker. There is no other way to make one.
/// Reading it back masks it again, so what is sent is masked by the rules of today.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
#[serde(transparent)]
pub struct MaskedText(String);            // field private; `MaskedText::of(&str, &Hidden)`, `as_str()`
impl<'de> Deserialize<'de> for MaskedText // String, then `secrets::mask`

pub enum WorkStepKind { Read, Edit, Run, Tests, Criteria, Build, Page, Commits, Review, Plan, Talk, Other }

/// What was done, for the sentence the window makes of it (S7).
pub enum StepVerb {
    Read, Edit, Write, Delete, Run, Test, Check, Build, Open, Look,        // files, commands, pages
    Sort, Commit, Review, Note, Plan, Assign, Ask, Answer, HandOver, Search, Think, Use, Repository, Brief,
}
pub enum StepEnd { Done, Failed, Stopped }     // Stopped: held, paused, or the host ended

/// One thing a member did. The light part: at most 2 KB as JSON.
pub struct WorkStep {
    /// Its number in the list of its task, from 1. Never reused.
    pub id: u32,
    /// `None` in the Lead's own list.
    pub task: Option<u32>,
    /// The repository it works in; `None` is home.
    pub repository: Option<RepositoryId>,
    /// The folder it worked in: a Tester's is its copy of the candidate.
    pub place: Option<IpcPath>,
    pub member: String,                 // "Builder-1"
    pub role: Role,
    pub kind: WorkStepKind,
    pub verb: StepVerb,
    /// File name, command, address, ticket key.
    #[specta(type = Option<String>)] pub object: Option<MaskedText>,
    /// "Read 4 files", "Made 2 commits".
    pub count: Option<u32>,
    /// The member's own words before it, at most 240 characters.
    #[specta(type = Option<String>)] pub say: Option<MaskedText>,
    /// The next point of its plan, at most 120.
    #[specta(type = Option<String>)] pub next: Option<MaskedText>,
    /// Relative to the project's folder in `place`, with `/`.
    pub path: Option<String>,
    /// 0-based first and last line, for an edit or a read with a range.
    pub lines: Option<StepLines>,       // { from: u32, to: u32 }
    pub added: Option<u32>,
    pub removed: Option<u32>,
    pub exit: Option<i32>,
    pub tests: Option<StepTests>,       // { passed: u32, failed: u32, total: Option<u32> }
    /// "1 of 3": files of the change the Reviewer has read, criteria the Tester has checked.
    pub of: Option<StepOf>,             // { done: u32, all: u32 }
    /// How many edits were joined into it.
    pub joined: u32,                    // 1 when it stands alone
    #[specta(type = f64)] pub started_ms: f64,
    #[specta(type = Option<f64>)] pub ended_ms: Option<f64>,
    pub end: Option<StepEnd>,
    pub body: StepBodyState,            // None, Kept, Dropped
    pub picture: bool,
    /// Something in it was hidden.
    pub hidden: bool,
}

/// What the stage shows. Loaded for the step in view only.
pub struct StepBody {
    /// Diff of the edit, `mask_diff`ed; or of the file a Reviewer reads.
    #[specta(type = Option<String>)] pub diff: Option<MaskedText>,
    pub files: Vec<StepFile>,           // { path, lines: Option<StepLines>, added, removed }
    #[specta(type = Option<String>)] pub output: Option<MaskedText>,   // the end of it, without colour codes
    /// Lines of the output before the kept end.
    pub earlier_lines: u32,
    pub rows: Vec<StepRow>,             // tests, criteria, plan: { state: StepRowState, name, message, ms }
    pub notes: Vec<StepNote>,           // { path, line: Option<u32> 0-based, text }
    pub commits: Vec<StepCommit>,       // { subject, files: Vec<StepFile> }
    pub left: Vec<StepLeft>,            // { path, reason: LeftReason, why }
    /// Indexes of `output`'s lines in which something was hidden.
    pub hidden_lines: Vec<u32>,
}
pub enum StepRowState { Passed, Failed, Running, Waiting }
```

Every `String` in `StepRow`, `StepNote`, `StepCommit`, `StepLeft` that came from an agent, a file or a command is a `MaskedText` with `#[specta(type = String)]`. Paths are not masked, except that a path from outside the project's folder is stored as its last part only.

**What becomes a step** (`H/steps/words.rs`, one table, tested row by row):

| From | Step |
|---|---|
| tool of kind `read`, `search` | `Read`; several in a row become one, "Read 4 files" |
| tool with `diffs` | `Edit` (`Write` for a new file, `Delete` for a removed one) |
| tool of kind `execute` | `Run`; `Tests` when `checks::counts(output)` finds counts; `Build` when the command is the project's build command |
| an IDE tool (`surface`): `build`, `run`, `browser`, `editor` | `Build`, `Run`, `Page` (with its image), `Read` |
| `board_check` | `Criteria`, from `checks::Run`, not from the text the tool returned |
| `board_built` by a Builder | `HandOver`, then the Committer's `Commits` step from `CommitSheet` |
| `board_review`, `board_comment` | `Review` / `Note` with its notes |
| `board_assign`, `board_propose`, `board_land`, `board_rule` | `Plan` |
| `board_ask`, `board_access`, `board_stuck` | `Talk`, verb `Ask` |
| `board_repository`, `board_learned`, `board_brief` (waves 3 and 4) | `Plan`, verbs `Repository`, `Brief` |
| `board_read`, `board_overview`, `board_note`, `board_pickup`, `design_read` and thoughts | no step |
| anything else | `Other`, verb `Use`, object = the server's readable name; **never the raw tool name** |

**Joining** (`H/steps/join.rs`): edits by one member to one file, each within 45 s of the one before, are one step with `joined` counted and the diffs joined. Reads in a row are one step. Any other step in between ends the joining.

**A hand-over is no step.** The window sees it where `member` changes from one step to the next.

## S2. Where steps are stored — owner **FB**

```
<data>/steps/<task>/log.jsonl      one JSON line per version of a step; the last line of an id counts
<data>/steps/<task>/<id>.json      its body
<data>/steps/<task>/<id>.jpg|png   its picture
<data>/steps/lead/…                the same for the Lead
```

`data` is always the factory's one private folder, also for a task in another repository (contract C3). Files are made readable by the user only, as `ide_vfs::write_atomic_private` does; the log is opened once with the same rights and appended.

Limits, as constants at the top of `H/steps/store.rs`: `STEPS 2_000` per task (then the oldest lines go), `BODY 64 KiB` (output keeps its end: 400 lines or 48 KiB; a diff is cut between hunks), `PICTURE 1 MiB` (a larger one is not kept: `picture: false`), `TASK 40 MiB` bodies and pictures, `ALL 1 GiB` for the factory (oldest finished tasks lose bodies first). The log is written anew, atomically, when it has more than twice as many lines as steps.

A step is written when it begins and when it ends. While it runs its body is written at most every 5 s. A line that was cut off by a crash is skipped.

**Kept as long as the worktree.** `steps::forget(data, task)` removes the folder of a task. It is called in one place, `resources::clean_up`, for the ids that `gone()` returned and whose `workspace.state` was just recorded as `Reclaimed`. It takes the task number, builds the path itself, and refuses when `steps/<task>` is a link. A task whose worktree could not be looked at keeps its steps. `clear_data` in `H/undo_start.rs` removes `steps` with the rest.

**Hand-over**: the log belongs to the task, not to the session, so the next member writes on in it. **Restart**: on opening, a step without an end gets `end: Stopped` and the time of the last line. Its repetition is a new step. **Another process**: only the process that runs the agents writes. Another one reads the files, and its `factory_follow` reads the log again when `FactoryChanged` names the task (2 s at the earliest).

## S3. Commands and stream — owner **FB**

New `crates/ide-host/src/ops/factory_steps.rs`, registered as `factory_steps: crate::ops::factory_steps` in `domains!` of `ops/mod.rs` and as `pub mod factory_steps;`. FB owns both lines. `ops/factory.rs` is not touched.

```rust
#[serde(tag = "type", …)] pub enum FollowTarget { Everyone, Lead, Task { task: u32 } }

/// Follows until `request` is cancelled. First `Steps`, then what happens.
#[command(trust = always)]
pub async fn factory_follow(host: &Arc<Host>, window: &str, request: RequestId, target: FollowTarget,
                            on_event: Channel<FollowEvent>) -> IdeResult<()>;
/// Earlier steps: up to `limit` (at most 500) before `before`, oldest first. `task: None` is the Lead.
#[command(trust = always)]
pub async fn factory_steps(host, window, task: Option<u32>, before: Option<u32>, limit: u32) -> IdeResult<StepPage>;
#[command(trust = always)]
pub async fn factory_step(host, window, task: Option<u32>, step: u32) -> IdeResult<StepBody>;
#[command(trust = always)]
pub async fn factory_step_picture(host, window, task: Option<u32>, step: u32) -> IdeResult<Option<StepPicture>>; // { mime, base64 }

pub struct StepPage { pub steps: Vec<WorkStep>, pub total: u32, /* a step before the first */ pub more: bool }

#[serde(tag = "type", …)]
pub enum FollowEvent {
    /// The last 200 steps and the body of the newest. Sent again after a gap.
    Steps { page: StepPage, body: Option<StepBody> },
    /// Added, or replaced by its id.
    Step { step: WorkStep },
    /// The whole body of a running step again, never a piece: see S4.
    Body { task: Option<u32>, step: u32, body: StepBody },
    /// For `Everyone`: the newest step of each member with work.
    Now { steps: Vec<WorkStep> },
}
```

- They only read, so `always`, as `factory_proof`. Nothing in them starts an agent or opens a file of the project.
- **Unfollow** = `cancel_request(request)`. A closed window ends it like every other request.
- **Pace at the host** (`H/steps/watch.rs`): `Body` at most 4 times a second and not above 64 KB/s for one follower; `Step` at most 4 times a second for one id; `Now` once a second and only when something changed. A slow receiver gets the newest state, never a queue.
- Without a factory: `NotFound`. An unknown task: `NotFound`. A task without steps: an empty page, no error.

**No new `IdeEvent`.** Everything else the page needs is in the snapshot and in `TaskDetail`, which windows already read again on `FactoryChanged`.

**Actions of the person** all exist: `HoldMember`, `Decide`, `Post`, `AskInTask`, `SetModel`, `Assign`, `SetAside`, `TakeBack`, `UndoChange`, `CommitUndo`, `CommitInclude`, `Resume`, and the command `factory_start_now`. Follow adds none.

## S4. Hiding secrets — owner **FA** (masker, conversations), **FB** (steps)

**One masker**: `F/secrets.rs`. Added to it:

```rust
/// Values that are hidden wherever they stand, also without their name. In memory only: no `Serialize`, no `Debug` of values.
#[derive(Clone, Default)]
pub struct Hidden { /* private */ }
impl Hidden {
    /// The values of the secret files in `folder` (`by_name`), at most 20 files of 64 KiB, values of 8 characters and more.
    pub fn of_folder(folder: &Path) -> Self;
    pub fn and(self, other: &Hidden) -> Self;
}
/// `text` without terminal codes, every secret in its masked form. The number of lines stays.
pub fn mask_output(text: &str, hidden: &Hidden) -> Masked;       // { text: String, lines: Vec<u32> }
pub fn mask_diff_hiding(diff: &str, texts: &[&str], hidden: &Hidden) -> Masked;
```

**What counts as a secret**: everything `mask` finds today (private keys, tokens with a known prefix, values beside a telling name, connection strings, random-looking words); and new: user and password in an address (`https://user:pass@host`), `Authorization:` and `Cookie:` headers, `Bearer …`, a value beside a telling name in JSON, YAML and `NAME=value` output, and every value from the worktree's own secret files. A value the person marked "Not a Secret" (`TaskRecord.not_secret`) stays hidden here: that mark is about a commit.

**Rules**
1. Masked **before it is stored** (`MaskedText::of`) and **again before it is sent** (its `Deserialize`, and the in-memory step goes through `MaskedText` too).
2. **Never a piece of a stream.** A secret can be cut in two by a chunk. The raw end of a running output is kept in memory only, at most 64 KiB, and the whole of it is masked each time. The first line of the kept end is dropped when the output was cut, because its beginning is missing.
3. Terminal codes go first: `sk-\x1b[0mabc` is one word.
4. A file that is secret by its name (`by_name`) gives no lines at all: the step says "Edited .env.test", the body is empty and `hidden` is set.
5. The command line, the file name, the member's words, the plan, the names and messages of tests and the subject of a commit are texts like any other.
6. **Pictures cannot be masked.** Only pictures from the Tester's browser are kept, and none whose page is a `file:` of a secret file.
7. The masked form stays as it is: four characters at most, then eight dots. `mask(mask(x)) == mask(x)`: test it.
8. When masking fails or takes over 200 ms for one body, the body is not sent and not stored; the step says that its content is hidden. Never the raw text.

**Also masked** (FA): the member's conversation. `FactorySeats` (`crates/ide-agent/src/factory.rs`) gets

```rust
/// `text` as people may read it. Doesn't block for long.
fn hide(&self, _seat: &AgentTaskFactory, text: &str) -> Option<String> { None }   // None: nothing to hide
```

`Task::flush` and `AgentManager::entries` in `crates/ide-agent/src/lib.rs` give out a masked copy of an entry of a session with a `factory`; `entry_event` compares with what was sent last, so a changed text goes out whole. What stays in memory and what is given to the agent is unchanged. `Seats` in `H/tools.rs` implements it (hook to 2B).

**Also masked** (FB): the log of a check that is kept as proof (`Ran::log`, `Ran::tail` in `H/checks.rs`), and what a card says of a member (`renew`, `begin_step`; hooks to 2B).

## S5. What follows in the window — owner **FC**

`U/follow/store.ts`. One per window; what is followed is also remembered, kept in `localStorage` under `openidea.factory.follow:<project root>` as `{ target, seen, atMs }`, nothing else.

```ts
export type Target = { type: "everyone" } | { type: "lead" } | { type: "task"; task: number };
interface FollowState {
  target: Target | null;                      // null: nothing is followed
  steps: readonly WorkStep[]; total: number; more: boolean;
  now: readonly WorkStep[];                   // for Everyone
  bodies: ReadonlyMap<number, StepBody>;      // at most 20, the oldest goes
  at: number | null;                          // the step in view; null: Live
  seen: number;                               // the newest step the person has seen
  look: boolean;                              // the look above the line is open
  list: boolean;                              // the steps are shown in a narrow tab
  lost: "reconnecting" | string | null;       // why nothing comes
}
export function follow(target: Target): void;             // starts or changes; seen = newest
export function stopFollowing(): void;                     // cancels the request, a toast with Undo
export function showStep(id: number): void;                // holds the picture there
export function hold(): void; export function catchUp(): void; export function turn(by: 1 | -1): void;
```

**State of the page**, one function in `U/follow/model.ts`, first match wins, a table test:

```ts
export type Standing =
  | { is: "nobody" } | { is: "paused" }
  | { is: "asks"; decision: Decision }            // an open decision of the task
  | { is: "failed"; trouble: ModelTrouble | null } // model not allowed, or the member does not answer
  | { is: "waits"; start: WaitingStart | null; hold: TaskHold | null }
  | { is: "held"; member: Member }                 // the person stopped it
  | { is: "done" } | { is: "live" };
export function standingOf(factory: FactorySnapshot, card: TaskCard | null, steps: readonly WorkStep[]): Standing;
export const isBehind = (s: Pick<FollowState, "at" | "steps">): boolean;
```

`Live` and `Behind` are the position, the others are how the work stands; both can be true together. The foot shows: Behind → "3 new" and **Catch Up**; else by standing: Live, Paused, Waiting, Stopped, Done, "Waits for you".

- "held" is a member with state `paused` while the factory is not paused, as `U/board/browserModel.ts` reads it.
- **Pace** (`U/follow/pace.ts`): in Live a new step is shown when the last one stood 1.8 s; of several that came meanwhile only the newest is shown, the others are in the list. Not while the tab is hidden. The chat's `pacer.ts` is not used: it moves editors.
- **What holds**: scrolling up in the stage, selecting text, a press on a step, Space, ← →, leaving the tab. **What never happens**: a call to the editor service, a focus, a tool window, a scroll outside the tab, because a step came. `U/follow/{store,pace,model,client}.ts` import nothing of `editorService`, `toolWindowService` or `executeAction`; a test reads the files and says so.
- **After a restart**: `target` and `seen` come back, `at = seen` (Behind). The line shows; no tab opens by itself (the tab is `restorable: false`).
- **Hand-over**: the target is the task, so nothing changes but the member. **Done**: the line says "Done" and goes after the person looked at it once. The next task of the member is not followed.
- A task that is gone or belongs to another project: `target = null`, silently. On `onOtherProject` (1F's `U/store.ts`) everything is cleared before the new project is read.
- **While you were away**: Behind for 10 min or more and at least 4 new steps. `awayRows(steps, seen)` gives at most 4 rows, one per member's stretch of work: a failed check first, then hand-overs, then the last step. No model is asked.

**Following a parent** (wave 4): a parent has no member. Follow on it opens Everyone with its parts on top. In Everyone it has no row of its own.

## S6. The Follow tab — owner **FD**; the line and the key — owner **FE**

- Editor kind `FOLLOW_KIND = "factory.follow"`, singleton, title "Follow", icon `follow`, `restorable: false`, `keepAlive: true`. Closing the tab stops following (tooltip "Stop Following").
- **Place in the title bar**: `placeOfInput` in `U/place/workPlaces.ts` gets a case for `FOLLOW_KIND`: `target.type === "task"` → `ofTask(task)`, else `PROJECT`. The target is in the input's `data` (`{ target }`), renewed by `follow()`. With a task in another repository the title bar shows `orders › payments` by C18, without more code. A Tester's step shows its own copy in the tooltip of the step, but the place stays the task's.
- **Layout, words, tooltips, order**: as `design/work-board/canvas-source/src/follow.mjs` and the design report. Below 860 px of its own width the steps go behind an icon.
- **Numbers**: 1 to 9 in the order of `followRows(factory, now)` (`U/follow/rows.ts`, FC): who needs you, who works, who waits; the Lead last among those who work.
- **Keys in the tab** (not while writing): 0, 1–9, ← →, Space, End, M, Esc (back to the tab one came from), ↑ ↓ in Everyone.
- **Line**: `FollowLine` under the work, 32 px, shown while `target` is set and the Follow tab is not in front. Take a Look opens 248 px above it with the stage, small. Nothing in it takes the focus by itself.

**The key.** New `src/workbench/contributions/follow.ts`:

```ts
/** Something that can be followed besides the window's agent. The first that takes a key has it. */
export interface Follower {
  id: string;
  takes(): boolean;
  toggled(): boolean;
  toggle(): void;
  turn(by: 1 | -1): void;
  pause: { enabled(): boolean; toggled(): boolean; run(): void };
}
export function registerFollower(follower: Follower): () => void;
export function follower(): Follower | null;          // the one whose takes() is true
```

`agents.toggleFollow`, `agents.followPreviousChange`, `agents.followNextChange` (`src/features/agents/follow/index.ts`) and `agents.togglePause` (`src/features/agents/lead.ts`) ask `follower()` first, and do what they do today when it is null. `agents.toggleFollow` is called "Follow". The factory's `takes()`: a factory is open here, and (something of it is followed, or the Follow tab is in front, or the window's chat has nothing to follow). Toggle: nothing followed → the task in front, else Everyone; elsewhere → the Follow tab; in the tab → back. In presets where ⌃⌥F is another key (Visual Studio ⌃⌥⇧F, Windows Alt+Shift+F11) tooltips show that one: always through `shortcutLabel("agents.toggleFollow")`.

**The line's slot**: `src/workbench/contributions/stage.ts` keeps several lines; `registerStageLine(line, first?: () => boolean)`; `ToolWindows.tsx` renders the one whose `first()` is true, else the first registered. The state behind `first` is a store hook, so the slot changes at once.

**Actions** (`U/follow/activate.ts`, FE), all with `when: "factoryOpen"`:

| Id | Title | Argument |
|---|---|---|
| `factory.follow.open` | Follow | `{ task }`, `{ lead: true }`, `{ everyone: true }`, `{ task, step }` or `{ task, atMs }` (from Activity: the first step at or after it) |
| `factory.follow.everyone` | Follow Everyone | – |
| `factory.follow.stop` | Stop Following | – |
| `factory.follow.catchUp` | Catch Up | – |

Search Everywhere finds actions by title. For "Follow CRT-733" FE registers one action per task at work (`factory.follow.task:<id>`, title `Follow CRT-733`, `keywords` with the title of the task), and takes it away when the task ends.

**Icon** `follow` (viewfinder) in `src/ui/icons.tsx`, as on the boards (`design/work-board/canvas-source/src/icons.mjs` 5): the stroke `M2.5 5.5V3.5A1 1 0 0 1 3.5 2.5H5.5M10.5 2.5H12.5A1 1 0 0 1 13.5 3.5V5.5M13.5 10.5V12.5A1 1 0 0 1 12.5 13.5H10.5M5.5 13.5H3.5A1 1 0 0 1 2.5 12.5V10.5` and a filled circle at 8, 8 with radius 2.25.

**Pieces that one package makes and another uses:**

| Piece | Where | Owner | Used by |
|---|---|---|---|
| `Stage({ step, body, live, small }: { step: WorkStep; body: StepBody \| undefined; live: boolean; small?: boolean })` | `U/follow/Stage.tsx` | FD | FE (the look) |
| `FollowTab({ input })`, the component of the editor kind | `U/follow/FollowTab.tsx` | FD | FE registers it (`lazyComponent`) |
| `followRows(factory, now): FollowRow[]`, `isFollowable(factory, card): boolean`, `evidenceOf(step): string` ("+4 −1", "41 of 63", "2 commits", "1 of 3"; empty when there is none) | `U/follow/rows.ts` | FC | FD, FE, FF |
| `FollowRow { target, number, member, card: TaskCard \| null, group: "needs" \| "works" \| "waits", step: WorkStep \| null, doing: string, evidence: string, sinceMs, decision: Decision \| null }` | same file | FC | FD, FE |
| `activateFollow(): () => void` | `U/follow/activate.ts` | FE | FF adds the call to `U/index.ts` |
| Action `run.takeOverAt`, hidden, argument `{ root }`: takes over the newest live run an agent has in that place; enabled only when there is one | `src/features/run/index.ts` | FF | FD (hand icon) |
| `FOLLOW_KIND`, `followInput(target)` | `U/follow/kind.ts` | FC | FD, FE, FF |

`isFollowable`: the card is no Jira ticket of the person's own (`mirror`), no `own` work, no parent with parts, and has a member at work or steps of a member (`people` not empty) while it is not done.

## S7. Sentences — owner **FC**

`U/follow/sentences.ts`: `doing(step, tx)` for now ("Edits OrderService.cs"), `did(step, tx)` for past ("Edited OrderService.cs", "2 of 63 tests fail", "Made 2 commits, left 3 files out"). A table over `StepVerb`; every verb has both. An unknown verb (newer host) gives the object alone. A Jira key is said through `nameOf`.

The host needs one English sentence for `Member.activity` (cards, team, "Builder is writing"): `steps::words::doing(&WorkStep) -> String`. Its forms are the texts of `sentences.ts` in English: "Reads {file}", "Reads {n} files", "Edits {file}", "Runs {command}", "Runs the tests", "Checks the criteria", "Builds the project", "Opens {address}", "Sorts the changes", "Reviews {file}", "Writes the plan", "Asks you", "Hands over", "Looks around". FC exports them as `HOST_DOING: readonly Rule[]` from `U/follow/hostDoing.ts`; 3F spreads them into `SENTENCES`.

## S8. "Watching" — owner **FF**

A followed Jira ticket (`MirrorKind::Following`: watched or reported by the person, not theirs) is **"Watching"** on its card, **"Stop Watching"** and **"Watch Again"** as buttons and menu items. Its tooltip: "You watch it in Jira. The team leaves it alone." The value `following` in the record, in Rust and in the bindings stays: no data change. Behaviour does not change. Places: `U/board/Card.tsx` 528, `U/board/menu.ts` 324–327, `U/task/OverviewText.tsx` 240–247, tests `U/board/menu.test.ts` 167, `U/task/OverviewText.test.tsx` 245, `U/task/TicketPage.test.tsx`, `e2e/factory.spec.ts` 75, `e2e/factory-ticket.spec.ts` 146–156, `e2e/factory-overview.spec.ts` 193.

The setup's "Follows" (rules the team keeps to) is another word in another place and stays.

## S9. What goes — owner **FF**

| What | Where |
|---|---|
| "Watch It Live" | `U/task/menu.ts` 149–150, `U/task/Details.tsx` 176–180 → "Follow" |
| All Live | `U/place/AllLive.tsx` (deleted), `ALL_LIVE` and the view `all` in `U/place/views.ts`, `LEAD_PAGES` in `U/place/source.tsx` 36, `U/board/activate.ts` 24 and 109–111, `U/board/WorkBar.tsx` 139, its CSS in `U/place/place.module.css` |
| The task's Live view | `LivePage` in `U/task/TaskPage.tsx` 58–80 and 226, `"live"` in `TaskView` (`U/task/places.ts` 16), `U/task/open.ts` 76, view `live` in `taskViews` |
| `liveOf` | `U/place/views.ts` 59: replaced by `isFollowable(factory, card)` from `U/follow/rows.ts` |
| Button that does nothing | `U/task/Activity.tsx` 178: `agents.followSession` → `factory.follow.open { task }` |
| Sample | scenes `AllLive`, `AllLiveDark` and the `live` look in `U/sample/scenes/task.ts` 158, 300, 329; `U/sample/scenes/coin.ts` 88 (now `factory.follow.open`) |
| Tests | `U/task/menu.test.ts` 55–57, `U/task/open.test.ts` 139, `U/place/place.test.ts` 133, `U/task/Activity.test.tsx` 549, `e2e/agentsPlace.spec.ts` 61, `AllLive AllLiveDark` in `SCREENS` |
| Texts (`FF.remove.json`) | "Watch It Live", "All Live", and "Following", "Stop Following", "Follow Again" where nothing else uses them ("Stop Following" is used by Follow itself: keep) |
| Docs | `docs/en/guide/software-factory/board.mdx` 18, 21, 89 and the page in `zh/` |

A saved tab of kind `factory.live`, and a task tab with view `live`, must open as Work and as the task’s overview: one case each in `U/board/activate.ts` and `U/task/places.ts`.

**Stays**: the chat's follow (`src/features/agents/follow/`) and its Live view for the person's own agents, `provideSessionLive`, the hidden action `agents.followSession` ("Follow Session").

## S10. Texts

UI text is its own key (`tx`). Keyed texts have the prefix `factory.follow.` (UI: FC, FD, FE) and `factory.host.doing.` (S7). Fragments: `scratch/impl4/text/<package>.en.json` and `.zh.json`. "Follow" is 跟随, "Watching" (Jira) is 关注中: two different words, in Chinese too.

## S11. Sample scenes

The story is the design's: CRT-733, with the steps of `FL_STEPS` in `design/work-board/canvas-source/logic/follow.js`, in `U/sample/follow.ts` (FC). Times are relative to the scene's clock. One scene per board, of the same name:

| File in `U/sample/scenes/` | Scenes | Owner |
|---|---|---|
| `follow.ts` | `FollowTeam`, `FollowEdit`, `FollowEditLight`, `FollowRun`, `FollowTests`, `FollowBehind`, `FollowCommitter`, `FollowTester`, `FollowReviewer`, `FollowAsks`, `FollowHeld`, `FollowAway`, `FollowWaits`, `FollowFailed`, `FollowNobody`, `FollowNarrow` | FD |
| `followBeside.ts` | `FollowBeside`, `FollowModel` | FE |
| `followStart.ts` | `FollowStart` | FF |

`FollowModel` is a sheet that explains, not a page: its scene is the person's own file with the line under it, closed. Light boards: FollowEditLight, FollowTester, FollowAway, FollowNobody; add `FollowTeamLight`, `FollowBesideLight` and `FollowTesterDark` so that each part is seen in both. The integrator adds the groups to `U/sample/scene.ts` and the names to `SCREENS` in `e2e/factory.spec.ts` under the area `follow`.
