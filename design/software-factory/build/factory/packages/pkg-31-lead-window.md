# Package 31: lead-window

Keep the Lead window the one conversation about everything: names by key, one line that leads to Health, what was asked from Health with the way back, and tell the rest of the IDE in which folder the open tab works.

Repository: the repository (branch `dogfood`, the working tree as it is). The whole plan: `factory/PLAN.md` (you do not need it to start). Everything below is all you need.

## Your files

Existing files you own:
- `src/features/factory/board/Lead.tsx`
- `src/features/factory/board/lead.module.css`
- `src/features/factory/board/Lead.test.tsx`
- `src/features/factory/board/Dock.tsx`
- `src/features/factory/board/dock.module.css`
- `src/features/factory/board/Dock.test.tsx`
- `src/features/factory/board/HealthLine.tsx`
- `src/features/factory/board/leadAsk.ts`
- `src/features/factory/board/Status.tsx`
- `src/features/factory/board/status.module.css`
- `src/features/factory/board/Status.test.tsx`
- `src/features/factory/board/sessions.ts`
- `src/features/factory/board/sessions.test.ts`
- `src/features/factory/place/About.tsx`
- `src/features/factory/place/AllLive.tsx`
- `src/features/factory/place/Compose.tsx`
- `src/features/factory/place/Conversation.tsx`
- `src/features/factory/place/TaskTools.tsx`
- `src/features/factory/place/WorktreeBar.test.tsx`
- `src/features/factory/place/WorktreeBar.tsx`
- `src/features/factory/place/about.module.css`
- `src/features/factory/place/context.test.ts`
- `src/features/factory/place/context.ts`
- `src/features/factory/place/held.test.ts`
- `src/features/factory/place/held.ts`
- `src/features/factory/place/place.module.css`
- `src/features/factory/place/place.test.ts`
- `src/features/factory/place/rows.ts`
- `src/features/factory/place/seen.ts`
- `src/features/factory/place/source.tsx`
- `src/features/factory/place/talk.ts`
- `src/features/factory/place/views.ts`
- `src/features/factory/place/worktreeBar.module.css`
- `e2e/factory-lead.spec.ts`
- `src/features/factory/shared/reveal.ts`

New files:
- `src/features/factory/place/workPlaces.ts`
- `src/features/factory/place/workPlaces.test.ts`

Nobody else writes in these.

## Not yours, and limits

- `context.ts` keeps its exports; `held.ts` is about read-only folders and stays.

## What it must look like and do

Pictures (under `scratch/shots2/`; look at every one before you write):
- **MotionAsk**: `motion/page-ask-1.png` · `motion/page-ask-2.png` · `all/all-MotionAsk.png`
- **MotionLead**: `motion/page-lead-1.png` · `motion/page-lead-2.png` · `all/all-MotionLead.png`
- **FactoryAsk**: `all/all-FactoryAsk.png` · `wide/FactoryAsk-1100.png` · `wide/FactoryAsk-900.png`
- **CommitAsk**: `commit/CommitAsk.png` · `commit/CommitAsk-1100.png` · `commit/CommitAsk-900.png`
- **RunBoard**: `all/all-RunBoard.png` · `wide/RunBoard-1100.png` · `wide/RunBoard-900.png`
- **RunPlaces**: `all/all-RunPlaces.png` · `wide/RunPlaces-1100.png` · `wide/RunPlaces-900.png`

Canvas sources (under `scratch/wb2/`; exact words, sizes, colours, behaviour):
- src/shell.mjs (search `side`)
- logic/talk.js:107-140, 212-269
- logic/health.js:179-192
- logic/run.js:31-52
- `src/css.mjs`: colours and breakpoints; `boards-*.mjs`: the state each board starts in

## Checklist

