# Package 24: factory-frame

Put Health and everything that is managed behind one view of the Work tab called Factory: a list of eight sections, one page frame, a count that says how many suggestions wait, and every older link and stored state landing in the right place.

Repository: the repository (branch `dogfood`, the working tree as it is). The whole plan: `factory/PLAN.md` (you do not need it to start). Everything below is all you need.

## Your files

Existing files you own:
- `src/features/factory/manage/state.ts`
- `src/features/factory/manage/activate.ts`
- `src/features/factory/manage/ManageTab.tsx`
- `src/features/factory/manage/parts.tsx`
- `src/features/factory/manage/manage.module.css`
- `src/features/factory/manage/Overlays.tsx`
- `src/features/factory/manage/search.ts`
- `src/features/factory/manage/TurnOff.tsx`
- `src/features/factory/board/workViews.ts`
- `src/features/factory/board/WorkBar.tsx`
- `src/features/factory/board/WorkBar.test.tsx`
- `src/features/factory/board/work.module.css`
- `src/features/factory/board/view.ts`

New files:
- `src/features/factory/manage/FactoryView.tsx`
- `src/features/factory/manage/FactoryView.module.css`
- `src/features/factory/manage/FactoryView.test.tsx`
- `src/features/factory/manage/sections.ts`
- `e2e/factory-sections.spec.ts`

Nobody else writes in these.

## Not yours, and limits

- Page bodies are 25–29's: you give them the frame and call their `register…()`.
- `EditDialog` stays for setup and Settings.

## What it must look like and do

Pictures (under `scratch/shots2/`; look at every one before you write):
- **Factory**: `all/all-Factory.png` · `wide/Factory-1100.png` · `wide/Factory-900.png`
- **FactoryBoard**: `all/all-FactoryBoard.png` · `wide/FactoryBoard-1100.png` · `wide/FactoryBoard-900.png`
- **FactoryLimitsNarrow**: `narrow/FactoryLimitsNarrow.png` · `wide/FactoryLimitsNarrow-1100.png` · `wide/FactoryLimitsNarrow-900.png`
- **FactoryFull**: `all/all-FactoryFull.png` · `wide/FactoryFull-1100.png` · `wide/FactoryFull-900.png`

Canvas sources (under `scratch/wb2/`; exact words, sizes, colours, behaviour):
- src/factory.mjs, logic/factory.js:1-14, 76-120
- src/board.mjs:1-23 (view row)
- src/css.mjs (`.fview`, `.fpage`, `.frail`)
- `src/css.mjs`: colours and breakpoints; `boards-*.mjs`: the state each board starts in

## Checklist

- [ ] View row: Board, Standup, Design, Browser, Factory; stored id stays `health`. Factory never overflows into More Pages and never shrinks. Count chip: at least 16 wide, 16 high, radius 4, 11/16, `--fg-strong` on `--info` at 22 %, only above 0; tooltip "Health: 3 suggestions" / "Health, limits, team and versions"; accessible name "Factory. Health: 3 suggestions".
- [ ] A click on Factory opens the section it was left at (kept per project), the first time Health. Everything that names Health lands on Health.
- [ ] Sections as in the contract, 212 px, padding 8/6, rows 28 px, icons `pulse`, `gauge`, `people`, `lock`, `edit`, `commit`, `bulb` (outline one: `idea`), `layers`; one tab stop, arrows, Home, End move and open. Counts: Health open suggestions; Limits 1 in amber only when processor, memory or disk is at its limit; Your edits unassigned; the others none. Tooltips "3 suggestions wait, 7 rules in effect", "Memory at 73%, $25.50 spent today", "Memory is at its limit, 2 starts wait", …
- [ ] Width of the view 700 or less: 44 px rail with icons, tooltips, 6 px dot.
- [ ] `PageHead` and `GridTable` in `parts.tsx`; page at most 1040 px, padding 8/16/16, gap 8, its own container for the table widths (700, 640, 520, 400).
- [ ] An editor tab of kind `factory.manage` restores, opens the view with its section (`retro` → Health, part `retro`) and closes itself. All `factory.manage.*` action ids stay, `retro` included. `factory.manage.retro` and `factory.plan.retro` both work.
- [ ] Search the History in the view row's own slot. "read by another tool" and "out of reach, a copy for reading" stay on top. Turn Off, Clean Up and Restore dialogs work from here.
- [ ] `editNow("limits" | "team" | "delegation")`: with a running factory the section opens with its fields open; before a start and in Settings the dialog.
- [ ] `activate.ts` imports and calls the eight `register…` functions by the names of the contract.

### Motion

