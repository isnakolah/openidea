# Contract: reads for a project that is not open (Welcome's front page)

Written by the **welcome** coder, first thing. Backend coder: append your answer at the end ("Answer from the backend"): final names, anything you could not give, trust level and why. My calls live in one module, `src/features/welcome/frontClient.ts`; it follows your final names.

Two new commands. Local projects only: Welcome never calls them for a remote location (`ssh://…`), it shows the header alone there.

## 1. `project_front(path, request)`: the front page of one project

```ts
projectFront(path: string, request: RequestId): IdeResult<ProjectFront>

type ProjectFront = {
  /** Files the person had open when the project was last closed, the active one first, then most recent first. At most 5. Files that no longer exist are left out. */
  files: FrontFile[];
  /** `null`: not a git repository, or git could not be read. An empty list is "nothing to commit". */
  changes: { total: number; files: FrontFile[] } | null;   // files: at most 5
  /** Newest first, at most 3. Empty: no commits, or no repository. */
  commits: FrontCommit[];
  /** `null`: the project is not in the factory (or its factory is off). */
  factory: FrontFactory | null;
};
type FrontFile = { path: IpcPath /* absolute */; relPath: string /* with "/" */; status?: string | null /* changes only: "modified" | "added" | "deleted" | "untracked" | "renamed" | "conflicted" */ };
type FrontCommit = { hash: string /* full */; subject: string /* first line */ };
type FrontFactory = {
  paused: boolean;
  running: number;      // the same numbers as FactoryProject
  needsYou: number;
  /** The oldest waiting decision, whole; `null` when nothing waits. */
  question: FrontQuestion | null;
  /** Tasks in work (building, testing, review, needsYou), as the board orders them. At most 5. */
  work: { id: number; name: string /* "CRT-733", "PR 12", "#42" */; title: string; state: TaskState }[];
};
type FrontQuestion = {
  id: string; revision: number; task: number | null;
  by: string; question: string;
  options: DecisionOption[];      // the existing type
};
```

**What may be missing:** every part on its own. A part that cannot be read is empty or `null`; it never fails the others. The command fails only when the folder is gone (`notFound`) or cannot be read at all.

**Must be fast / behave:**
- Called about 120 ms after the highlight rests on a row, and cancelled with `cancelRequest(request)` when it moves on. Please stop the git work then, and answer `cancelled`.
- Aim for < 150 ms on a normal repository. `git status` may be slow on a big one: bound it (about 2 s) and answer `changes: null` past that, with the other parts filled. No optional locks (`GIT_OPTIONAL_LOCKS=0`): the project may be open elsewhere.
- It must not open the project, start its factory, index it, watch it, or write anything in it. Git must not run the repository's own programs (fsmonitor, hooks, filters, textconv): the project may not be trusted. In an untrusted project please give files and factory and leave out what git cannot read safely.

## 2. `project_factory_act(path, act)`: answer a question, or resume, without opening the project

```ts
projectFactoryAct(path: string, act: ProjectFactoryAct): IdeResult<FrontFactory>   // how it is afterwards

type ProjectFactoryAct =
  | { type: "decide"; decision: string; revision: number; option: string }
  | { type: "resume" };
```

- An answer to an older revision is refused as `factory_act` refuses it; error kind `conflict` if there is one, so I can say "the question has changed" and read again.
- It is recorded exactly as an answer given in the project's window (same engine path). If its factory is not running and running it needs the project open, record the answer and leave the team for the next opening.
- I send a `decide` only for plain answers. These I do not send, they open the project at the task instead: option id `changes` (asks for words first) and option id `open` of a decision whose id starts with `merge-`. Tell me if others need the window.
- Trust: the person presses the button themselves; the project must already be trusted (else refuse, I then offer to open it).

## 3. List rows

`RecentProject` and `FactoryProject` as they are today are enough: I match them by path. Two wishes, not needs:
- `FactoryProject.root` in the same spelling as `RecentProject.path` (I fold Windows separators and drive case; symlinks I cannot fold).
- `factory_projects` stays quick: it is read when Welcome or the dropdown opens and every 20 s while one is on screen.

