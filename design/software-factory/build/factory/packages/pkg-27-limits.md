# Package 27: limits

Show limits and use as one table that tells what the IDE takes from what the project takes, changed in its own column, with the record grouped and nothing cut in a narrow window.

Repository: the repository (branch `dogfood`, the working tree as it is). The whole plan: `factory/PLAN.md` (you do not need it to start). Everything below is all you need.

## Your files

Existing files you own:
- `src/features/factory/manage/Usage.tsx`
- `src/features/factory/manage/limits.ts`
- `src/features/factory/manage/limits.module.css`
- `src/features/factory/manage/limits.test.tsx`
- `src/features/factory/manage/LimitsPopup.tsx`
- `src/features/factory/manage/SpendStatus.tsx`
- `e2e/factory-limits.spec.ts`

New files:
- `src/features/factory/manage/LimitsTable.tsx`
- `src/features/factory/manage/LimitsTable.module.css`
- `src/features/factory/manage/LimitsTable.test.tsx`

Nobody else writes in these.

## Not yours, and limits

- `readLimits` keeps values nobody touched, also when they are above the machine's size.

## What it must look like and do

Pictures (under `scratch/shots2/`; look at every one before you write):
- **FactoryLimits**: `all/all-FactoryLimits.png` · `wide/FactoryLimits-1100.png` · `wide/FactoryLimits-900.png`
- **FactoryLimitsNarrow**: `narrow/FactoryLimitsNarrow.png` · `wide/FactoryLimitsNarrow-1100.png` · `wide/FactoryLimitsNarrow-900.png`
- **FactoryLimitsEdit**: `all/all-FactoryLimitsEdit.png` · `wide/FactoryLimitsEdit-1100.png` · `wide/FactoryLimitsEdit-900.png`
- **FactoryLimitsLight**: `all/all-FactoryLimitsLight.png` · `wide/FactoryLimitsLight-1100.png` · `wide/FactoryLimitsLight-900.png`
- **FactoryFull**: `all/all-FactoryFull.png` · `wide/FactoryFull-1100.png` · `wide/FactoryFull-900.png`
- **RunWaits**: `all/all-RunWaits.png` · `wide/RunWaits-1100.png` · `wide/RunWaits-900.png`

Canvas sources (under `scratch/wb2/`; exact words, sizes, colours, behaviour):
- src/usage.mjs, src/factory.mjs (search `limits`)
- logic/factory.js:15-75, 121-175
- logic/usage.js:63-97
- `src/css.mjs`: colours and breakpoints; `boards-*.mjs`: the state each board starts in

## Checklist

- [ ] Head: "Limits and use", fact "New starts wait at a limit. Nothing that runs is stopped.", Edit.
- [ ] Table: name, bar, In use, IDE, project (its name with ellipsis and tooltip, at least "Project" 64 px), Reserved, Peak today, Limit; rows Processor, Memory, Disk, Builders, Testers, Plan 5 hours ("resets 16:10"), Plan week, Spend ("since 17 December"). IDE and project from C8. Notes in the row: "2 starts wait", "CRT-733 waits for one".
- [ ] Bar: IDE and project in two tones, reserved hatched, today's peak a mark of 1.5 × 12; legend 11 px with tooltips.
- [ ] Decisions about a limit stay on top of the page.
- [ ] "What uses it": OpenIDEA and the project with sums, worktrees under the project. "Finished tasks", "By day" (today first, disk too), "Record" with repeated lines grouped ("6 times") and opened, "Where the cleaned-up things went".
- [ ] Edit: the Limit column becomes fields (52 × 22, right aligned, unit after) and menus 1–5 for Builders and Testers; error = red edge + tooltip + `aria-invalid` + the sentence below the table; Cancel Esc, Save ↵; focus back on Edit; "The limits are changed. Nothing that runs is stopped." + Undo (sends the old limits). Builders and testers change the team's count too, so both places agree.
- [ ] At a limit: amber row, count at the section, ring in the status bar.
- [ ] Container widths: 700 Reserved and Peak go; 640 one column of sections; 520 IDE and project go (their numbers into the tooltip of In use); 400 bar and legend go.
- [ ] Popup: Change… opens the section with fields open; By Day and Task opens part `days`; a waiting start of yours: "3 starts wait and go on by themselves: Orders API in orders first, …", Start Now (`startNow`), Do Not Start. "editor, servers" for the IDE without agents and "agents" as its own words, as the numbers now are.
- [ ] `registerLimits()` with the amber count and the tooltips.

### Motion

- [ ] Numbers change with `CountText`, bars grow by transform in 220; fields appear in place without moving a row; grouped lines open with `Fold`.
- [ ] Reduced motion: nothing moves, at most an 80 ms fade. Typing, dragging, scrolling and resizing animate nothing. First render: nothing. Focus and clicks never wait.

## Tests you write

- [ ] `LimitsTable.test.tsx`: sums, notes, errors, focus, undo, both counts.
- [ ] `limits.test.tsx` :281, 290, 300, 307-308 adapted.
- [ ] `e2e/factory-limits.spec.ts`: scenes `FactoryLimits`, `FactoryLimitsNarrow`, `FactoryLimitsEdit`, `FactoryLimitsLight`, `FactoryFull`, `RunWaits`; at 900 no text is cut and no sideways scroll.

Vitest beside the code (style of the neighbouring `*.test.tsx`). Playwright: open `/?factory=<Scene>`, wait for `html[data-factory-scene=open]`, collect page errors as `e2e/factory-changes.spec.ts` does. Scenes have the names of the artboards; 42 and 43 write them (run scenes: 37). Never weaken an expectation just because it is in the way: change it only when the behaviour changed on purpose, and say so.