- [ ] Names in rows, context line, conversation, all live, worktree bar through `nameOf`/`taskName`; the check for a double reference still runs on the raw text (`#52`).
- [ ] Health line: one button, icon `idea`, "3 suggestions wait in Health", no full stop, tooltip "Open Health", only once in the window.
- [ ] A message from Health: "You 15:12, from Health", "About “…”: …"; under the answer "Show in Health" while the proposal or suggestion still waits.
- [ ] On the Factory view the context line says the section ("Health", "Limits and use"): what is asked goes with `about.place` when it is Health.
- [ ] "Waits for you": blocking and not blocking as today; a question of the Committer about an either-way file is not blocking.
- [ ] Without a factory `<PlanLead />` of 33 stands in the window while setup is open; the pause button there stops reading, or says "Nobody works yet, so there is nothing to pause."
- [ ] The Agents button of the tool stripe is lit only while the Lead window is shown.
- [ ] `place/workPlaces.ts`: publishes `{ factory, tab, places }` whenever tabs, cards, members or details change: `project`, one place per task with a worktree (also in Review with nobody on it: worktree from `members`, `details`, or the folder's name from the ticket key as the host makes it, checked against the project's worktree list), the pull request under review last; order by stage, then number, both descending. `tab`: a task tab with a worktree → that task; a file or console in a worktree → its task; a review → its pull request; else `project`.
- [ ] Hide and Agents buttons, resizing, own window: as today.

### Motion

- [ ] Your words go from the box into the conversation (`from: "lead-box"`), `Dots` while it writes, the answer is read in; questions answered leave as `row`. The window comes 220 and leaves 140 (`panel`); the board does not move with it.
- [ ] Reduced motion: nothing moves, at most an 80 ms fade. Typing, dragging, scrolling and resizing animate nothing. First render: nothing. Focus and clicks never wait.

## Tests you write

- [ ] `Lead.test.tsx` 63-77, 162-189; `context.test.ts` 66, 91, 97; `place.test.ts`; `WorktreeBar.test.tsx`; `sessions.test.ts`: adapted.
- [ ] `workPlaces.test.ts`: every kind of tab, a task without a worktree, a kept place, 30 tasks published once per change.
- [ ] `e2e/factory-lead.spec.ts`: scenes `MotionLead`, `MotionAsk`, `FactoryAsk`, `CommitAsk` and the older ones.

Vitest beside the code (style of the neighbouring `*.test.tsx`). Playwright: open `/?factory=<Scene>`, wait for `html[data-factory-scene=open]`, collect page errors as `e2e/factory-changes.spec.ts` does. Scenes have the names of the artboards; 42 and 43 write them (run scenes: 37). Never weaken an expectation just because it is in the way: change it only when the behaviour changed on purpose, and say so.

## Contracts

The types come from `src/bindings.ts` once the integrator has generated it (import them from `@/platform/ipc` as the code around does). Command results go through `call` as usual; factory commands through `factoryClient()` (15). Fields that are *gained* are optional: read them with a default.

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

### C4. Asking inside a task, and where a question comes from
```ts
export type TalkPlace = "health" | "overview" | "comment" | "history";
// TalkAbout gains (optional, absent from an older host): place?: TalkPlace | null; of?: string | null
act({ type: "askInTask", task: number, text: string, about: TalkAbout | null, proof: Proof[] })   // Option fields may be null
```
- `AskInTask` puts the person's message into the task's own talk, addressed to the Lead unless the text names a member. The receipt's `message` is its id. `about` says what it is about: `of` is the id of the comment, message or history row; `quote` holds its words.
- The answer is found as today: `message.deliveries[].answer` is the id of the answering message; `queued` or `pickedUp` = being read.
- For a card that is only yours in Jira (`mirror`), the Lead answers and changes nothing: the action is allowed there.
- A message from Health is `askLead` with `about: { place: "health", of: <suggestion, rule or proposal id> | null, … }`. Text with `place: health` never goes through `orders::carry_out` ("Those are done" under Health closes nothing).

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