- [ ] Another section: the page fades (`page`). The count changes with `CountText`. The rail does not animate when the width changes.
- [ ] Reduced motion: nothing moves, at most an 80 ms fade. Typing, dragging, scrolling and resizing animate nothing. First render: nothing. Focus and clicks never wait.

## Tests you write

- [ ] `WorkBar.test.tsx`: new order, Factory never in More Pages, count and name.
- [ ] `FactoryView.test.tsx`: keyboard, kept section, every old id and tab, the rail.
- [ ] `e2e/factory-sections.spec.ts`: scenes `Factory`, `FactoryBoard`, `FactoryFull`, `FactoryLimitsNarrow`; 1440, 1100, 900; both themes; all eight sections by arrow keys.

Vitest beside the code (style of the neighbouring `*.test.tsx`). Playwright: open `/?factory=<Scene>`, wait for `html[data-factory-scene=open]`, collect page errors as `e2e/factory-changes.spec.ts` does. Scenes have the names of the artboards; 42 and 43 write them (run scenes: 37). Never weaken an expectation just because it is in the way: change it only when the behaviour changed on purpose, and say so.

## Contracts

The types come from `src/bindings.ts` once the integrator has generated it (import them from `@/platform/ipc` as the code around does). Command results go through `call` as usual; factory commands through `factoryClient()` (15). Fields that are *gained* are optional: read them with a default.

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

### C15. New tokens (14)
```ts
--border-content   /* lines of cards, tables and panels in the factory: dark #33353b, light #dddfe4, high contrast #55585f */
--dur-move: 280ms; --dur-read: 440ms; --dur-trace: 600ms; --ease-leave: cubic-bezier(.4, 0, 1, 1);
```
- In every CSS file you own under `src/features/factory/`, replace `var(--border)` by `var(--border-content)`. Names such as `var(--border-strong)` stay. Hover and focus edges are `--border-strong`.
- Canvas names → tokens: `--line` `--border-content`, `--edge` `--border-strong`, `--edge-pop` `--border-popup`, `--sec` `--fg-secondary`, `--muted` `--fg-muted`, `--faint` `--fg-faint`, `--strong` `--fg-strong`, `--ok` `--success`, `--bad` `--danger`, `--warn` `--warning`, `--elev` `--bg-elev`, `--track` `--bg-progress-track`, `--code-bg` `--code-wash`, `--row-hover` `--bg-hover`, `--sel` `--bg-selected`, accent-soft `color-mix(in srgb, var(--accent) 16%, transparent)`.

### C16. New icons and faces (15)
```ts
<Icon name="hourglass" /> "expand" "gauge" "idea" (outline bulb) "pulse" "done-small" "failed-small" (10 px marks) "role-committer"
// src/ui/RoleFace.tsx — moved from features/factory/shared/RoleFace.tsx, which re-exports it
export function RoleFace(p: { role: Role | "person"; size?: number; title?: string }): JSX.Element;
```
- `hourglass` = somebody or something is waited for. `clock` = a time. Do not mix them.
- Check the exact component and names in `src/ui/icons.tsx` (how other icons are used there wins over this sketch).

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
- `scratch/impl3/text/24.en.json` and `24.zh.json`: every NEW key, in both (for a plain English key the en value is the same text; Chinese in the words `zh.json` already uses: look them up).
- `scratch/impl3/text/24.rename.json`: `{ "old key": "new key" }` for keys that only change a placeholder or a full stop; it is applied in all languages.
- `scratch/impl3/text/24.remove.json`: `["key", …]` that nobody uses any more. Search the whole of `src/` first; if another package may still use it, say so in the report instead.
A stale or missing key fails `textCatalog.test.ts`.

**The factory feature** is a layer over the IDE: in a project without a factory nothing of what you build may be visible or cost anything, unless the brief says so.

## When you are done

Go through the checklist once more with the pictures open and tick each line honestly. Then write `factory/reports/24-factory-frame.md`: files changed and new · checklist lines not done, and why · what the integrator must know (order, expected test changes, requests to other packages with file and exact change) · new host sentences · what could not be checked because nothing was run. Short.

## Extract: what the app has today, and the exact difference

Read in the code before the round. `F/` = `src/features/factory/`, `H/` or `host/` = `crates/ide-host/src/factory/`, `E/` or `fac/` = `crates/ide-factory/src/`; `M/`, `B/`, `P/` = `F/manage/`, `F/board/`, `F/place/`. "Decisions" or "open questions" in it are settled by the brief above.

### From inventory/factory.md

#### 0. The structural change

