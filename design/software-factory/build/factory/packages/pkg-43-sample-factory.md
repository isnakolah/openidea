# Package 43: sample-factory

Write the sample factory for Health, limits, team, access and the setup of a project, one scene per artboard with exactly its name.

Repository: the repository (branch `dogfood`, the working tree as it is). The whole plan: `factory/PLAN.md` (you do not need it to start). Everything below is all you need.

## Your files

Existing files you own:
- `src/features/factory/sample/health.ts`
- `src/features/factory/sample/manage.ts`
- `src/features/factory/sample/limits.ts`
- `src/features/factory/sample/lead.ts`
- `src/features/factory/sample/lead.test.ts`
- `src/features/factory/sample/talk.ts`
- `src/features/factory/sample/setup.ts`
- `src/features/factory/sample/scenes/manage.ts`
- `src/features/factory/sample/scenes/lead.ts`
- `src/features/factory/sample/scenes/setup.ts`
- `e2e/factory.spec.ts`
- `src/features/factory/sample/kindsTwo.module.css`

New files:
- `src/features/factory/sample/rules.ts`
- `src/features/factory/sample/scenes/factory.ts`
- `src/features/factory/sample/scenes/setupPage.ts`

Nobody else writes in these.

## Not yours, and limits

- `scene.ts`, `client.ts`, `current.ts`, `people.ts` are 15's.

## What it must look like and do

Canvas sources (under `scratch/wb2/`; exact words, sizes, colours, behaviour):
- boards-factory.mjs, boards-setup.mjs
- logic/health.js:5-64, logic/factory.js:15-60, logic/setup.js:15-60, 104-137, 170-201, 275-301
- `src/css.mjs`: colours and breakpoints; `boards-*.mjs`: the state each board starts in

## Checklist

- [ ] `scenes/factory.ts` exports `factoryScenes`: Factory, FactoryOpen, FactoryLight, FactoryApplied, FactoryRules, FactoryRulesLight, FactoryManyRules, FactoryAsk, FactoryProposal, FactoryProposalLight, FactoryReword, FactoryLimits, FactoryLimitsNarrow, FactoryLimitsEdit, FactoryLimitsLight, FactoryFull, FactoryTeam, FactoryTeamEdit, FactoryAccess, MotionHealth, MotionHealthAsk.
- [ ] `scenes/setupPage.ts` exports `setupPageScenes`: the 15 Setup names. SetupReading goes on by itself (step every 700 ms, not under reduced motion), Stop and Go On work, Start leads to the running board, Undo back to the plan.
- [ ] A project without a factory, with a kept one, not in Git, over SSH without an agent, with a missing tool, with failing tests, with nothing open.
- [ ] `rules.ts`: 7 rules and the long list; one proposal of each kind; look-back as values.
- [ ] Numbers of IDE and project add up to the total. Memory at its limit with two agents' starts and one of the person's.
- [ ] Older scenes keep working; `e2e/factory.spec.ts` opens every scene of 42 and 43 by name and expects no page error.

### Motion

- [ ] Scenes only.
- [ ] Reduced motion: nothing moves, at most an 80 ms fade. Typing, dragging, scrolling and resizing animate nothing. First render: nothing. Focus and clicks never wait.

## Tests you write

- [ ] `e2e/factory.spec.ts` with all names: the 12 Commit, 25 of `onePage`, 8 of `motion`, 21 and 15 of yours, and the ones it has today.

Vitest beside the code (style of the neighbouring `*.test.tsx`). Playwright: open `/?factory=<Scene>`, wait for `html[data-factory-scene=open]`, collect page errors as `e2e/factory-changes.spec.ts` does. Scenes have the names of the artboards; 42 and 43 write them (run scenes: 37). Never weaken an expectation just because it is in the way: change it only when the behaviour changed on purpose, and say so.

## Contracts

The types come from `src/bindings.ts` once the integrator has generated it (import them from `@/platform/ipc` as the code around does). Command results go through `call` as usual; factory commands through `factoryClient()` (15). Fields that are *gained* are optional: read them with a default.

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