## Contracts

The types come from `src/bindings.ts` once the integrator has generated it (import them from `@/platform/ipc` as the code around does). Command results go through `call` as usual; factory commands through `factoryClient()` (15). Fields that are *gained* are optional: read them with a default.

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

### C16. New icons and faces (15)
```ts
<Icon name="hourglass" /> "expand" "gauge" "idea" (outline bulb) "pulse" "done-small" "failed-small" (10 px marks) "role-committer"
// src/ui/RoleFace.tsx — moved from features/factory/shared/RoleFace.tsx, which re-exports it
export function RoleFace(p: { role: Role | "person"; size?: number; title?: string }): JSX.Element;
```
- `hourglass` = somebody or something is waited for. `clock` = a time. Do not mix them.
- Check the exact component and names in `src/ui/icons.tsx` (how other icons are used there wins over this sketch).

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
- `scratch/impl3/text/27.en.json` and `27.zh.json`: every NEW key, in both (for a plain English key the en value is the same text; Chinese in the words `zh.json` already uses: look them up).
- `scratch/impl3/text/27.rename.json`: `{ "old key": "new key" }` for keys that only change a placeholder or a full stop; it is applied in all languages.
- `scratch/impl3/text/27.remove.json`: `["key", …]` that nobody uses any more. Search the whole of `src/` first; if another package may still use it, say so in the report instead.
A stale or missing key fails `textCatalog.test.ts`.

**The factory feature** is a layer over the IDE: in a project without a factory nothing of what you build may be visible or cost anything, unless the brief says so.

## When you are done

Go through the checklist once more with the pictures open and tick each line honestly. Then write `factory/reports/27-limits.md`: files changed and new · checklist lines not done, and why · what the integrator must know (order, expected test changes, requests to other packages with file and exact change) · new host sentences · what could not be checked because nothing was run. Short.

## Extract: what the app has today, and the exact difference

Read in the code before the round. `F/` = `src/features/factory/`, `H/` or `host/` = `crates/ide-host/src/factory/`, `E/` or `fac/` = `crates/ide-factory/src/`; `M/`, `B/`, `P/` = `F/manage/`, `F/board/`, `F/place/`. "Decisions" or "open questions" in it are settled by the brief above.

### From inventory/factory.md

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

##### 1.8 FactoryLimitsEdit

| Element | Status | Difference |
|---|---|---|
| Edit turns the Limit column into fields (52 × 22, right aligned, unit after) and Builders/Testers into menus 1 to 5 | missing on the page | Reading and rules exist: `draftOf`, `readLimits`, `consequences`. The popup edits one value in its place |
| Error: red edge, tooltip "Type a number, or leave it empty for no limit" | partial | Texts in `readLimits`, also "{host} has 16 cores. Type 16 or less": keep |
| Cancel Esc, Save ↵, focus back on Edit | missing | |
| "The limits are changed. Nothing that runs is stopped." with Undo | missing | No notice and no undo for the person's own `setLimits`; undo = send the old `Limits` |
| Review date | partial | In `LimitsForm` today; the design has it in Team and delegation |

##### 1.9 Limits popup (status bar)

| Element | Status | Difference |
|---|---|---|
| Popup 404 px, rows, plan, spend, queue | done | `M/LimitsPopup.tsx` |
| "editor, servers, agents" | partial | `whatOf` `M/LimitsPopup.tsx:344`: "editor, servers, index". Change only together with the measuring (3) |
| Change… opens the Limits section in edit mode | partial | `M/LimitsPopup.tsx:579` `editNow("limits")` = dialog |
| By Day and Task opens the Limits section | done, new target | `M/LimitsPopup.tsx:529` `openSection("usage", "days")` |
| Clean Up… opens the section and the dialog | partial | Opens the dialog over the popup; Escape goes back to the popup (tested) |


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


### From inventory/run.md

##### RunWaits (9)

| Element | State | Delta |
|---|---|---|
| Your start waits: hourglass, "Waits" in `--warning`, Run and Debug locked, Stop = "Do Not Start Orders API" | missing | `run_start` never asks the gate. **Owner decision Q2** |
| "Memory is at its limit, 4 of 4 GB" + "Limits" | partial | `manage/limits.ts:401 reasonOf` has "Memory is at its limit."; the numbers are in `usage.memoryGb.used/limit`; action `factory.limits.open` |
| "Start Now", tooltip "Go past the limit this once" | missing | `Line` has no way past the line; `Room` has none either |
| Popup counts your start: "3 starts wait and go on by themselves: Orders API in orders first, …" | partial | `LimitsPopup.tsx:318 Waiting`, `queueText`: names kinds ("a dev server"), not a configuration. `WaitingStart.what` can carry the name |
| Toasts "Orders API will not start.", "… started past the memory limit." | missing | |



## Addendum from the orchestrator (binding): the frame (package 24) is written

Read `factory/reports/24-factory-frame.md` first: "For packages 25 to 29" and the exact lines it asks of your package. Export your `register…()` function under the exact name `src/features/factory/manage/activate.ts` already calls (read that file; do not edit it); it calls `registerSection(id, { render, count?, tip? })` from `./FactoryView`. `render` gets no props; the frame supplies scrolling, padding, width and gap, so add none of your own; after handling `part`, set it back to null. Use `PageHead`, `GridTable` from `./parts`, `SectionFoot` from `./FactoryView`, and `useSection`, `openSection`, `showSection`, `editNow`, `leaveEdit`, `change` from `./state`.
- [ ] `LimitsPopup.tsx` calls `openSection("limits", "days")`. The limit notice of package 16 opens the section id `limits` through `factory.manage.open`: keep that id.
