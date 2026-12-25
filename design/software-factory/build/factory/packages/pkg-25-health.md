# Package 25: health

Make Health readable in ten seconds: five numbers, what the Lead suggests in folded rows of two lines, and what was fixed by itself, each opened in place with its evidence.

Repository: the repository (branch `dogfood`, the working tree as it is). The whole plan: `factory/PLAN.md` (you do not need it to start). Everything below is all you need.

## Your files

Existing files you own:
- `src/features/factory/manage/Health.tsx`
- `src/features/factory/manage/Health.module.css`
- `src/features/factory/manage/Health.test.tsx`
- `src/features/factory/manage/healthNumbers.ts`
- `src/features/factory/manage/healthWords.ts`
- `e2e/factory-health.spec.ts`

New files:
- `src/features/factory/manage/health/SuggestionRow.tsx`
- `src/features/factory/manage/health/Repairs.tsx`
- `src/features/factory/manage/health/Tiles.tsx`
- `src/features/factory/manage/health/row.module.css`
- `src/features/factory/manage/health/state.ts`

Nobody else writes in these.

## Not yours, and limits

- Rules, proposals, the box and looking back are 26's: place `<Proposals>` first in "The Lead suggests", `<Rules>` after it, then "Fixed by itself", `<LookingBack>`, and `<TalkBox>` under the scroller.

## What it must look like and do

Pictures (under `scratch/shots2/`; look at every one before you write):
- **Factory**: `all/all-Factory.png` · `wide/Factory-1100.png` · `wide/Factory-900.png`
- **FactoryOpen**: `all/all-FactoryOpen.png` · `wide/FactoryOpen-1100.png` · `wide/FactoryOpen-900.png`
- **FactoryLight**: `all/all-FactoryLight.png` · `wide/FactoryLight-1100.png` · `wide/FactoryLight-900.png`
- **FactoryApplied**: `all/all-FactoryApplied.png` · `wide/FactoryApplied-1100.png` · `wide/FactoryApplied-900.png`
- **CommitHealth**: `commit/CommitHealth.png` · `commit/CommitHealth-1100.png` · `commit/CommitHealth-900.png`
- **MotionHealth**: `motion/page-health.png` · `all/all-MotionHealth.png`

Canvas sources (under `scratch/wb2/`; exact words, sizes, colours, behaviour):
- src/health.mjs
- logic/health.js:5-34, 60-92, 193-273
- logic/commit.js:199-205
- `src/css.mjs`: colours and breakpoints; `boards-*.mjs`: the state each board starts in

## Checklist

- [ ] Period button "Last 7 days" (dates in the tooltip): Last 7 days, Today, look-backs ("Tasks #33 to #41, yesterday" with names), and today's longer periods below a separator. "Today" and look-backs send rising borders the host takes.
- [ ] Five numbers in one strip, radius 8, lines between, bars 4 px wide, gap 2, at most 18 high, the peak in full colour; notes say only what is known ("5 at first try", "both in one task", "61 at worst", "5 for the same permission"); "Sent back" counts tasks: "6 of 14".
- [ ] "The Lead suggests", fact "Each changes one thing, and can be taken back". `FoldRow`: at least 46 px, badge 22, title 600, how often, task chips; second line the exact words; yes button (secondary, primary when open), chat, more, chevron; the whole row opens, `aria-expanded`, one open at a time.
- [ ] Open: cause (13/20, 72ch); block with a green edge "Adds a check to every new task" / "Changes a permission" / "Changes the team" / "Adds one line to .gitignore"; "From the record: 4 of 12 tasks" with lines (icon, task link, whole text), Show All above 3; bars by day where time is the matter.
- [ ] More: Ask the Lead About It ⌘L (the binding of `factory.message`), separator, Not Now / Keep Asking, Don't Suggest It, Show the Tasks.
- [ ] Notices with Undo in the canvas's words; "Put off. It stays at the end of the list."; put-off rows at the end, muted, Bring Back.
- [ ] Empty: "Nothing to suggest right now. The Lead writes here when something keeps happening."
- [ ] "Fixed by itself": same rows, "Stop Doing That" only when it can be undone; notice "Stopped. Nobody is told this any more."
- [ ] `leftOut` about and `ignore` fix: title "Left out of every commit", "6 times", text "Add `test-results/` to `.gitignore`, as its own commit with the next task.", "Add to .gitignore" / "Not Now", notice "test-results/ goes into .gitignore with the next task".
- [ ] After a yes the focus goes to the next row, or to the heading when it was the last. Loading: quiet lines of the right height; error: one sentence and Try Again.
- [ ] `registerHealth()` with count (`healthWaiting`) and tooltip.

