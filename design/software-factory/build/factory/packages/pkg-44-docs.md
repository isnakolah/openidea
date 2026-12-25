# Package 44: docs

Make the guide say what the pages now show, in English and in Chinese, in the words of the app.

Repository: the repository (branch `dogfood`, the working tree as it is). The whole plan: `factory/PLAN.md` (you do not need it to start). Everything below is all you need.

## Your files

Existing files you own:
- `docs/en/guide/software-factory/board.mdx`
- `docs/en/guide/software-factory/decisions.mdx`
- `docs/en/guide/software-factory/index.mdx`
- `docs/en/guide/software-factory/known-limits.mdx`
- `docs/en/guide/software-factory/limits.mdx`
- `docs/en/guide/software-factory/recovery.mdx`
- `docs/en/guide/software-factory/start.mdx`
- `docs/en/guide/run.mdx`
- `docs/en/guide/build-tools.mdx`
- `docs/zh/guide/software-factory/board.mdx`
- `docs/zh/guide/software-factory/decisions.mdx`
- `docs/zh/guide/software-factory/index.mdx`
- `docs/zh/guide/software-factory/known-limits.mdx`
- `docs/zh/guide/software-factory/limits.mdx`
- `docs/zh/guide/software-factory/recovery.mdx`
- `docs/zh/guide/software-factory/start.mdx`
- `docs/zh/guide/run.mdx`
- `docs/zh/guide/build-tools.mdx`

New files:
- none

Nobody else writes in these.

## Not yours, and limits

- No screenshots, no new page in `docs.json` (add sections to the pages that exist).
- Nothing the app can't do: read "Cannot be built as designed".

## What it must look like and do

Canvas sources (under `scratch/wb2/`; exact words, sizes, colours, behaviour):
- pictures of all artboards; PLAN.md "Decisions" and "Cannot be built as designed"

## Checklist

- [ ] `start.mdx`: Make … a Factory (Search Everywhere, Settings), the start page, reading, the plan, whose a card is, Start, Undo the Start until when, no Git, over SSH, a missing tool, failing tests.
- [ ] `board.mdx`: cards by their Jira key, one page for a task and its ticket, overview, chat with its pills and what posts at once, History, Details, what the Committer does, how to include, leave out, discard, move, edit a message, before and after the push, what it can't see.
- [ ] `decisions.mdx`: rules, wordings, proposals, the Committer's questions. `index.mdx`: Factory view with its sections, Health, looking back (:27-31). `limits.mdx`: IDE and project, your start waits, Start Now (:12). `recovery.mdx`: snapshots of the Committer and where they are, undo. `known-limits.mdx`: the list of the plan that concerns users.
- [ ] `run.mdx` :12 and `build-tools.mdx`: place button, runs in several places, Take Over, Build's own group and marks.
- [ ] Commit window: Sort and Commit… where committing is described on these pages.
- [ ] Chinese: the same sections, the app's own words from `zh.json` and from the packages' `*.zh.json` fragments.

### Motion

- [ ] None.
- [ ] Reduced motion: nothing moves, at most an 80 ms fade. Typing, dragging, scrolling and resizing animate nothing. First render: nothing. Focus and clicks never wait.

## Tests you write

- [ ] Links and anchors exist; button names are spelled as in `en.json` / the fragments.

## Contracts

The types come from `src/bindings.ts` once the integrator has generated it (import them from `@/platform/ipc` as the code around does). Command results go through `call` as usual; factory commands through `factoryClient()` (15). Fields that are *gained* are optional: read them with a default.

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