| Today | Design |
|---|---|
| Health is a view of the Work tab: `registerWorkView({ id: "health", … })` `M/activate.ts:139` | One view "Factory", last in the row, holds Health and the seven other sections |
| Factory is an editor tab of its own: kind `factory.manage` (`M/state.ts:61`, registered `M/activate.ts:131`) with `ManageTab` | No separate tab |
| Retrospective is a section id that jumps to the Plan tab (`M/activate.ts:179`) | No section. Its times, models and "found late" are "Looking back" in Health; its proposals join "The Lead suggests" |
| Limits, team and delegation are edited in dialogs (`M/EditDialog.tsx`) | Edited in place, with Save and Cancel in the head |
| No message box on the page; no rule can be reworded | A talk box under Health; rewording in place; proposals that come from a message |


##### 1.1 View row and section list (all 20 artboards)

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

##### 1.2 Page frame

| Element | Status | Difference |
|---|---|---|
| Page max 1040, left aligned, pad 8 16 16, gap 8, container inline-size | partial | `M/Health.module.css:11` `.page` and `M/manage.module.css` have their own widths |
| Head: h1 13/600, fact 12 muted with ellipsis, actions right, min-h 28 | missing as one part | Health has `.top`; the others `<Section title note action>` (`M/parts.tsx:6`) |
| Tables: head 24 h, rows 25 to 30 h, gap 12, pad 0 6, hover | partial | `.table` in `M/manage.module.css`, taller rows |
| Tiers on the page: 700, 640, 520, 400 | partial | Only 980 and 720 (`M/manage.module.css:882, 889`) |
| Section list becomes a 44 px icon rail at view width 700 or less; name in the tooltip; count becomes a 6 px dot top 3 right 3 | missing | |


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

##### 1.12 Sections without an artboard

| Section | Status | Difference |
|---|---|---|
| Your edits | partial | `M/Edits.tsx`. Card question, Attach, Make It a Task, Leave It exist. Design: 4 buttons in a row without explanations, "Another Task…" as a button (today a select), "On a task" as a table. App has more: diffs, "Give It Back", "Left as drafts" (localStorage `openidea.factory.editsLeft`) |
| Versions | partial | `M/Versions.tsx`. Design: table Version, Task, Pull request, When, Current / Restore…. App has more: workspace panel with Recreate (opened by `factory.manage.versions {task}`), restart report, earlier cleanups, "needed by", "brings back". Dialog 400 px with one sentence; app 560 px with files and a box to tick when something cannot be undone |
| Skills | partial | `M/Skills.tsx`. Design: Skill, What for, Used by (faces), Last 7 days, Turn Off. App has a mode Auto / Slash only / Off, roles, same-name conflicts, updates to read, versions, roll back, search |
| Sources | partial | `M/Sources.tsx`. Design: table, Read All Now, one refresh per row. App has sign-in, "Changed there" with Drop, permission notes |


##### Every place that opens Health or a section (all must keep working)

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


### From inventory/shared.md

##### D1. View bar

| Canvas | App | State | Difference |
|---|---|---|---|
| Views Board, Standup, Design, Browser, Factory | `board/WorkBar.tsx:86-111`; last view is "Health" (`workViews.ts:17`) | partial | The canvas calls it "Factory". Rename the title only, keep the id `health` |
| Design: amber dot, tooltip "One design waits for your choice" | `design/activate.ts:69` `dot: waiting` | done | |
| Factory: count chip, min-width 16, h16, radius 4, tint 22%, 11px | a 6px info dot (`manage/activate.ts:139`, `work.module.css:64`) | missing | Work views only know `dot?: (factory) => string \| null` and `tone` (`workViews.ts:28-31`). Add `count?: (factory) => number`. Data: `factory.healthWaiting` |
| - | "More Pages" ⋯ and overflow of the tabs (`:99-122, 141-158`) | done | Not on the canvas; keep: Plan, All Live and Team are reached only here |
| ≤760px of the bar: sync label goes, icon stays | `@container work (max-width: 820px)` (`work.module.css:151`) | partial | Threshold only |
| ≤660px: counters show the number, `aria-label` has the words | never shorten; ≤640px the tools wrap to a second line (`:162-176`) | missing | `Tools.tsx:132-145` `only(...)`: add `<span class=long>` and `<span class=short>`, always set `aria-label={text}`. Then drop the wrap, or keep it for the open search field |
| "1 needs you" / "{n} need you", "1 update" / "{n} updates", both tooltips | same (`Tools.tsx:176-187`) | done | |
| Search 180px, Search Cards ⌘F, Filter Cards | `:149-213` | done | |
| Filter menu: All Cards, Being Worked On, From Jira, Mine in Jira, Show Done | those plus Needs a Look, Only Updates, Size, Priority, Clear Filter (`:35-91`) | done | More than the canvas; keep |


