# Package 15: seams

Provide what several frontend packages share, under fixed names: icons, faces, the one way to name a task, the client and store of the factory, the service that says where the tab works, and the list of sample scenes.

Repository: the repository (branch `dogfood`, the working tree as it is). The whole plan: `factory/PLAN.md` (you do not need it to start). Everything below is all you need.

## Your files

Existing files you own:
- `src/ui/icons.tsx`
- `src/features/factory/shared/RoleFace.tsx`
- `src/features/factory/shared/RoleFace.module.css`
- `src/features/factory/shared/RoleFace.test.tsx`
- `src/features/factory/shared/ticketSummary.ts`
- `src/features/factory/shared/ticketSummary.test.ts`
- `src/features/factory/client.ts`
- `src/features/factory/store.ts`
- `src/features/factory/store.test.ts`
- `src/features/factory/index.ts`
- `src/features/factory/sample/client.ts`
- `src/features/factory/sample/client.test.ts`
- `src/features/factory/sample/current.ts`
- `src/features/factory/sample/scene.ts`
- `src/features/factory/sample/people.ts`
- `src/workbench/contributions.ts`

New files:
- `src/ui/openidea/general/hourglass.svg`
- `src/ui/openidea/general/hourglass_dark.svg`
- `src/ui/openidea/general/expand.svg`
- `src/ui/openidea/general/expand_dark.svg`
- `src/ui/openidea/general/gauge.svg`
- `src/ui/openidea/general/gauge_dark.svg`
- `src/ui/openidea/general/idea.svg`
- `src/ui/openidea/general/idea_dark.svg`
- `src/ui/openidea/general/pulse.svg`
- `src/ui/openidea/general/pulse_dark.svg`
- `src/ui/openidea/general/doneSmall.svg`
- `src/ui/openidea/general/doneSmall_dark.svg`
- `src/ui/openidea/general/failedSmall.svg`
- `src/ui/openidea/general/failedSmall_dark.svg`
- `src/ui/openidea/agents/roleCommitter.svg`
- `src/ui/openidea/agents/roleCommitter_dark.svg`
- `src/ui/RoleFace.tsx`
- `src/ui/RoleFace.module.css`
- `src/features/factory/shared/names.ts`
- `src/features/factory/shared/names.test.ts`
- `src/workbench/contributions/workPlaces.ts`
- `src/workbench/contributions/workPlaces.test.ts`

Nobody else writes in these.

## Not yours, and limits

- `F/place/workPlaces.ts` (31) fills the service; you only define it.
- Do not touch the 18 importers of `shared/RoleFace.tsx`: it stays as a re-export.

## What it must look like and do

