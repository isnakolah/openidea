# Package 28: team-access

Show who works on what model and what the Lead may decide on one page with one Edit button, add what the Committer keeps to, and list the access that is open now first.

Repository: the repository (branch `dogfood`, the working tree as it is). The whole plan: `factory/PLAN.md` (you do not need it to start). Everything below is all you need.

## Your files

Existing files you own:
- `src/features/factory/manage/Delegation.tsx`
- `src/features/factory/manage/team.ts`
- `src/features/factory/manage/EditDialog.tsx`

New files:
- `src/features/factory/manage/TeamPage.tsx`
- `src/features/factory/manage/TeamPage.module.css`
- `src/features/factory/manage/TeamPage.test.tsx`
- `src/features/factory/manage/CommitRules.tsx`
- `src/features/factory/manage/AccessPage.tsx`
- `src/features/factory/manage/AccessPage.test.tsx`
- `e2e/factory-team.spec.ts`

Nobody else writes in these.

## Not yours, and limits

- `EditDialog.tsx` stays for setup and Settings (32 uses it).
- A model or an effort the menus do not know (`xhigh`, another provider) is shown and kept.

## What it must look like and do

Pictures (under `scratch/shots2/`; look at every one before you write):
- **FactoryTeam**: `all/all-FactoryTeam.png` · `wide/FactoryTeam-1100.png` · `wide/FactoryTeam-900.png`
- **FactoryTeamEdit**: `all/all-FactoryTeamEdit.png` · `wide/FactoryTeamEdit-1100.png` · `wide/FactoryTeamEdit-900.png`
- **FactoryAccess**: `all/all-FactoryAccess.png` · `wide/FactoryAccess-1100.png` · `wide/FactoryAccess-900.png`
- **CommitTeam**: `commit/CommitTeam.png` · `commit/CommitTeam-1100.png` · `commit/CommitTeam-900.png`
- **CommitRules**: `commit/CommitRules.png` · `commit/CommitRules-1100.png` · `commit/CommitRules-900.png`

Canvas sources (under `scratch/wb2/`; exact words, sizes, colours, behaviour):
- src/factory.mjs (search `team`, `access`)
- src/commit.mjs (the rules part)
- logic/factory.js:53-75, 121-175
- logic/commit.js:207-221
- `src/css.mjs`: colours and breakpoints; `boards-*.mjs`: the state each board starts in

## Checklist

- [ ] Table Role, At once, Model, Effort, If it is not available, Works on; Lead, Builder, Committer, Tester, Reviewer, …; "Every hand-over" for the Committer, else the task's name; Lead, Committer and Reviewer have a fixed count (a team with more Reviewers keeps its number and can change it).
- [ ] "What the Committer keeps to" under the table: Never goes in (`.openidea/**, .env*, …` mono, "and any secret"), Larger than (500 KB, 1, 5, 20 MB, "is left out too"), Commits (One concern each "a test goes with the code it tests" / One per hand-over "everything a hand-over changed"), Message (Like the history / Conventional Commits / Subject and reason, with an example), Last line (Nothing "no names of agents" / Signed-off-by "with your name from Git" / Co-authored-by "names the agent that wrote it"), The factory's own files (Kept out of the history / In the history with each version). Label column 90 px.
- [ ] "The Lead decides alone", "Comes to you", goal, May change, Protected, Review date ("then nothing new starts until you renew it"), by request, always ask, where finished work goes, who may add tasks and specialists, "Passing its checks is not permission to merge." Nothing of today's page is lost.
- [ ] Edit: values become menus and fields in place, Save and Cancel on top (⌘↵, Esc). Save sends only what changed, in the order team, delegation, limits; when one is refused, what was saved is said and the fields stay open with the reason. "Saved. Work that runs finishes on the model it started with." + Undo.
- [ ] Never-patterns: comma or line separated, each checked (no absolute path, no `..`), a wrong one named.
- [ ] "What it decided lately" with Undo, then "Undone". Link Access Given.
- [ ] Access page: "1 active now, on top of what each role always has"; Task (at least 64 px), What, Given, Used for, state; active first; "14:18, until this run ends", "13:05 to 13:40"; Revoke → "Taken back. The Tester is told." + Undo (`giveBackAccess`); permissions of rules as rows "All", "now, until you revoke it", "From Health, for Builders" (Revoke removes the rule).
- [ ] `team.ts`: roles with the Committer; `registerTeam()`, `registerAccess()` in `TeamPage.tsx` / `AccessPage.tsx`; `Delegation.tsx` keeps what setup and Settings import.

### Motion

- [ ] Fields appear in place, nothing moves. A revoked row travels to its new place (`card` kind row, 280).
- [ ] Reduced motion: nothing moves, at most an 80 ms fade. Typing, dragging, scrolling and resizing animate nothing. First render: nothing. Focus and clicks never wait.

## Tests you write

- [ ] `TeamPage.test.tsx`: edit, partly refused save, undo, unknown model kept, patterns.
- [ ] `AccessPage.test.tsx`: order, revoke, undo, a rule's permission.
- [ ] `e2e/factory-team.spec.ts`: scenes `FactoryTeam`, `FactoryTeamEdit`, `FactoryAccess`, `CommitTeam`, `CommitRules`; 900 px: head "Effort" not cut.