### C21. Seams of setup (32, 33)
```ts
// 32 setup/store.ts (kept: loadSetup, startSetup, editSetup, cancelReading, acceptSetup; new:)
export function lookAtProject(): Promise<SetupLook | null>;
export function undoStart(): Promise<boolean>;
export const useSetup: … & { look: SetupLook | null; open: { fact: FactId } | { card: string } | null; foundShown: boolean };
export type FactId = "build" | "tests" | "run" | "finish" | "only" | "limits" | "follow" | "tickets" | "left";
export function setupPhase(s: { setup: Setup | null | undefined }): "start" | "reading" | "stopped" | "question" | "ready" | "started";
// 32 setup/page/SetupPage.tsx
export function SetupPage(): JSX.Element;              // 30 renders it in the board's place while there is no factory (Board.tsx, null branch)
export function StartedStrip(): JSX.Element | null;    // 30 renders it above the lanes
// 33 setup/plan/*
export function PlanBoard(p: { setup: Setup }): JSX.Element;
export function CardPopover(p: { setup: Setup; card: string; anchor: HTMLElement; onClose(): void }): JSX.Element;
export function FactPopover(p: { setup: Setup; fact: FactId; anchor: HTMLElement; onClose(): void }): JSX.Element;
export function PlanLead(p: { setup: Setup }): JSX.Element;   // 31 renders it in the Agents window while there is no factory
```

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
- `scratch/impl3/text/31.en.json` and `31.zh.json`: every NEW key, in both (for a plain English key the en value is the same text; Chinese in the words `zh.json` already uses: look them up).
- `scratch/impl3/text/31.rename.json`: `{ "old key": "new key" }` for keys that only change a placeholder or a full stop; it is applied in all languages.
- `scratch/impl3/text/31.remove.json`: `["key", …]` that nobody uses any more. Search the whole of `src/` first; if another package may still use it, say so in the report instead.
A stale or missing key fails `textCatalog.test.ts`.

**The factory feature** is a layer over the IDE: in a project without a factory nothing of what you build may be visible or cost anything, unless the brief says so.

## When you are done

Go through the checklist once more with the pictures open and tick each line honestly. Then write `factory/reports/31-lead-window.md`: files changed and new · checklist lines not done, and why · what the integrator must know (order, expected test changes, requests to other packages with file and exact change) · new host sentences · what could not be checked because nothing was run. Short.

## Extract: what the app has today, and the exact difference

Read in the code before the round. `F/` = `src/features/factory/`, `H/` or `host/` = `crates/ide-host/src/factory/`, `E/` or `fac/` = `crates/ide-factory/src/`; `M/`, `B/`, `P/` = `F/manage/`, `F/board/`, `F/place/`. "Decisions" or "open questions" in it are settled by the brief above.

### From inventory/shared.md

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


##### D7. Lead window

| Canvas (`side`, `src/shell.mjs`) | App | State |
|---|---|---|
| w380, header 40: dot, "Lead", "the whole board" + tooltip, pause, hide | `board/Lead.tsx:21-53` | done |
| Plan row 30px | `:58-88` | done |
| Context line: eye 12 + 11px muted | `place/About.tsx:15` | done; name via `context.ts:64` |
| `isGo`: one link, bulb 14, text "3 suggestions wait in Health", tooltip "Open Health", padding-left 24, min-height 20 | `board/HealthLine.tsx`: `code-link` icon, "{count} suggestions wait in Health." and a second button "Open Health" | partial: one `<button>`, no full stop, no second button. Keys "One suggestion waits in Health." and "{count} suggestions wait in Health." lose the stop. Used at `place/Conversation.tsx:156, 236` |
| "Waits for you": "3 blocking" amber, "1 not blocking" link colour, open row tinted, shut rows 28px | `board/Dock.tsx:56-107` | done |
| Soft (ghost) answers | "Later", "Other…", "{n} put off" are there; how a soft option looks is the option's own | partial, look at it |
| "Message the Lead" / "Ask the Lead about {ref}, or any task" | `place/Conversation.tsx:194` | done but for the name |


### From inventory/run.md

#### 0. Facts that decide the shape of the work