Canvas sources (under `scratch/wb2/`; exact words, sizes, colours, behaviour):
- src/icons.mjs (paths)
- logic/core.js:17-37 (faces and colours)
- logic/commit.js:99-103 (the Committer's face)
- logic/run.js:31-52 (places)
- `src/css.mjs`: colours and breakpoints; `boards-*.mjs`: the state each board starts in

## Checklist

- [ ] Icons as SVG pairs under `src/ui/openidea/`, registered in `icons.tsx` like their neighbours: `hourglass`, `expand`, `gauge`, `idea`, `pulse` (16 px, stroke 1 `#6C707E`, dark `#CED0D6` as the others do), `done-small`, `failed-small` (10 px, green and red), `role-committer` (`<path d="M1.5 8H4.5M11.5 8H14.5"/><circle cx="8" cy="8" r="3"/>`, 1.75). Hourglass: `M4 2.5H12M4 13.5H12M5 2.5V5C5 6.5 6.6 7.2 8 8C9.4 7.2 11 6.5 11 5V2.5M5 13.5V11C5 9.5 6.6 8.8 8 8C9.4 8.8 11 9.5 11 11V13.5`; expand: `M9.5 2.5H13.5V6.5M13.5 2.5L9 7M6.5 13.5H2.5V9.5M2.5 13.5L7 9`; the others in the extract below.
- [ ] `src/ui/RoleFace.tsx` moved with its CSS and the Committer: colour = `color-mix(in srgb, var(--danger) 55%, var(--warning))`, tint 16 %, foreground 80 % towards `--fg-strong`. Its shown names ("Lead", "Builder", …) come with it.
- [ ] `shared/names.ts` exactly as the contract; `nameOf` for a card with `own`: the branch name or "PR 8790", else `#53`; found by the ticket of the card through `ticketOf`. `useTaskName` re-renders when the card changes.
- [ ] `client.ts`: one method for each new command (same names in camelCase without `factory`): `sheetDiff`, `commitPlan`, `commitCreate`, `commitUndo`, `startNow`, `setupLook`, `setupForget`, `setupTry`, `setupAsk`, `setupFirstCommit`, `setupRepository`, `undoStartPreview`, `undoStart`. `sample/client.ts` answers all of them and all new actions from the scene, by an optional `answers` map on `Scene` (`answers?: Partial<FactoryClient>`), so 42 and 43 fill them without touching your file.
- [ ] Sample actions that the page tests need really change the sample store: `overviewAsk` (pending, answered after 300 ms), `overviewUndo`, `overviewFirst`, `askInTask`, `commentPostNow` + `commentDelete`, `rewordRule`, `answerRule`, `reopenRule`, `undoWording`, `giveBackAccess`, `commit…`, `putBackWork`.
- [ ] `store.ts`: `refused(title, e)` runs `withNames` over the error; `openFactory` keeps the scene of an accepted setup (`acceptedMs`).
- [ ] `scene.ts` registers: `onePageScenes` from `./scenes/onePage`, `commitScenes` from `./scenes/commit`, `motionScenes` from `./scenes/motion` (42), `factoryScenes` from `./scenes/factory`, `setupPageScenes` from `./scenes/setupPage` (43), `runScenes` from `./scenes/run` (37), each beside the existing ones; scenes are named exactly as the artboards; an older scene with the same name gives way.
- [ ] `people.ts`: the Committer. `sample/current.ts`: `answers`, `light`, `width` hints.
- [ ] `workPlaces.ts` as in the contract; the kept place in `localStorage` per project; no import from a feature.

### Motion

- [ ] Nothing of yours moves.
- [ ] Reduced motion: nothing moves, at most an 80 ms fade. Typing, dragging, scrolling and resizing animate nothing. First render: nothing. Focus and clicks never wait.

## Tests you write

- [ ] `names.test.ts`: ticket, external label, mirror, review, own branch, two cards with one key, unknown number, `` `#52` `` in code, `#42/message-a1`, `CRT-7331` beside `CRT-733`, a card that is set aside.
- [ ] `workPlaces.test.ts`: follow, keep, kept place gone, without a factory.
- [ ] `RoleFace.test.tsx`: the Committer, the re-export.
- [ ] `sample/client.test.ts`: every method of `FactoryClient` answers in a scene.
- [ ] `ticketSummary.test.ts` stays green.

Vitest beside the code (style of the neighbouring `*.test.tsx`). Playwright: open `/?factory=<Scene>`, wait for `html[data-factory-scene=open]`, collect page errors as `e2e/factory-changes.spec.ts` does. Scenes have the names of the artboards; 42 and 43 write them (run scenes: 37). Never weaken an expectation just because it is in the way: change it only when the behaviour changed on purpose, and say so.

## Contracts

The types come from `src/bindings.ts` once the integrator has generated it (import them from `@/platform/ipc` as the code around does). Command results go through `call` as usual; factory commands through `factoryClient()` (15). Fields that are *gained* are optional: read them with a default.

### C12. Names: the Jira key everywhere (frontend)
```ts
// src/features/factory/shared/names.ts (15)
type Named = Pick<TaskCard, "id" | "ticket" | "external" | "mirror" | "review" | "own">;
type Known = Pick<FactorySnapshot, "cards" | "setAside">;
/** "PR 8768", "CRT-733" or "#53". When a second card has the same key: "CRT-733 #57". */
export function nameOf(card: Named, factory?: Known | null): string;
/** For code that has only the number. Unknown → "#53". Default factory = the store's. */
export function taskName(id: number, factory?: Known | null): string;
export function useTaskName(id: number): string;
/** "CRT-733 Refuse orders after closing". */
export function taskTitle(card: Named & Pick<TaskCard, "title">, factory?: Known | null): string;
/** "#53" of a known task in a plain sentence becomes its name. For tooltips, aria-labels, notices. */
export function withNames(text: string, factory?: Known | null): string;
```
- The record and the agents keep `#N`; only what is drawn changes. Nothing is rewritten in the store. `shared/mentions.ts linkTo` (`#42/message-a1`) is data: leave it.
- `withNames` runs AFTER `worded()`/`inOneVoice()`, never inside (they cache by text). It leaves alone unknown numbers, `` `code` ``, `#42/message-a1`, headings, and other trackers' `#1044`.
- Text keys change from `#{task}` to `{task}`: put each old key and its new one in your `<pkg>.rename.json`.
- On the page of a ticket itself, do not write "The team works on it as CRT-733": say "The team works on it".

### C13. Where the tab works (frontend)
```ts
// src/workbench/contributions/workPlaces.ts (15), re-exported by src/workbench/contributions.ts
export interface WorkPlace {
  id: string;                 // "project", "task:52", "pr:8790"
  root: string;               // folder; for "project" the project's root
  ref: string;                // "orders", "CRT-733", "#43", "PR 8790"
  title: string;              // "orders", "Refuse orders after closing"
  branch: string | null;
  task: number | null;
  isProject: boolean;
  order: number;              // place in the menu
}
export interface PlaceFace { role: string | null; name: string; }          // who runs or built something
export const useWorkPlaces: UseBoundStore<StoreApi<{ factory: boolean; tab: string | null; places: readonly WorkPlace[]; kept: string | null }>>;
export function publishWorkPlaces(next: { factory: boolean; tab: string | null; places: readonly WorkPlace[] }): void;   // 31 calls it
export function keepPlace(id: string | null): void;                        // kept per project in localStorage "openidea.place.kept:<root>"
export function useWorkPlace(): WorkPlace | null;                          // kept, else the tab's, else the project; null without a project
export function placeOfRoot(root: string | null | undefined): WorkPlace | null;
export interface PlaceItem { id: string; icon: ReactNode; label: string; detail: string; run(): void; }
export function registerPlaceItems(source: (place: WorkPlace) => readonly PlaceItem[]): () => void;   // 38 registers, "Only in CRT-733"
export function placeItems(place: WorkPlace): readonly PlaceItem[];
export interface PlaceState { text: string; tone: "danger" | "info" | "muted"; }        // "2 errors", "building", "1 running"
export function registerPlaceState(source: { read: (root: string) => PlaceState | null; subscribe: (changed: () => void) => () => void; rank: number }): () => void;   // 39 (rank 0), 37 (rank 1)
export function usePlaceState(root: string): PlaceState | null;                                // the first source that has something
```
- Without a factory: `factory: false`, one place (the project), and Run, Build and the branch behave exactly as today, with no place button.
- A kept place whose worktree is gone falls back to following the tab, silently.

### C16. New icons and faces (15)
```ts
<Icon name="hourglass" /> "expand" "gauge" "idea" (outline bulb) "pulse" "done-small" "failed-small" (10 px marks) "role-committer"
// src/ui/RoleFace.tsx — moved from features/factory/shared/RoleFace.tsx, which re-exports it
export function RoleFace(p: { role: Role | "person"; size?: number; title?: string }): JSX.Element;
```
- `hourglass` = somebody or something is waited for. `clock` = a time. Do not mix them.
- Check the exact component and names in `src/ui/icons.tsx` (how other icons are used there wins over this sketch).

### C1. The role Committer
```ts
// Role gains: "committer"
```
- `Role::Committer` is added after `Builder` in the enum. JSON name `"committer"`. Shown name "Committer" (zh "提交员"), short code `C`, icon `role-committer`.
- It has one place, never more. Defaults for a new team and for an old team that has none: count 1, provider `claude`, model `claude-sonnet-5-6`, effort `high`, fallback `["claude-haiku-5-5"]`, when "Every hand-over", responsibility "Sorts what a hand-over changed, leaves out what the task did not need, and writes the commits.", no tools.
- It never holds a task, has no session of its own and no worktree. It is a check at the hand-over, inside the Builder's own tool call.
- Every exhaustive `match` on `Role` needs an arm (rule: it edits nothing, sees what a Reviewer sees, can not be messaged as a holder; `@Committer` goes to the Lead). Sites: `policy.rs:391` (01) · `usage.rs:161` (04) · `health.rs:304` (03) · `engine/talk.rs:263, 696` (02) · `engine/team.rs` ROLES, `engine/work.rs:1481, 1491` (11) · `H/craft.rs:26, 124`, `H/permit.rs:398, 731`, `H/prompts.rs:25` (05) · `H/runner.rs:2510` role_id (08). TypeScript `Record<Role, …>`: `board/BrowserView.tsx:43` (40) · `task/ActivityBox.tsx:44` (23) · `task/standing.ts:27` (19) · `setup/Review.tsx:14` (32) · `sample/people.ts:10`, RoleFace (15) · `place/Conversation.tsx:39` (31) · `manage/healthWords.ts:186` (25) · `manage/team.ts:5, 15` (28).

### C9. The project before its start
```ts
export type FoundWhose = "team" | "you" | "other";
export type OwnWorkKind = "branch" | "conversation" | "pullRequest";
export type OwnWork = { kind: OwnWorkKind; label: string; branch: string | null; commit: string | null; commits: number; uncommitted: number; lastMs: number | null; session: string | null; agent: string | null; pullRequest: number | null; url: string | null; threads: number; author: string | null; asksReview: boolean };
export type FoundEvidence = { id: string; kind: EvidenceKind; text: string; meta: string | null; url: string | null };
export type EvidenceKind = "ticket" | "branch" | "commit" | "pullRequest" | "conversation" | "document" | "file" | "comment";
export type TryState = "notTried" | "trying" | "passed" | "failed" | "canNotRun";
export type TriedCommand = { command: string | null; from: string | null; state: TryState; ms: number | null; passed: number | null; total: number | null; failing: FailingTest[]; missing: MissingTool | null; note: string | null };
export type FailingTest = { name: string; why: string | null };
export type MissingTool = { name: string; said: string; install: string | null };
export type FollowedFile = { path: string; lines: number | null; items: number | null; skill: boolean };
export type LeftFolder = { path: string; uncommitted: number; here: boolean };
export type TicketCounts = { tracker: string; mine: number; others: number; pullRequests: number; read: number; total: number | null };
export type GitState = "ready" | "noRepository" | "noCommit";
export type SetupFacts = { build: TriedCommand; tests: TriedCommand; runs: string[]; follows: FollowedFile[]; tickets: TicketCounts[]; left: LeftFolder[]; oldBranches: number; git: GitState; commitsRead: number };
export type SetupLine = { id: string; who: string; text: string; atMs: number; options: string[]; question: string | null; answered: boolean; pending: boolean };
export type SetupLook = { stacks: string[]; branches: number; trackers: string[]; trackersSignedIn: boolean; agent: string | null; agentInstalled: boolean; agentInstall: string | null; git: GitState; firstCommitFiles: number; leftOut: string[]; host: string | null; canOpenPullRequests: boolean; kept: boolean };
export type FirstCommitFile = { path: string; folder: boolean; wanted: boolean; why: string | null };
export type StartUndoKind = "folder" | "copies" | "messages" | "record";
export type StartUndo = { possible: boolean; whyNot: string | null; removes: StartUndoLine[]; stays: StartUndoLine[]; keptFiles: string[] };
export type StartUndoLine = { kind: StartUndoKind; text: string; meta: string | null };
// FoundTask gains (optional, absent from an older host): whose?: FoundWhose; column?: TaskState; reason?: string | null; order?: number | null; work?: OwnWork | null; key?: string | null; status?: string | null; assignee?: string | null; drafted?: string[]; evidence?: FoundEvidence[]; number?: number | null
// Setup gains (optional, absent from an older host): facts?: SetupFacts | null; talk?: SetupLine[]; stopped?: boolean; acceptedMs?: number | null; progress?: string | null; share?: number | null
// TaskCard gains (optional, absent from an older host): own?: OwnWork | null
// FactorySnapshot gains (optional, absent from an older host): startedMs?: number | null; startCanBeUndone?: boolean
SetupEdit gains: { type: "whose"; task: string; whose: FoundWhose }
SetupEdit gains: { type: "first"; task: string }
SetupEdit gains: { type: "same"; task: string; other: string }
SetupEdit gains: { type: "notPart"; task: string; evidence: string }
SetupEdit gains: { type: "add"; title: string }
SetupEdit gains: { type: "command"; which: SetupCommand; line: string }
SetupEdit gains: { type: "follow"; path: string; on: boolean }
SetupEdit gains: { type: "answerQuestion"; line: string; text: string }
export type SetupCommand = "build" | "tests";
commands.factorySetupLook(): SetupLook
commands.factorySetupForget(): null
commands.factorySetupTry(which: SetupCommand[]): null
commands.factorySetupAsk(text: string): null
commands.factorySetupFirstCommit(): FirstCommitFile[]
commands.factorySetupRepository(files: string[], message: string): null
commands.factoryUndoStartPreview(): StartUndo
commands.factoryUndoStart(): null
```
- Found cards are drawn by one adapter in the page (`setup/plan/foundCard.ts`). `number` is the number the card gets at the start; before that only a team card without a ticket shows it ("#58").
- `SetupEdit`s that name their target (`whose`, `first`, `same`, `notPart`, `editTask`, `accept`, `command`, `follow`) are accepted at ANY revision while the target exists. Only `factory_activate(revision)` is strict.
- After the start `factory_setup` still answers the review, read-only, with `acceptedMs` set ("What Was Found"). A page must therefore test `acceptedMs == null` for "setup is open".
- `factory_setup_try` and `factory_setup_ask` answer at once; results arrive through `FactoryChanged` and `Setup`.
- `own` on a card = work of the person that is not a Jira ticket; such a card has no `mirror`. `handToTeam { task }` works for it too and starts the task from `own.commit` on a new branch; the person's branch is never moved.
- `Setup.share` 0…1 for the progress line; `progress` = the sentence beside it in English host words ("Jira tickets, 14 of 31"), translated by the page like other host sentences.
- Undo the Start: `possible` until the first finished task, push, pull request or comment; `whyNot` says which.

### C2. The Committer: sheet, rules, moves
```ts
export type CommitState = "sorting" | "ready" | "asks" | "heldBack";
export type CommitFileState = "added" | "modified" | "deleted" | "renamed";
export type LeftReason = "made" | "generated" | "notPartOfTask" | "yours" | "secret" | "eitherWay" | "tooLarge" | "onlySpaces";
export type LeftDecision = "included" | "leftOut" | "discarded" | "moved";
export type SecretKind = "fileName" | "privateKey" | "token" | "password" | "looksRandom";
export type SecretFound = { line: number; masked: string; kind: SecretKind; print: string };
export type SheetFile = { path: string; from: string | null; state: CommitFileState; added: number; removed: number };
export type LeftFile = { file: SheetFile; reason: LeftReason; why: string; by: string | null; secrets: SecretFound[]; decision: LeftDecision | null; canDiscard: boolean; movedTo: number | null };
export type SheetCommit = { commit: string; subject: string; body: string | null; files: SheetFile[]; pushed: boolean };
export type CommitSheet = { state: CommitState; candidate: string | null; commits: SheetCommit[]; left: LeftFile[]; sorting: SheetFile[]; adding: string[]; decision: string | null; note: string | null; undo: string | null; pushed: boolean; atMs: number };
export type CommitGroup = "concern" | "handOver";
export type CommitMessageStyle = "history" | "conventional" | "subjectAndReason";
export type CommitLastLine = "nothing" | "signedOff" | "coAuthored";
export type CommitRules = { never: string[]; largerThanKb: number; group: CommitGroup; message: CommitMessageStyle; lastLine: CommitLastLine };
export type OwnFiles = "inHistory" | "keptOut";
export type PlannedCommit = { id: string; subject: string; body: string | null; files: SheetFile[] };
export type OwnCommitPlan = { id: string; branch: string; head: string; commits: PlannedCommit[]; left: LeftFile[]; note: string | null };
export type OwnCommitDone = { branch: string; commits: string[]; note: string | null };
// TaskDetail gains (optional, absent from an older host): sheet?: CommitSheet | null
// Delegation gains (optional, absent from an older host): commit?: CommitRules; ownFiles?: OwnFiles
act({ type: "commitInclude", task: number, paths: string[] })   // Option fields may be null
act({ type: "commitLeaveOut", task: number, paths: string[] })   // Option fields may be null
act({ type: "commitDiscard", task: number, paths: string[] })   // Option fields may be null
act({ type: "commitMoveToTask", task: number, paths: string[] })   // Option fields may be null
act({ type: "commitMessage", task: number, commit: string, message: string })   // Option fields may be null
act({ type: "commitNotSecret", task: number, path: string, prints: string[] })   // Option fields may be null
act({ type: "commitUndo", task: number, undo: string })   // Option fields may be null
commands.factorySheetDiff(task: number, commit: string | null): string
commands.factoryCommitPlan(paths: string[], request: RequestId): OwnCommitPlan
commands.factoryCommitCreate(plan: OwnCommitPlan, request: RequestId): OwnCommitDone
commands.factoryCommitUndo(commits: string[]): null
```
- `Default` of `CommitRules` = the presets on the canvas: never `.openidea/**`, `.env*`, `*.pem`, `*.key`, `test-results/**`, `tmp/**`; 1024 KB; Concern; History; Nothing. `Default` of `OwnFiles` = `InHistory` (what an old record meant); a NEW setup writes `KeptOut`.
- `SecretFound.masked` never holds more than the first 4 characters and dots. `print` is a blake3 hash (hex) of the value: "Not a Secret" remembers the print, never the value. No other field, log line, error, prompt or diff may hold the value.
- `sheet.decision` is the id of the open decision that belongs to the sheet (a normal `Decision` of kind `choice`, id prefix `commit-`). Its options, in this order. EitherWay: `leaveOut` "Leave It Out" (recommended), `include` "Include It", `move` "Move to Its Own Task". Secret: `moveKey` "Move It to .env.local" (recommended), `notSecret` "Not a Secret". An EitherWay question blocks nothing (`blocks` empty, the file stays out, the candidate goes on to the Tester). A Secret question holds back only when the file is needed (state `HeldBack`).
- `undo` names the last move that can be taken back; `CommitUndo` answers it. After the first push there is no undo and no message change: `pushed` is true and the page hides both.
- `factory_sheet_diff`: unified diff of one commit of the sheet, or with `commit: null` of every file left out, being added or being sorted, against the base. Always masked. Files over the size limit and binary files have a header and no body.
- `CommitMoveToTask` answers a receipt whose `made` is the number of the new card (as text). Its title is the file's reason in words ("Reformat OrderMapper.cs"), its one check "The change is in, and nothing else changes", and it starts from a patch kept in the factory's data folder.

### C8. Limits, waiting starts, access
```ts
// UsagePart gains (optional, absent from an older host): agentsCpu?: number | null; agentsMemoryGb?: number | null
// WaitingStart gains (optional, absent from an older host): id?: string | null; yours?: boolean; config?: string | null; place?: string | null
act({ type: "giveBackAccess", grant: string })   // Option fields may be null
commands.factoryStartNow(id: string): null
```
- IDE column = parts with `place: "ide"` + the `agents*` numbers of every other part. Project column = every other part without its `agents*` numbers. The sum equals the total by construction; the total never comes from adding.
- `agents*` count the agent's own process and the helpers it started for itself as far as the process tree tells; what it builds, tests and runs is the project's.
- `yours` = a start of the person that waits at a limit. `config` = its configuration name, `place` = "orders" or the task's name as `#52`. `factory_start_now` lets that one start past the limit, once. "Do Not Start" cancels the `RequestId` of `run_start` (`cancel_request`).
- Your start stands before the agents' starts that wait, never before one that has begun.
- `GiveBackAccess` undoes `revokeAccess` with the grant's old end, when that end has not passed. Rust: `engine::access::give_back(c, grant)` (04).

### C10. A run knows its place
```ts
export type RunOwnerKind = "you" | "member" | "agent";
export type RunOwner = { kind: RunOwnerKind; name: string; role: string | null; task: number | null; startedBy: string | null; taken: boolean };
// RunInfo gains (optional, absent from an older host): root?: string | null; startedMs?: number | null; owner?: RunOwner | null; port?: number | null
onIdeEvent: { type: "runsChanged"; root: string }
commands.runPlaceList(): RunInfo[]
commands.runTakeOver(id: RunId): RunInfo
commands.runHandBack(id: RunId): RunInfo
commands.runStart(config: RunConfig, place: string | null, onOutput: Channel<OutputChunk>, request: RequestId | null): RunInfo
```
- `root` = the folder the run belongs to: the project's root or the worktree of a task. It is the identity together with the configuration: the same configuration may run once per root. `run_start`'s new `place` is that root; `null` = the window's project, exactly as today.
- `role` is the role id of the factory (`"tester"`) and `name` its shown name, stored when the run starts, because a member may be replaced later.
- `taken`: the person took it over. An agent's stop, restart or start of the same configuration in the same root is refused with "The person took this run over. Leave it alone, and use the one that runs." Hand back removes that.
- When the person stops a run of an agent, the agent's next question about it answers `stoppedByUser`, for all three ways it can have started it.
- `run_place_list` lists the runs of the project and of every worktree in `<project>.worktrees`. `RunsChanged` is sent when one starts, stops or changes hands.
- `RunId` as today. `port` = known from the declared address or, on macOS and Linux, from the process; `null` otherwise. The slot is chosen by the run's root, not by the window's.

### C11. A build knows its place
```ts
export type BuildResultKind = "passed" | "failed" | "stopped";
export type BuildProblem = { file: string | null; line: number | null; column: number | null; message: string };
export type BuildMark = { root: string; running: boolean; share: number | null; result: BuildResultKind | null; endedMs: number | null; by: RunOwner | null; problems: BuildProblem[]; more: number; changedSince: string | null; known: boolean };
onIdeEvent: { type: "buildsChanged"; root: string }
commands.buildMarks(): BuildMark[]
commands.buildRun(kind: BuildKind, file: string | null, cmake: string | null, place: string | null, request: RequestId, clear: string[], onEvent: Channel<BuildEvent>): BuildResult
```
- `place` = root of a worktree of this project, or `null` for the window's project. Any other path is refused.
- `changedSince` = one file that changed after the build ended ("Shop.cs"), `null` = up to date. `known: false` = no record: say "Nobody has built it here yet" only if there is no record at all.
- `problems` at most 20, `more` = the rest. For an agent's build that went through a routed command there is only `result` (no problems): the page says "Failed", never a number.
- `share` only where the tool reports one (the IDE's Java build, Maven with several modules).
- `RunOwner` is the type of C10, declared in `ide-run` (12) and reused.


## Rules for every package

**You run nothing.** No build, no tests, no formatter, no type check, no dev server, no Git command that writes. About forty other agents write in the same working tree at the same time. One integrator builds and tests afterwards. So read more than usual, copy the patterns next to your code, and re-read what you wrote.

- **Only your files.** You may read everything. You write only the files listed under "Your files" (and further new files in folders where you already create some, if you list them in your report). If something outside is needed, describe it in your report: file, place, exact change. Never "quickly fix" a neighbour's file.
- **Never touch:** `src/platform/locales/**`, `src/bindings.ts`, `src/features/index.ts`, `src/platform/keymaps/*`, `Cargo.toml`, `Cargo.lock`, `package.json`, `plugins/themes.md`.
- **Contracts are fixed.** Names, fields and signatures under "Contracts" are the same text in every brief. Code against them even when the other side is not there yet. If one is wrong, keep to it, and say it in your report.
- Line numbers were read before the round and may have moved; find the place by its words.
- When the inventory extract at the end and this brief say different things, **the brief wins**. When a picture and the canvas source differ, the source wins. Known flaws of the canvas that you do not copy are named in the checklist.
- The canvas is a drawing: copy what it shows and says, not its code.
- Keep comments rare and useful. Match the style around you. Simple English in every text people see; no em dashes.
- **Privacy.** All sample and test content is made up: the restaurant project `orders`, the people Ida Holm, Noor Bakr and Sam Okoro, tickets CRT-…. Never a real company, host, address or person, never a path of this computer, never a real-looking secret (build fake ones from two pieces in the source).
- People whose pronouns are not stated are "they".

**Frontend.** CSS Modules and tokens only, no hex values. Parts from `src/ui/` before own ones. Icons from `src/ui/icons.tsx`, never emoji. Real `<button>` and `<input>`; an icon button has `aria-label` and a tooltip. The hand cursor only on links. `gap` from `--space-*` where a value is on it. Type 11, 12, 13, 15. Dialogs never dim the window. Features never import each other: actions, contributions and services instead. No lookbehind in regular expressions (WebKit). Commands in Title Case, headings in sentence case. Everything works with the keyboard; focus is visible, stays inside a popup and goes back to where it came from. Meaning is never carried by colour alone.

**Both themes and narrow windows** belong to every checklist item you see on a screen: Islands Dark and Islands Light, and 1440, 1100 and 900 px with the Lead window open and closed. Text gives way before buttons do; nothing is cut in half; long German-length strings do not break a row.

**Texts.** Write with `t("key")` / `tx("English text")` / `` tx`…` `` as the code around does. Do not edit the catalogs (`src/platform/locales/*.json` and `src/platform/locales/text/*.json`): write these files, flat JSON. A text with a count needs a message key such as `factory.commit.files` with plural forms, used with `t(…)`; the merge script puts keys of that shape into the message files by itself:
- `scratch/impl3/text/15.en.json` and `15.zh.json`: every NEW key, in both (for a plain English key the en value is the same text; Chinese in the words `zh.json` already uses: look them up).
- `scratch/impl3/text/15.rename.json`: `{ "old key": "new key" }` for keys that only change a placeholder or a full stop; it is applied in all languages.
- `scratch/impl3/text/15.remove.json`: `["key", …]` that nobody uses any more. Search the whole of `src/` first; if another package may still use it, say so in the report instead.
A stale or missing key fails `textCatalog.test.ts`.

**The factory feature** is a layer over the IDE: in a project without a factory nothing of what you build may be visible or cost anything, unless the brief says so.

## When you are done

Go through the checklist once more with the pictures open and tick each line honestly. Then write `factory/reports/15-seams.md`: files changed and new · checklist lines not done, and why · what the integrator must know (order, expected test changes, requests to other packages with file and exact change) · new host sentences · what could not be checked because nothing was run. Short.

## Extract: what the app has today, and the exact difference

Read in the code before the round. `F/` = `src/features/factory/`, `H/` or `host/` = `crates/ide-host/src/factory/`, `E/` or `fac/` = `crates/ide-factory/src/`; `M/`, `B/`, `P/` = `F/manage/`, `F/board/`, `F/place/`. "Decisions" or "open questions" in it are settled by the brief above.

### From inventory/shared.md

##### B1. The one helper

`ticketOf(card)` in `F/shared/ticketSummary.ts:5` already answers "mirror key, linked ticket, or a Jira `external.label`". Build on it; do not write a second rule. New file `F/shared/names.ts` (every place that shows a name is in the factory feature; other features receive finished strings through contributions, so no platform service is needed):

```ts
type Named = Pick<TaskCard, "id" | "ticket" | "external" | "mirror" | "review">;
type Known = Pick<FactorySnapshot, "cards" | "setAside">;

/** "PR 8768", "CRT-733" or "#53". */
export function nameOf(card: Named): string;            // review → tx`PR ${n}`; ticketOf(card) ?? `#${id}`
/** For code that has only the number. Unknown → `#id`. */
export function taskName(id: number, factory?: Known | null): string;   // default: useFactory.getState().factory
export function useTaskName(id: number): string;
/** "CRT-733 Refuse orders after closing". */
export function taskTitle(card: Named & Pick<TaskCard, "title">): string;
/** Plain text for tooltips, aria-labels, notices: `#53` of a known task becomes its name. */
export function withNames(text: string, factory?: Known | null): string;
```

`withNames` leaves alone: unknown numbers, `` `code` ``, `#42/message-a1` (`shared/mentions.ts:17 linkTo`), Markdown headings, other trackers' `#1044`.

##### B2. How prose is resolved

The record and the agents keep `#N`. The page resolves it when it draws. Nothing is rewritten in the store.

| Prose goes through | Change |
|---|---|
| `F/shared/ui.tsx:202` `TaskRef({ id, title })` draws `#{id}` | draw `useTaskName(id)`. Looks only in `cards` today (`:203`); add `setAside`. Fixes `Links` (`:255`), `LinkedText`, `MessageText.tsx:188`, `design/Thread.tsx:29` at once |
| `F/shared/ui.tsx:257` `Links.known` | also `setAside`; also turn ticket keys into links (today only `MessageText` does, `TicketKey` `:85-104`) |
| `F/shared/MessageText.tsx:85` `TicketKey` runs `factory.ticket.open` | canvas `rich()`: opens the task when the team has one for that key, else the ticket. Use `taskOfTicket` |
| `F/shared/MessageText.tsx:68` "a message on #{task}" | name |
| `F/shared/message-blocks.ts:169` `plainOf` writes `#${s.text}` (copy as text, `oneLine`) | `taskName` |
| Host sentences: `shared/hostSentences.ts`, `hostWords.ts` `worded()` | Keep `#{id}` in the rules and their 30 catalog keys: they match the English record. Run `withNames(worded(text))` after. Never inside `worded`, which caches by text |
| `F/shared/decide.ts:56` regex `^Allow for #(\d+) Only$` | keep the regex; build the label with the name |

Plain-text users of host sentences that need `withNames` after `worded`/`inOneVoice`: `board/Card.tsx:395` and the card's line, `board/notify.ts:97-98`, `board/waits.ts:63-64,94`, `shared/NeedsBadge.tsx:99,181`, `board/sessions.ts:24`, `place/rows.ts:92`, `place/talk.ts:59`, `place/AllLive.tsx:41-42`, `board/SetAside.tsx:53`, `board/Resume.tsx`, `shared/Message.tsx:355` and others there, `manage/LimitsPopup.tsx:79-80`, `task/TicketPage.tsx:557`, `board/menu.ts:68`, `board/Board.tsx` held line. `CodeText` (`ui.tsx:225`) can do it for its callers.


##### D8. Icons

App names from `ui/icons.tsx`. Status glyphs (dashed ring, filling, amber) are CSS in both (`shared/StatusChip.tsx:13`): done.

| Canvas | App | |
|---|---|---|
| ticket, archive, people, phone, flow | `ticket` (same path), `archive`, `people`, `mobile`, `api-flow` | there |
| bell, eye, branch, search, filter, refresh, gear, pin, lock, copy, trash, edit, undo | same name or `settings`, `clock`=history | there |
| link | `code-link` | there |
| spark | `optimize-prompt` (other proportions) | there |
| ring (dashed, r 4.5) | `step-pending` (dashed, r 5) | there |
| warn, fail, info (outlines) | `warning`, `error`, `info` are **filled and coloured** | differs: a notice or a row drawn "in the tone's colour" gets the solid JetBrains icon. Keep the app's |
| bulb (outline) | `bulb` is JetBrains' **yellow** bulb; `skills` is an outline bulb | use `skills`, or add |
| **hourglass** | missing; the app says "waits" with `clock` | add |
| gauge | missing (`toolwindow-profiler` is near) | add if the Usage page needs it |
| expand | missing (`fullscreen` is four corners) | add for the ticket card |
| layers | `layers`, slightly other path | there |

To add under `ui/openidea/general/` with `stroke="#6C707E"`, `fill="none"`, round caps and joins:

- `hourglass`: `M4 2.5H12M4 13.5H12M5 2.5V5C5 6.5 6.6 7.2 8 8C9.4 7.2 11 6.5 11 5V2.5M5 13.5V11C5 9.5 6.6 8.8 8 8C9.4 8.8 11 9.5 11 11V13.5`
- `expand`: `M9.5 2.5H13.5V6.5M13.5 2.5L9 7M6.5 13.5H2.5V9.5M2.5 13.5L7 9`
- `gauge`: `M3.4 12.5C2.2 11.4 1.5 9.8 1.5 8C1.5 4.4 4.4 1.5 8 1.5C11.6 1.5 14.5 4.4 14.5 8C14.5 9.8 13.8 11.4 12.6 12.5H3.4Z`, `M8 8.5L10.75 5.25`, dot at 8, 8.75 r 1
- `bulb` outline (name it `idea`): `M5.75 10.5C4.4 9.75 3.5 8.4 3.5 6.5C3.5 4 5.5 2 8 2C10.5 2 12.5 4 12.5 6.5C12.5 8.4 11.6 9.75 10.25 10.5V12H5.75V10.5ZM6.5 14H9.5`

Where the canvas draws the hourglass (none of it on the board): the overview's "now" row (`one.mjs:39`, info), a reviewer who has not voted (`review.mjs:83`), waiting in the run window (`run.mjs:84, 96`, amber), limits "waits" (`usage.mjs:125`, amber). App places that use `clock` for the same: `shared/Message.tsx:56, 203, 421`, `manage/LimitsPopup.tsx:328`, `place/AllLive.tsx:35`, `task/review.ts:40`, `setup/Reading.tsx:69`, `manage/healthWords.ts:21`. `clock` stays where a time is meant (`Properties.tsx:309`, `Lead.tsx:168`).

---


### From inventory/run.md

#### 2. Seams

```ts
// src/workbench/contributions/registry.ts:100
interface TitleItemContribution { id; align: "left"|"right"; priority: number; component: ComponentType; title?; icon?; group?: string }
// build/index.ts:  registerTitleItem({ id: "build.project", …, align: "right", priority: -1, group: "run" })
// run/index.ts:776: registerTitleItem({ id: "run.widget", …, align: "right", priority: 0 })

// src/features/run/processes.ts
interface RunProcess { key; name; configId: string|null; status: "starting"|"running"|"paused"|"stopping"; debug: boolean;
  startedAt: number|null; session?: RunSession; url: string|null; answered: boolean; startedBy: string|null; agent: string|null;
  color: string; rerun: (() => void)|null; stop: () => void }
function runProcesses(sessions, debug, apps, building, attached = new Set()): RunProcess[]
// src/features/run/top.ts
function shownConfigId(topId, selectedId, configs, live, failed = new Set()): string | null
function putOnTop(configId: string, flash = false): void;   function followRuns(): () => void
// src/features/run/store.ts:1317
function startRun(config: RunConfig, reuse?: string, baseConfig?: RunConfig, options: StartRunOptions = {}): Promise<RunSession|null>
// src/workbench/flutterDevices.ts:124
function sameRunInstance(a: RunConfig, b: RunConfig): boolean   // only id + Flutter device
// actions: run.runConfig arg: id | { config, temporary?, select?, onExit? };  run.mcpStart arg: { config, agent: McpRunAgent|null }

// src/features/factory/board/browserModel.ts:187
function inWorktree(config: RunConfig, task: number, root: string, worktree: string): RunConfig   // id "factory:<task>:<id>"
// src/features/factory/place/context.ts
const worktreesOf = ({members}, details: Iterable<TaskDetail>) => { root, branch, task }[]
const worktreeOf = (path: string, factory, details) => { root, branch, task } | undefined
function pageOf(input: EditorInput|null, factory, details?, root?, {view, words, tx}?): Page | null
function useActiveInput(): EditorInput | null
// src/workbench/backgroundWork.ts
function useBackgroundWork(root: string|undefined): readonly BackgroundCheckout[]   // {root, branch, unsaved, runs: string[], debugSessions: string[], busyTerminals}
// src/features/build/store.ts
useBuildRun: BuildState { request, kind, file, cmake, …, title, system, status: "running"|"success"|"failed"|"cancelled"|null, message, durationMs, messages, lines, files, selected, … }
// src/workbench/contributions/runDebug.ts:554
interface BuildCompletedEvent { kind: "compileFile"|BuildKind; file: string|null; system: string; userInitiated: boolean }  // successes only
// src/features/factory/shared/RoleFace.tsx:28
function RoleFace({ role: Role|"person", size = 18, title }: RoleFaceProps)
```

`src/workbench/contributions/place.ts` is **not** this: it is `EditorPlace`, tabs that many kinds share. Name the new service differently.

```rust
// ops/run.rs:449
pub async fn run_start(host: &Host, window: &str, config: RunConfig, on_output: Channel<OutputChunk>, request: Option<RequestId>) -> IdeResult<RunInfo>
pub fn run_running(host: &Host, window: &str) -> IdeResult<Vec<RunInfo>>          // :1206, exact root only
pub async fn run_attach(host, window, id: RunId, on_output) -> IdeResult<RunAttach> // { info, config, buffered }
// ide-run/src/lib.rs:286
pub struct RunInfo { id: RunId, config_id: String, name: String, pid: Option<u32>, running: bool, pty: bool }
// ops/build.rs:2152
pub async fn build_run(host, window, kind: BuildKind, file: Option<PathBuf>, cmake: Option<String>, request, clear: Vec<PathBuf>, on_event: Channel<BuildEvent>) -> IdeResult<BuildResult>
// ide-build/src/compile/up_to_date.rs:63 — Maven only, single project
pub fn menu_up_to_date(cache, root, model, file, cancel) -> bool;  pub fn record_menu_build(cache, root, model, file, cancel)
// checkout_ports.rs
pub(crate) fn slot(&self, root: &Path) -> u16;   pub(crate) fn apply(config: &mut RunConfig, root: &Path, slot: u16)
// mcp/run/exec.rs
pub(crate) fn caller_worktree(call: &Call) -> Option<PathBuf>;  pub(crate) fn into_worktree(config: &mut RunConfig, root: &Path, worktree: &Path);  pub(crate) fn stopping(id: RunId)
// factory/gate.rs
pub async fn room(running: &Running, start: Start, wanted: impl Fn(&State) -> bool + Send + Sync, cancel: &CancellationToken) -> IdeResult<Option<Room>>
// ide-factory/src/line.rs
pub struct Start { kind: StartKind, task: Option<u32>, member: Option<String>, what: Option<String> }   // Task|Session|Check|Build|Server|Landing
// McpRunAgent { task_id, title, provider, branch };  Member { name, label, short, role, task, session: Option<String> /* AgentTask::id */, worktree, branch, … }
```

- **Who runs it:** `McpRunAgent.task_id` is `AgentTask::id`; `Member.session` is documented as the same id. Joining them gives role and task. By reading only, **unverified** live. A replaced member's old session no longer matches: store role, name and task when the run starts.
- **CSS:** `.control`, `.slot`, `.others`, `.grouped`, `.flash`, `.progress`, `.stopAll` in `RunControl.module.css`; data attributes used by tests: `data-run-control`, `data-run-chooser`, `data-run-slot`, `data-run-others`, `data-run-phase`, `data-title-item`.