Vitest beside the code (style of the neighbouring `*.test.tsx`). Playwright: open `/?factory=<Scene>`, wait for `html[data-factory-scene=open]`, collect page errors as `e2e/factory-changes.spec.ts` does. Scenes have the names of the artboards; 42 and 43 write them (run scenes: 37). Never weaken an expectation just because it is in the way: change it only when the behaviour changed on purpose, and say so.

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

### C1. The role Committer
```ts
// Role gains: "committer"
```
- `Role::Committer` is added after `Builder` in the enum. JSON name `"committer"`. Shown name "Committer" (zh "提交员"), short code `C`, icon `role-committer`.
- It has one place, never more. Defaults for a new team and for an old team that has none: count 1, provider `claude`, model `claude-sonnet-5-6`, effort `high`, fallback `["claude-haiku-5-5"]`, when "Every hand-over", responsibility "Sorts what a hand-over changed, leaves out what the task did not need, and writes the commits.", no tools.
- It never holds a task, has no session of its own and no worktree. It is a check at the hand-over, inside the Builder's own tool call.
- Every exhaustive `match` on `Role` needs an arm (rule: it edits nothing, sees what a Reviewer sees, can not be messaged as a holder; `@Committer` goes to the Lead). Sites: `policy.rs:391` (01) · `usage.rs:161` (04) · `health.rs:304` (03) · `engine/talk.rs:263, 696` (02) · `engine/team.rs` ROLES, `engine/work.rs:1481, 1491` (11) · `H/craft.rs:26, 124`, `H/permit.rs:398, 731`, `H/prompts.rs:25` (05) · `H/runner.rs:2510` role_id (08). TypeScript `Record<Role, …>`: `board/BrowserView.tsx:43` (40) · `task/ActivityBox.tsx:44` (23) · `task/standing.ts:27` (19) · `setup/Review.tsx:14` (32) · `sample/people.ts:10`, RoleFace (15) · `place/Conversation.tsx:39` (31) · `manage/healthWords.ts:186` (25) · `manage/team.ts:5, 15` (28).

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

### C18. Sections of the Factory view (24)
```ts
// src/features/factory/manage/state.ts
export const SECTIONS = ["health", "limits", "team", "access", "edits", "versions", "skills", "sources"] as const;
export type SectionId = (typeof SECTIONS)[number];
/** Any older name: "usage" → "limits", "retro" → "health" (part "retro"), unknown → "health". */
export function sectionOf(data: unknown): SectionId;
export type SectionPart = "days" | "retro" | "suggestions" | "edit" | "workspace" | null;
export function openSection(section: SectionId, part?: SectionPart, of?: string | number | null): Promise<void>;   // opens Work › Factory there
export const useSection: UseBoundStore<StoreApi<{ section: SectionId; part: SectionPart; of: string | number | null; editing: "limits" | "team" | null }>>;
export function editNow(what: "limits" | "team"): void;      // opens the section with its fields open; before a start it opens the old dialog
export function leaveEdit(): void;
// src/features/factory/manage/FactoryView.tsx: registerSection
export function registerSection(id: SectionId, view: { render: () => ReactNode; count?: (f: FactorySnapshot) => { n: number; tone: "info" | "warning" } | null; tip?: (f: FactorySnapshot) => string }): void;
// src/features/factory/manage/parts.tsx
export function PageHead(p: { title: string; fact?: ReactNode; children?: ReactNode }): JSX.Element;   // h1 13/600, fact, actions at the right, min-height 28
export function GridTable(p: { label: string; columns: string; head: ReactNode[]; children: ReactNode; className?: string }): JSX.Element;
```
- Each section package registers its section in its own module's `register…()` function, which 24's `manage/activate.ts` imports by these names: `registerHealth` from `./Health` (25), `registerLimits` from `./Usage` (27), `registerTeam` and `registerAccess` from `./TeamPage` and `./AccessPage` (28), `registerEdits`, `registerVersions`, `registerSkills`, `registerSources` from `./Edits`, `./Versions`, `./Skills`, `./Sources` (29).
- The view id stays `"health"` in stored state and in `openWorkView("health")`; only its title is "Factory". An editor tab of the old kind `factory.manage` restores and then forwards itself.
- Widths (container of the view): 700 or less → the section list is a 44 px rail with icons, tooltips and a 6 px dot instead of a count.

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

