# Package 29: record-sections

Bring Your edits, Versions, Skills and Sources into the Factory view in the same table style, losing nothing they can do today.

Repository: the repository (branch `dogfood`, the working tree as it is). The whole plan: `factory/PLAN.md` (you do not need it to start). Everything below is all you need.

## Your files

Existing files you own:
- `src/features/factory/manage/Edits.tsx`
- `src/features/factory/manage/Versions.tsx`
- `src/features/factory/manage/Skills.tsx`
- `src/features/factory/manage/Sources.tsx`
- `src/features/factory/manage/Memory.tsx`
- `src/features/factory/manage/manage.test.tsx`

New files:
- `src/features/factory/manage/records.module.css`

Nobody else writes in these.

## Not yours, and limits

- Nothing the app can do more than the canvas is dropped: it goes behind the row, a menu or a second line.

## What it must look like and do

Pictures (under `scratch/shots2/`; look at every one before you write):
- **Factory**: `all/all-Factory.png` · `wide/Factory-1100.png` · `wide/Factory-900.png`

Canvas sources (under `scratch/wb2/`; exact words, sizes, colours, behaviour):
- src/factory.mjs (search `edits`, `versions`, `skills`, `sources`)
- logic/factory.js:37-46, 121-177
- pictures of the bodies only: `shots2/factory/walk/` (older heads and lists: ignore those)
- `src/css.mjs`: colours and breakpoints; `boards-*.mjs`: the state each board starts in

## Checklist

- [ ] Your edits: the question on top (what, where, which task), buttons without explanations: the task it likely belongs to, Another Task…, Make It a Task, Leave It; "On a task" as a table; diff behind the row, Give It Back, Left as drafts stay.
- [ ] Versions: Version, Task, Pull request (of the task's card), When, Current / Restore…; row opens to workspace and Recreate, restart report, needed by. Restore dialog: today's files and the box to tick stay.
- [ ] Skills: Skill, What for, Used by (faces), Last 7 days, Turn Off / Turn On; row opens to mode, roles, versions, roll back; conflicts and updates on top. The number says "at least" when the list of uses may be cut.
- [ ] Sources: name, state, when read, Read All Now and one per row; sign in, what changed, Drop.
- [ ] `GridTable` and `PageHead` of 24; rows 25–30 px; narrow: the least needed column goes first; `aria` of a table.
- [ ] The four `register…()` functions; count of Your edits = unassigned.
- [ ] `Memory.tsx` names through `taskName`; its page opens as today.

### Motion

- [ ] Rows open with `Fold`; an edit that was given to a task travels to "On a task".
- [ ] Reduced motion: nothing moves, at most an 80 ms fade. Typing, dragging, scrolling and resizing animate nothing. First render: nothing. Focus and clicks never wait.

## Tests you write

- [ ] `manage.test.tsx` 426-557: the same behaviours in their new place; :533-557 (sections, retrospective) to 24's and 26's new meaning.
- [ ] A Playwright pass belongs to 24's `factory-sections.spec.ts`; add your cases to `manage.test.tsx`.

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

### C15. New tokens (14)
```ts
--border-content   /* lines of cards, tables and panels in the factory: dark #33353b, light #dddfe4, high contrast #55585f */
--dur-move: 280ms; --dur-read: 440ms; --dur-trace: 600ms; --ease-leave: cubic-bezier(.4, 0, 1, 1);
```
- In every CSS file you own under `src/features/factory/`, replace `var(--border)` by `var(--border-content)`. Names such as `var(--border-strong)` stay. Hover and focus edges are `--border-strong`.
- Canvas names → tokens: `--line` `--border-content`, `--edge` `--border-strong`, `--edge-pop` `--border-popup`, `--sec` `--fg-secondary`, `--muted` `--fg-muted`, `--faint` `--fg-faint`, `--strong` `--fg-strong`, `--ok` `--success`, `--bad` `--danger`, `--warn` `--warning`, `--elev` `--bg-elev`, `--track` `--bg-progress-track`, `--code-bg` `--code-wash`, `--row-hover` `--bg-hover`, `--sel` `--bg-selected`, accent-soft `color-mix(in srgb, var(--accent) 16%, transparent)`.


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
- `scratch/impl3/text/29.en.json` and `29.zh.json`: every NEW key, in both (for a plain English key the en value is the same text; Chinese in the words `zh.json` already uses: look them up).
- `scratch/impl3/text/29.rename.json`: `{ "old key": "new key" }` for keys that only change a placeholder or a full stop; it is applied in all languages.
- `scratch/impl3/text/29.remove.json`: `["key", …]` that nobody uses any more. Search the whole of `src/` first; if another package may still use it, say so in the report instead.
A stale or missing key fails `textCatalog.test.ts`.

**The factory feature** is a layer over the IDE: in a project without a factory nothing of what you build may be visible or cost anything, unless the brief says so.

## When you are done

Go through the checklist once more with the pictures open and tick each line honestly. Then write `factory/reports/29-record-sections.md`: files changed and new · checklist lines not done, and why · what the integrator must know (order, expected test changes, requests to other packages with file and exact change) · new host sentences · what could not be checked because nothing was run. Short.

## Extract: what the app has today, and the exact difference

Read in the code before the round. `F/` = `src/features/factory/`, `H/` or `host/` = `crates/ide-host/src/factory/`, `E/` or `fac/` = `crates/ide-factory/src/`; `M/`, `B/`, `P/` = `F/manage/`, `F/board/`, `F/place/`. "Decisions" or "open questions" in it are settled by the brief above.

### From inventory/factory.md

##### 1.12 Sections without an artboard

| Section | Status | Difference |
|---|---|---|
| Your edits | partial | `M/Edits.tsx`. Card question, Attach, Make It a Task, Leave It exist. Design: 4 buttons in a row without explanations, "Another Task…" as a button (today a select), "On a task" as a table. App has more: diffs, "Give It Back", "Left as drafts" (localStorage `openidea.factory.editsLeft`) |
| Versions | partial | `M/Versions.tsx`. Design: table Version, Task, Pull request, When, Current / Restore…. App has more: workspace panel with Recreate (opened by `factory.manage.versions {task}`), restart report, earlier cleanups, "needed by", "brings back". Dialog 400 px with one sentence; app 560 px with files and a box to tick when something cannot be undone |
| Skills | partial | `M/Skills.tsx`. Design: Skill, What for, Used by (faces), Last 7 days, Turn Off. App has a mode Auto / Slash only / Off, roles, same-name conflicts, updates to read, versions, roll back, search |
| Sources | partial | `M/Sources.tsx`. Design: table, Read All Now, one refresh per row. App has sign-in, "Changed there" with Drop, permission notes |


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



## Addendum from the orchestrator (binding): the frame (package 24) is written

Read `factory/reports/24-factory-frame.md` first: "For packages 25 to 29" and the exact lines it asks of your package. Export your `register…()` function under the exact name `src/features/factory/manage/activate.ts` already calls (read that file; do not edit it); it calls `registerSection(id, { render, count?, tip? })` from `./FactoryView`. `render` gets no props; the frame supplies scrolling, padding, width and gap, so add none of your own; after handling `part`, set it back to null. Use `PageHead`, `GridTable` from `./parts`, `SectionFoot` from `./FactoryView`, and `useSection`, `openSection`, `showSection`, `editNow`, `leaveEdit`, `change` from `./state`.
- [ ] Read the workspace from `part` and `of`, and update the three expectations in `manage.test.tsx` that the frame's report names.