### C1. The role Committer
```ts
// Role gains: "committer"
```
- `Role::Committer` is added after `Builder` in the enum. JSON name `"committer"`. Shown name "Committer" (zh "提交员"), short code `C`, icon `role-committer`.
- It has one place, never more. Defaults for a new team and for an old team that has none: count 1, provider `claude`, model `claude-sonnet-5-6`, effort `high`, fallback `["claude-haiku-5-5"]`, when "Every hand-over", responsibility "Sorts what a hand-over changed, leaves out what the task did not need, and writes the commits.", no tools.
- It never holds a task, has no session of its own and no worktree. It is a check at the hand-over, inside the Builder's own tool call.
- Every exhaustive `match` on `Role` needs an arm (rule: it edits nothing, sees what a Reviewer sees, can not be messaged as a holder; `@Committer` goes to the Lead). Sites: `policy.rs:391` (01) · `usage.rs:161` (04) · `health.rs:304` (03) · `engine/talk.rs:263, 696` (02) · `engine/team.rs` ROLES, `engine/work.rs:1481, 1491` (11) · `H/craft.rs:26, 124`, `H/permit.rs:398, 731`, `H/prompts.rs:25` (05) · `H/runner.rs:2510` role_id (08). TypeScript `Record<Role, …>`: `board/BrowserView.tsx:43` (40) · `task/ActivityBox.tsx:44` (23) · `task/standing.ts:27` (19) · `setup/Review.tsx:14` (32) · `sample/people.ts:10`, RoleFace (15) · `place/Conversation.tsx:39` (31) · `manage/healthWords.ts:186` (25) · `manage/team.ts:5, 15` (28).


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
- `scratch/impl3/text/43.en.json` and `43.zh.json`: every NEW key, in both (for a plain English key the en value is the same text; Chinese in the words `zh.json` already uses: look them up).
- `scratch/impl3/text/43.rename.json`: `{ "old key": "new key" }` for keys that only change a placeholder or a full stop; it is applied in all languages.
- `scratch/impl3/text/43.remove.json`: `["key", …]` that nobody uses any more. Search the whole of `src/` first; if another package may still use it, say so in the report instead.
A stale or missing key fails `textCatalog.test.ts`.

**The factory feature** is a layer over the IDE: in a project without a factory nothing of what you build may be visible or cost anything, unless the brief says so.

## When you are done

Go through the checklist once more with the pictures open and tick each line honestly. Then write `factory/reports/43-sample-factory.md`: files changed and new · checklist lines not done, and why · what the integrator must know (order, expected test changes, requests to other packages with file and exact change) · new host sentences · what could not be checked because nothing was run. Short.

## Extract: what the app has today, and the exact difference

Read in the code before the round. `F/` = `src/features/factory/`, `H/` or `host/` = `crates/ide-host/src/factory/`, `E/` or `fac/` = `crates/ide-factory/src/`; `M/`, `B/`, `P/` = `F/manage/`, `F/board/`, `F/place/`. "Decisions" or "open questions" in it are settled by the brief above.

### From inventory/factory.md

##### 1.3 Factory, FactoryLight, FactoryOpen, FactoryBoard, FactoryApplied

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

##### 1.4 FactoryRules, FactoryRulesLight, FactoryManyRules, FactoryReword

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


##### 1.7 FactoryLimits, FactoryLimitsLight, FactoryLimitsNarrow, FactoryFull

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


##### 1.10 FactoryTeam, FactoryTeamEdit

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

##### 1.11 FactoryAccess

| Element | Status | Difference |
|---|---|---|
| Fact "1 active now, on top of what each role always has" | missing | |
| Columns Task, What, Given, Used for, state; active first | partial | `AccessView` has Until as its own column; order done (`inLedgerOrder`) |
| "14:18, until this run ends", "13:05 to 13:40" | partial | `worded(g.until)`, "Ended {stamp}" |
| Revoke; "Taken back. The Tester is told." with Undo | partial | `revokeAccess`. NO action gives it back |
| Standing permission as a row "All", "now, until you revoke it", "From Health, for Builders" | missing | Is a `HealthRule` with `about.type === "asked"`; not in `grants`, so the page must read Health too |
| "What the Lead May Decide" goes to the team section | partial | Opens a dialog |


### From inventory/setup.md

##### 4. SetupReading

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

##### 5. SetupReady and SetupReadyLight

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

##### 6. SetupCard and the fact popovers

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



## Addendum from the orchestrator (binding)