### C7. Rules, wordings and proposals in Health
```ts
export type RuleGroup = "work" | "report" | "hands";
export type RuleProposalKind = "newRule" | "newWording";
export type RuleWording = { text: string; atMs: number; by: string };
export type RuleProposal = { id: string; kind: RuleProposalKind; rule: string | null; name: string; group: RuleGroup; text: string; before: string | null; message: string | null; said: string | null; atMs: number };
export type RetroFound = { text: string; task: number | null; fixedBy: number | null };
export type RetroSpan = "building" | "testing" | "waitingForTester" | "waitingForYou" | "buildingAgain";
// HealthRule gains (optional, absent from an older host): name?: string | null; group?: RuleGroup | null; text?: string | null; suggestedBy?: string | null; ranUnder?: number | null; rewordedMs?: number | null; earlier?: RuleWording[]
// Health gains (optional, absent from an older host): proposals?: RuleProposal[]
// FactorySnapshot gains (optional, absent from an older host): rulesInEffect?: number
// RetroTime gains (optional, absent from an older host): span?: RetroSpan | null
// RetroModel gains (optional, absent from an older host): size?: TaskSize | null; atLeastUsd?: number | null
// Retro gains (optional, absent from an older host): late?: RetroFound[]; lookedAt?: number | null
// HealthAbout gains: { type: "leftOut"; pattern: string; times: number }
// HealthFixKind gains: "ignore"
act({ type: "proposeRule", rule: string | null, name: string, group: RuleGroup, text: string, message: string | null })   // Option fields may be null
act({ type: "answerRule", proposal: string, accept: boolean })   // Option fields may be null
act({ type: "reopenRule", proposal: string })   // Option fields may be null
act({ type: "rewordRule", rule: string, text: string })   // Option fields may be null
act({ type: "undoWording", rule: string })   // Option fields may be null
```
- `rule` everywhere is `HealthRule.id`. `text` is the exact text agents read. `name` is at most 60 characters; `null` for rules of an earlier version (the page then uses the first words of the text). `group` `null` counts as `Work`, except a permission rule: `Hands`.
- `ProposeRule` is the Lead's (tool `board_rule`); with `rule` set it is a new wording and replaces an older open proposal for the same rule. The person's `RewordRule` applies at once: new text, `ran_under` counts from zero, the old text goes to `earlier` (10 kept). `UndoWording` puts the newest of `earlier` back.
- `AnswerRule` with `accept: true` applies it, `false` drops it; the Lead is told either way with its next turn. `ReopenRule` = Undo of the toast (puts the rule and the proposal back as they were).
- `FactorySnapshot.healthWaiting` counts proposals too.
- Every agent reads every rule in effect when it starts, the Lead included. Rust: `engine::rules::for_role(state: &State, role: Role) -> Vec<String>` (03), used by `H/prompts.rs` (05). A new wording reaches a running agent with its next task.
- `HealthAbout::LeftOut`: what the Committer left out in 3 commits or more, from `TaskRecord.sheet` (kept there by 11). Accepting it adds the pattern to `Kept.ignore: Vec<String>`; `engine::rules::to_ignore(state) -> Vec<String>` is read by 10, which adds one commit "Ignore test-results/" with the next task.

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

## When you are done

Go through the checklist once more with the pictures open and tick each line honestly. Then write `factory/reports/44-docs.md`: files changed and new · checklist lines not done, and why · what the integrator must know (order, expected test changes, requests to other packages with file and exact change) · new host sentences · what could not be checked because nothing was run. Short.

## Addendum from the orchestrator (binding)

- [ ] The recovery page (and its Chinese twin) gains a short part "Going back to an older OpenIDEA": the first time this version opens a factory for writing it keeps a copy of the record as it was, `factory.format1.sqlite3`, beside `factory.sqlite3` in the factory's data folder; to go back, quit OpenIDEA, move `factory.sqlite3` away and rename the copy to `factory.sqlite3`; what the team did after the upgrade is not in the copy. Package 01 owns the behaviour; read its brief's addendum for the exact names.
- Before you write, list `factory/reports/` and read `factory/build-log.md`: every line that names your package or a file of yours is yours to do, and every report's "For package NN" with your number.
- The person's order of 23 Dec: a project that already has a factory made by the previous version must open in the new version and simply work (package 46, `pkg-46-migration.md`). In your files, never assume a field the previous version did not store is present: an older task, question, comment or setting shows a sensible value, never a crash, an empty box, "undefined", a negative number or a date of 1970. Package 46 may leave exact changes for you under your number in `reports/46-migration.md`: read it before you finish if it exists.
- Add a short page (en and zh) on updating a project that already has a factory: what happens on the first open, where the copy of the record is kept, what is new, how to go back; the paragraph will be under "For package 44" in `reports/46-migration.md`.