### Motion

- [ ] A row opens with `Fold`; a suggestion that is accepted travels to "In effect" (`list` suggest → effect, 280), the counts follow with `CountText`; a new one arrives as `row` with the tint.
- [ ] Reduced motion: nothing moves, at most an 80 ms fade. Typing, dragging, scrolling and resizing animate nothing. First render: nothing. Focus and clicks never wait.

## Tests you write

- [ ] `Health.test.tsx` rewritten: tiles, folding, one open, each answer and its Undo, put off, empty, error, focus.
- [ ] `e2e/factory-health.spec.ts`: scenes `Factory`, `FactoryOpen`, `FactoryLight`, `FactoryApplied`, `CommitHealth`, `MotionHealth`; keyboard from the first row to a yes and back with Undo; 900 and 1100.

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

### C20. Seams inside Health (25, 26)
```ts
// 25 manage/health/SuggestionRow.tsx
export function FoldRow(p: { id: string; icon: ReactNode; tone: "info" | "warning" | "danger" | "success" | "muted"; title: ReactNode; meta?: ReactNode; line: ReactNode; action?: ReactNode; menu?: () => MenuEntry[]; onAsk?: () => void; muted?: boolean; children: ReactNode }): JSX.Element;
// 25 manage/health/state.ts
export const useHealthPage: UseBoundStore<StoreApi<{ open: string | null; about: { id: string; name: string } | null; draft: string }>>;
export function askAbout(id: string, name: string): void;            // puts it in the box under Health and focuses the box
export function useHealth(): { health: Health | null; error: string | null; reload(): void };
export function say(text: string, undo?: () => void): void;          // a notice with Undo
// 26
export function Proposals(p: { proposals: readonly RuleProposal[]; rules: readonly HealthRule[] }): JSX.Element;   // rows, first in "The Lead suggests"
export function Rules(p: { rules: readonly HealthRule[]; keptIn: string; kept: boolean }): JSX.Element;            // "In effect"
export function TalkBox(): JSX.Element;                                                                             // under the page, above the edge
export function LookingBack(): JSX.Element;                                                                         // the end of Health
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
- `scratch/impl3/text/25.en.json` and `25.zh.json`: every NEW key, in both (for a plain English key the en value is the same text; Chinese in the words `zh.json` already uses: look them up).
- `scratch/impl3/text/25.rename.json`: `{ "old key": "new key" }` for keys that only change a placeholder or a full stop; it is applied in all languages.
- `scratch/impl3/text/25.remove.json`: `["key", …]` that nobody uses any more. Search the whole of `src/` first; if another package may still use it, say so in the report instead.
A stale or missing key fails `textCatalog.test.ts`.

**The factory feature** is a layer over the IDE: in a project without a factory nothing of what you build may be visible or cost anything, unless the brief says so.

## When you are done

Go through the checklist once more with the pictures open and tick each line honestly. Then write `factory/reports/25-health.md`: files changed and new · checklist lines not done, and why · what the integrator must know (order, expected test changes, requests to other packages with file and exact change) · new host sentences · what could not be checked because nothing was run. Short.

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



## Addendum from the orchestrator (binding): package 03 is written

The rules engine is on disk; read `factory/reports/03-rules-engine.md` before you write. It differs from the plan in three ways you must show correctly: taking back an accepted proposal is refused when the rule was reworded since (show the host's sentence, keep the row as it is); rewording a rule that comes from a setting changes only what the agents are told, not the setting (say so where the brief shows such a rule); `HealthRule` on the wire still matches the contract.

## Addendum from the orchestrator (binding): the frame (package 24) is written

Read `factory/reports/24-factory-frame.md` first: "For packages 25 to 29" and the exact lines it asks of your package. Export your `register…()` function under the exact name `src/features/factory/manage/activate.ts` already calls (read that file; do not edit it); it calls `registerSection(id, { render, count?, tip? })` from `./FactoryView`. `render` gets no props; the frame supplies scrolling, padding, width and gap, so add none of your own; after handling `part`, set it back to null. Use `PageHead`, `GridTable` from `./parts`, `SectionFoot` from `./FactoryView`, and `useSection`, `openSection`, `showSection`, `editNow`, `leaveEdit`, `change` from `./state`.
- [ ] `healthDot` is no longer used by the app: remove it and its test.