| # | Fact | Where |
|---|---|---|
| F1 | A task's worktree is **not** an opened project. It is a folder at `<project>.worktrees/<name>`. Only Edit There opens it as a checkout, in its own window of the frame. | `crates/ide-host/src/project.rs:3840` `agent_worktrees_dir`; `src/features/factory/task/open.ts`; `src/workbench/switchCheckout.ts` |
| F2 | Run configurations are resolved from the **window's** project and rewritten by text: paths of the root become paths of the worktree. Nothing detects configurations inside a worktree. | TS `browserModel.ts:187 inWorktree` (cwd, args, env, params; **not** `command`); Rust `mcp/run/exec.rs:134 into_worktree` (cwd, command, args; **not** env, params) |
| F3 | A run is owned by the window's root. `RunInfo` has no root, folder, port, start time or owner. | `crates/ide-run/src/lib.rs:286`; `process.rs:162 project_root` |
| F4 | A person's run in a worktree gets id `factory:<task>:<configId>`; an agent's run in a worktree **keeps the plain config id**. | `browserModel.ts:195`; `exec.rs:224 start_config`, `configs.rs` (id never changed) |
| F5 | "Same instance" is only `a.id === b.id` (plus the Flutter device). So one configuration cannot run in two places when an agent started it: `startRunIn` finds the other one in `others`, asks (`confirmRerun`) and **stops it**. RunOpen shows exactly that case (the API in CRT-733, #43 and `main`). | `src/workbench/flutterDevices.ts:124`; `store.ts:1389-1402`; `run.mcpStart` passes `prepared: true`, which skips before-launch tasks but not this check |
| F6 | The port slot comes from the window's root, not from the run's folder: a run started here for a worktree gets slot 0, the same ports as the project. | `ops/run.rs:559-560`; `checkout_ports.rs:26` |
| F7 | No port rule exists for .NET (`ASPNETCORE_URLS`) or Vite (`--port`; Vite ignores `PORT`). The design's 5000+n / 5173+n are both of these. A taken port is replaced by a random free one, so "plus that number" is never certain. | `checkout_ports.rs:62-105`, `:109 port` |
| F8 | One build at a time per window, for the window's project only. State is lost on project change; no end time, place or owner. | `src/features/build/store.ts` `useBuildRun`; `ops/build.rs:2152` |
| F9 | `build_project` (the agents' MCP tool) builds `call.window()`'s project, **not** the caller's worktree. A member's own build is a shell command. | `mcp/run/build.rs:59` |
| F10 | The branch is **already** in the title bar (`vcs.branch`). The status bar one is `defaultVisible: false`. The designer's question 5 is mostly moot. | `src/features/vcs/index.ts:162`; `branchesPopupState.ts:12` |
| F11 | `held.ts` is about read-only folders, not Take Over / Hand Back. A take-over exists for the **product** only (`holdMember` pauses the whole member). | `place/held.ts`; `board/browserRun.ts hold`; `engine/team.rs:534` |

How an agent starts a run today:

1. MCP `execute_run_configuration` → `configs.rs` → `McpUiRequest::RunConfiguration{config, agent}` → `src/features/mcp/requests.ts:227` → action `run.mcpStart` → `startRun`. Compound is refused.
2. MCP `run_command` → `run.agentStart` (agent tab).
3. A shell command (`npm run dev`, `dotnet run`, `cargo test`, …) → PATH shims (`agents.routeCommands`, default on, Unix only) → `agent_exec`: the matching configuration (path 1), else an agent tab named after the command.
4. Not routed (setting off, Windows, Workbench tool profile, unknown program such as `python app.py`): a plain child process. **No run record; the UI does not see it.** Only `serving.rs` finds its port and `resources.rs` its memory.

With a ready window, 1–3 become sessions of that window's run store, so the UI sees them. Without a window, `run_start` runs in the host and no window is told (there is no RunStarted event). Whether the factory's sandbox (`confine.rs`) lets a member's shim reach the app is **unverified**.


##### RunBoard (1), RunTask, RunTaskLight (2, 3)

| Element | State | Delta |
|---|---|---|
| `+3` with a 6px dot, 12px, `--fg-secondary`, padding `0 8px` | partial | `RunningItem.tsx`. Dot is always green in the design, today the newest process's colour. Tooltip today "Also running: a, b"; design adds the place: "Also running: Orders API in CRT-733, …". Design leaves out waiting ones. Click today opens the chooser with the search focused; design focuses the first row |
| Place button: folder 14 + `CRT-733` mono 12 + chevron 12; for the project itself only icon + chevron | missing | New title item. Icons `folder`, `pin` exist |
| Tooltips "Build and run in orders itself, on main, as the tab" / "Build and run in CRT-733 Refuse orders after closing, as the tab" / "…, kept" | missing | New texts |
| Follow rule: review tab → PR, task tab with a worktree → task, file or console in a worktree → that task, else the project | partial | `place/context.ts:71 pageOf` returns `{task, file}` for board, task, ticket and file tabs; `worktreeOf` finds the tree. Missing: PR → review worktree, terminal/console tabs, tasks without a worktree → project, and a way for `run`/`build`/`vcs` to read it (features may not import each other) |
| Kept place, falling back to following when its worktree is gone | missing | New per-project state (localStorage beside `openidea.run.selected:<root>`) |
| Hammer in **its own group** with a 16px arrow | partial | `BuildTitleItem.tsx` sits in the Run group (`group: "run"`, `build/index.ts`), has no arrow, and gives its room to the slot |
| 10px mark at right 1 / bottom 2: green tick, red cross, nothing | missing | See F8 and "Up to date" below |
| Hammer tooltip "Build in CRT-733  ⌘F9" | partial | Today "Build Project" or "Build '<module>'" (`BuildTitleItem.tsx:29`) |
| Hammer shown always | partial | Today hidden unless CMake, a build target, or Maven/Gradle with a compiled kind (`BuildTitleItem.tsx:10,20`): npm, Python, plain .NET show none. Keep a rule: nothing to build → no group |
| Arrow tooltip = state sentence | missing | "Up to date, built at 14:49 by the Builder", "2 errors, built at 15:04 by the Builder", "Being built by the Builder, 57%", "Not built. Shop.cs changed after the last build", "Not built. Nobody has built it here yet", "Not built. The last build was stopped", "… just now by you" |
| Run group keeps one width; name max 240, 40px gap when there is no slot | partial | `--run-control-width: 300px` **includes** Build. Taking Build out frees 28px; the slot stops taking Build's place |
| Mark 16px: agent's role face, green 7px dot with 3px ring (you), hourglass (waits), 8px ring (idle) | partial | `RunMark.tsx`: ring, spinner, dot (pulsing in the agent's colour). `RoleFace` lives in `factory/shared/RoleFace.tsx` (not importable from `run`); a member is not known to a run; no hourglass icon exists (`clock` does) |
| Slot `:5002`, 46px, mono 12, `--link` | done | `RunWidget.tsx:180-192`; tooltip today "Open localhost:3001 in a new tab", design "Open localhost:5002 in the Browser" |
| Run / Rerun, Debug (pressed), Stop, 28px each | done | `RunWidget.tsx:236-318`. Titles today "Run 'name'", design "Run Orders API in CRT-733  ⌃R" |
| Stop tooltip "Stop Orders API in CRT-733, the Tester is told  ⌘F2" | partial | Today "Stop 'name'", shortcut shown only with ≤1 process |
| Config tooltip "Orders API in CRT-733, started by the Tester 12 min ago  ⌃⌥R" | partial | Today "<name> server, running in <checkout> on <host>. Click to switch run configuration · Started by Claude Code · <title>" |
| Never jumps to what an agent starts | partial | Today it does: `top.ts followRuns`, `putOnTop`, `topTurn` flash; registered at `run/index.ts:784`. **Owner decision Q1** |
| Click opens the Browser view for CRT-733 | partial | Today always `browser.openUrl` in a new tab; the factory's Work › Browser view is `factory.browser.open` |

##### RunPlaces (4)

| Element | State | Delta |
|---|---|---|
| Menu 372px, rows 26, radius 10 | missing | Use `Menu`/`Popup` from `src/ui`; `MenuItem` has `checked`, no right-hand coloured state and no second (mono) column |
| "Follow the Tab" ✓ … "now CRT-733"; rule; "Keep one place"; `orders`; tasks with a worktree; the PR under review last | missing | Sort: stage descending, then number descending. Data: `factory.cards`, `details[].workspace`, `members[].worktree` through `worktreesOf` |
| Right side: "2 errors" red / "building" / "1 running" / nothing | missing | Runs per place: derivable once F4 is fixed; build per place: no data |
| Row tooltip "orders.worktrees/CRT-733, on fix/CRT-733-…" | missing | `TaskWorkspace.path/branch` have it |
| `details` holds only tasks that were opened | trap | `useFactory.details` is filled by `loadTask`; `TaskCard` has no worktree path. `members[]` covers only tasks someone is on. A task in Review with nobody on it is missing from the list until loaded |
| Focus on the checked row; arrows; Esc returns to the button | — | `Menu` does this already |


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


### From inventory/factory.md

##### 1.5 FactoryAsk, FactoryProposal, FactoryProposalLight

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



## Addendum from the orchestrator (binding): how `place/workPlaces.ts` starts

Package 15 (finished) owns `src/features/factory/index.ts` and could not wire your publisher because no brief named its start function. Export it from `src/features/factory/place/workPlaces.ts` as exactly `startWorkPlaces(): () => void` (starts publishing, returns the function that stops it), following how the other starters listed in `activate()` of `src/features/factory/index.ts` are written (read that file; do not edit it). The integrator adds the call. Test that starting twice does not publish twice and that stopping stops.