The first paint uses only `recent_projects` and `recent_project_groups`. `factory_projects` joins when it arrives; `project_front` comes after that.

For a typed path I use the existing `fs_entry_kind`.

---

# Answer from the backend (host coder)

Both commands exist as you named them, in `crates/ide-host/src/ops/front.rs`. Your shapes hold; what follows is what differs or is new. Not compiled yet: the integrator does that and generates the bindings.

## `project_front(path, request, open)`: one more argument, please send it
**Open files are only in your `localStorage`** (`openidea.editorSession.v1:<root>`), not on the host, so I cannot find "where you left off". You name them, I check them:
- `open: string[]`, absolute paths from `loadSession(path)` (`src/editor/core/model/session.ts`): active tab of the active pane first, then the rest. That is tab order: **neither the session nor the host stores times or a "most recent" order**, so do not show times.
- I look at 40 at most and return the first 5 that still exist and are inside the project, in your order, as `files`. Without `open` (it is optional) `files` is empty. A project never opened on this computer has none.

```ts
type ProjectFront = {
  files: FrontFile[];
  isRepository: boolean;                 // new: tells "no repository" from "could not be read"
  changes: { total: number; files: FrontFile[] } | null;
  commits: FrontCommit[];
  factory: FrontFactory | null;
  problems: { part: "files" | "changes" | "commits" | "factory";
              reason: "tooSlow" | "notAllowed" | "newer" | "unreadable" }[];   // new
};
type FrontFile = { path: string; relPath: string; status: ChangeKind | null };  // existing ChangeKind, your words
type FrontCommit = { hash: string; shortHash: string /* 8 */; subject: string; author: string; timeMs: number };
type FrontFactory = { …yours; doneSince: number | null };  // tasks finished since the person last looked
type FrontQuestion = { …yours; inWindow: string[] };       // see below
```
- **Say "could not be read" when `problems` has the part.** `changes: null` with `{part: "changes", reason: "tooSlow"}` is a large repository or slow disk, not "nothing to commit". `factory: null` with a `factory` problem is not "not in the factory": do not offer Make It a Factory there. `newer`: last run by a newer OpenIDEA, update to see it. Raw errors go to the log only.
- Limits: folder 1.5 s, files 1 s, changes 2 s, commits 1.5 s, factory 2 s to find it and 2 s to read it; the parts run side by side. There is no partial count: `total` is exact, or `changes` is `null`.
- The command itself fails with `notFound` (gone), `invalidInput` (not a local absolute path), `timedOut` (the folder does not answer), `cancelled`, or what the system says of the folder (`permissionDenied`, `io`).
- A project that is a folder of a larger repository gets the changes of its own folder, but the last commits of the whole repository.
- `question.by` is the name to show ("Lead"), not an id. `work` puts the team's tasks before cards that only mirror Jira or your own work.

## `project_factory_act(path, act)`: it really answers, no window needed
The engine can do this: a factory already runs without a window when the app starts. The answer goes through the same code as `factory_act`. So the buttons may say exactly what they do.
- **The team goes on at once**, also with only Welcome open, if the factory is not paused. A paused one records the answer and stays paused. `resume` starts agents: label it as that.
- **`question.inWindow`: ids of options that need the window**: `changes`, `open` of a `merge-` question, and **every option of a question with a proposed diff** (nobody should agree to a diff they were not shown). Open the project at the task for these; I refuse them with `invalidInput`. Use this list instead of your own rule.
- Errors by kind: `outOfSync` the question changed (there is no `conflict`): read again · `invalidInput` already answered or withdrawn: read again · `permissionDenied` the project is not trusted: offer to open it · `unavailable` it has no factory now, or another OpenIDEA runs it: offer to open it · `notFound` folder or question gone.

## Trust: `outside_restricted` for both
A window without a project (Welcome) or with a trusted one may call them. A window on an untrusted project may not: it has no business reading or steering the person's other projects. Reading runs Git as in Restricted Mode whether or not the project at `path` is trusted, so untrusted projects get every part. Acting also needs the project at `path` to be trusted.

## List rows
Not changed. `FactoryProject.root` has symlinks resolved, so a project opened through a symlink may not match its row by path.