`e2e/motion.spec.ts` (package 14, on disk) opens the scene `MotionHealth` and presses "Add the Check": the scene must exist under exactly that name and behave as the canvas artboard does. Read that spec and `factory/reports/14-motion-tokens.md`.
- The browser tests of package 24 (`e2e/factory-sections.spec.ts`; read it and `factory/reports/24-factory-frame.md`) need the scenes `Factory`, `FactoryBoard`, `FactoryFull` and `FactoryLimitsNarrow` under exactly those names.
- Entries of the waiting line (`usage.queue[]`, type `WaitingStart`) now carry a typed `state`: `"held"` (default), `"looking"`, `"unmeasured"` (end of `factory/reports/04-limits-engine.md`). Set it on every sample entry that shows one of those cases; pages no longer read the sentence to tell them apart.
- From package 39 (build, on disk; `factory/reports/39-build.md`): scenes that show the title bar's Build sign fill `useBuildMarks` after the project opens, with today's date and the exact values that report lists (read `e2e/buildControl.spec.ts`).
- Before you write, list `factory/reports/` and read `factory/build-log.md`: every line that names your package or a file of yours is yours to do, and every report's "For package NN" with your number.
- From package 25 (Health, on disk; `factory/reports/25-health.md` and `e2e/factory-health.spec.ts`): its six scenes with the exact sample data that report lists; `FactoryOpen` and `MotionHealth` open the row `edge`, `CommitHealth` the row `ignore`, inside the scene's `open` function; the sample's `applyHealth` handles the `ignore` fix and its Undo (if `applyHealth` is in package 15's `sample/client.ts`, write the exact change under "For package 15").
- From package 27 (limits, on disk; `factory/reports/27-limits.md` and `e2e/factory-limits.spec.ts`): scenes `FactoryLimits`, `FactoryLimitsLight`, `FactoryLimitsNarrow`, `FactoryLimitsEdit`, `FactoryFull`; the sample data carries the new agent fields (`agents_cpu`, `agents_memory_gb` as the bindings name them) and `state` on waiting starts.
- From package 28 (team and access, on disk; `factory/reports/28-team-access.md` and `e2e/factory-team.spec.ts`): scenes `FactoryTeam`, `FactoryTeamEdit`, `FactoryAccess` (yours) with what that report lists; the sample team has a Committer (exactly one). `manage/manage.test.tsx` finds Builder and Tester by position: if that file is not yours, write the exact change under "For package 29".
- From package 33 (the plan before the start, on disk; `factory/reports/33-setup-plan.md` and `e2e/factory-setup-plan.spec.ts`): the six `Setup…` scenes its browser tests name, with the canvas's card titles, in your `sample/scenes/setupPage.ts`; the sample really carries out each correction on the plan and its Undo (including Do First and its Undo).
- From package 32 (setup page, on disk; `factory/reports/32-setup-page.md` and `e2e/factory-setup.spec.ts`): the twelve scenes that report lists, beside package 33's six, all in your `sample/scenes/setupPage.ts`. The sample also carries out the plan's `first` edit and, once package 06 has reported it, the one-step `order` edit (see "For package 33" in report 06).
- The person's order of 23 Dec (existing factories migrate): a scene `FactoryUpgraded`, a factory as the previous version left it, opened now; what it must hold will be under "For package 43" in `reports/46-migration.md` (if that report is not there yet when you work, build the scene from `pkg-46-migration.md` items 2, 3, 5 and 11 and say so).
- The plan's `order` edit also carries `toTeam` (Undo of Leave It Alone in one step): the sample carries out `order` with `undoFirst` and with `toTeam` exactly as "For package 33" in `factory/reports/06-setup-review.md` describes.
- From package 26 (Health rules, on disk; `factory/reports/26-health-rules.md` and `e2e/factory-rules.spec.ts`): its eight scenes with the data and the stores to set that the report lists. In `MotionHealthAsk` the message needs a queued delivery, then an answer and the proposal, or "Lead is reading it" never shows.
- From package 04 / 27: the sample's cleanup preview and receipt carry "Saved uncommitted files" under Left Alone and the offer of old saved files (`old_saved_bytes`), so the Clean Up… dialog's new checkbox can be shown (see the section "Addition: saved uncommitted files" at the end of report 04 and the end of report 27).