### C14. Motion (frontend)
```ts
// src/ui/motion/index.ts (14)
export type MotionKind = "row" | "say" | "fold" | "pop" | "dialog" | "panel" | "page" | "fade" | "card";
/** Attributes that name a thing: <li {...mo("card:52", "card", { trace: true })}>. The name stays with the thing. */
export function mo(name: string, kind?: MotionKind, o?: { out?: MotionKind | "none"; from?: string; to?: string; trace?: boolean; list?: string; size?: boolean; value?: string | number }): Record<string, string>;
/** Watches its named descendants. When `when` changes, what moved moves, what came arrives, what went leaves. */
export function MotionGroup(p: { when: unknown; page?: string; off?: boolean; className?: string; as?: "div" | "section" | "ul"; children: ReactNode }): JSX.Element;
export function Fold(p: { open: boolean; children: ReactNode; className?: string; id?: string }): JSX.Element;  // height, 220 ms; content unmounted when closed
export function CountText(p: { value: string | number; className?: string }): JSX.Element;                        // old value leaves, new one comes, 8 px, 140 ms
export function Dots(): JSX.Element;                                                                              // somebody writes; still under reduced motion
export function useLeave(open: boolean, ms?: number): { shown: boolean; leaving: boolean };                      // keeps a thing mounted while it leaves
export function trace(el: HTMLElement | null): void;                                                             // the 600 ms tint
export function calm(): boolean;                                                                                  // reduced motion, or no Web Animations
```
- Kinds: `row` opens its height and fades in 220 (leaves 140) · `say` is read in, at most 440 · `fold` 220 · `pop`, `dialog` 140 · `panel` 220 (leaves 140) · `page`, `fade` 140 (leaves 80) · `card` travels to where it is now, 280.
- A thing with the same name in another `list` travels there. Over 700 px, or out of sight, it drifts 48 px and fades instead.
- Nothing moves on the first render, while the person types, drags, scrolls or resizes, or when `off`.
- Reduced motion (the IDE's setting or the system's): nothing moves, fades take at most 80 ms.
- Focus, clicks and screen readers get the real element at once; only its picture is late. Never wait for an animation in code, and never make a test wait for one.
- Do not write `@keyframes` or `transition` over 80 ms in your own CSS when a part above does it. Only transforms, opacity, `clip-path: inset()` and height through these parts. No View Transitions API (WebKit floor is Safari 15.4).

### C17. Notices (16)
```ts
notify({ level: "info" | "warning" | "error", title, body?, actions?: [{ label, run, undo?: boolean }], key?, tone?: "ok", sticky? })
```
- Tone: `ok` when `tone: "ok"` or an action has `undo: true`; else from the level. Info leaves after 8 s, with Undo after 12 s. A warning or an error stays until handled.
- One short sentence with a full stop as `title`: "CRT-733 is set aside." No body for a plain result. One action besides Undo at most: it is shown as text in the notice.
- So: use `warning` only for what the person has to act on. A mere hint is `info`.
- Only send Undo when it really puts everything back.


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
- `scratch/impl3/text/28.en.json` and `28.zh.json`: every NEW key, in both (for a plain English key the en value is the same text; Chinese in the words `zh.json` already uses: look them up).
- `scratch/impl3/text/28.rename.json`: `{ "old key": "new key" }` for keys that only change a placeholder or a full stop; it is applied in all languages.
- `scratch/impl3/text/28.remove.json`: `["key", …]` that nobody uses any more. Search the whole of `src/` first; if another package may still use it, say so in the report instead.
A stale or missing key fails `textCatalog.test.ts`.

**The factory feature** is a layer over the IDE: in a project without a factory nothing of what you build may be visible or cost anything, unless the brief says so.

## When you are done

Go through the checklist once more with the pictures open and tick each line honestly. Then write `factory/reports/28-team-access.md`: files changed and new · checklist lines not done, and why · what the integrator must know (order, expected test changes, requests to other packages with file and exact change) · new host sentences · what could not be checked because nothing was run. Short.

## Extract: what the app has today, and the exact difference

Read in the code before the round. `F/` = `src/features/factory/`, `H/` or `host/` = `crates/ide-host/src/factory/`, `E/` or `fac/` = `crates/ide-factory/src/`; `M/`, `B/`, `P/` = `F/manage/`, `F/board/`, `F/place/`. "Decisions" or "open questions" in it are settled by the brief above.

### From inventory/factory.md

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


#### 6. Cannot be built as designed, and decisions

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

#### 7. Traps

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



## Addendum from the orchestrator (binding): from package 11 (on disk)

Read `factory/reports/11-commit-engine.md`. The Committer is a member of every team (exactly one; it cannot be removed or doubled: show it as the picture does, with no remove control). When the setting "keep the factory's own files in the history" changes, the host must call `landing::keep_own_files`: if the command your page calls does not already do that, write the exact host change in your report under "For the integrator".

## Addendum from the orchestrator (binding): the frame (package 24) is written

Read `factory/reports/24-factory-frame.md` first: "For packages 25 to 29" and the exact lines it asks of your package. Export your `register…()` function under the exact name `src/features/factory/manage/activate.ts` already calls (read that file; do not edit it); it calls `registerSection(id, { render, count?, tip? })` from `./FactoryView`. `render` gets no props; the frame supplies scrolling, padding, width and gap, so add none of your own; after handling `part`, set it back to null. Use `PageHead`, `GridTable` from `./parts`, `SectionFoot` from `./FactoryView`, and `useSection`, `openSection`, `showSection`, `editNow`, `leaveEdit`, `change` from `./state`.
- [ ] Replace `showPopup("access")` and `showPopup("delegation")` with `openSection("access")` and `openSection("team")`.
