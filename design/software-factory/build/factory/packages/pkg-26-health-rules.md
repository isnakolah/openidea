# Package 26: health-rules

Let the person read every rule in one line, open it, change its words in place, and talk to the Lead under the page; what the Lead makes of it waits first in the list with the old and the new words side by side.

Repository: the repository (branch `dogfood`, the working tree as it is). The whole plan: `factory/PLAN.md` (you do not need it to start). Everything below is all you need.

## Your files

Existing files you own:
- `src/features/factory/manage/Retro.tsx`

New files:
- `src/features/factory/manage/health/Rules.tsx`
- `src/features/factory/manage/health/Rules.test.tsx`
- `src/features/factory/manage/health/Proposals.tsx`
- `src/features/factory/manage/health/WordDiff.tsx`
- `src/features/factory/manage/health/words.ts`
- `src/features/factory/manage/health/words.test.ts`
- `src/features/factory/manage/health/TalkBox.tsx`
- `src/features/factory/manage/health/TalkBox.test.tsx`
- `src/features/factory/manage/health/LookingBack.tsx`
- `src/features/factory/manage/health/rules.module.css`
- `e2e/factory-rules.spec.ts`

Nobody else writes in these.

## Not yours, and limits

- The box here and the box of the Lead window are two stores: a quote put in one never shows in the other.
- `Retro.tsx` stays exported for the Plan tab (40).

## What it must look like and do

Pictures (under `scratch/shots2/`; look at every one before you write):
- **FactoryRules**: `all/all-FactoryRules.png` · `wide/FactoryRules-1100.png` · `wide/FactoryRules-900.png`
- **FactoryRulesLight**: `all/all-FactoryRulesLight.png` · `wide/FactoryRulesLight-1100.png` · `wide/FactoryRulesLight-900.png`
- **FactoryManyRules**: `all/all-FactoryManyRules.png` · `wide/FactoryManyRules-1100.png` · `wide/FactoryManyRules-900.png`
- **FactoryAsk**: `all/all-FactoryAsk.png` · `wide/FactoryAsk-1100.png` · `wide/FactoryAsk-900.png`
- **FactoryProposal**: `all/all-FactoryProposal.png` · `wide/FactoryProposal-1100.png` · `wide/FactoryProposal-900.png`
- **FactoryProposalLight**: `all/all-FactoryProposalLight.png` · `wide/FactoryProposalLight-1100.png` · `wide/FactoryProposalLight-900.png`
- **FactoryReword**: `all/all-FactoryReword.png` · `wide/FactoryReword-1100.png` · `wide/FactoryReword-900.png`
- **MotionHealthAsk**: `motion/page-health-ask-1.png` · `motion/page-health-ask-2.png` · `all/all-MotionHealthAsk.png`

Canvas sources (under `scratch/wb2/`; exact words, sizes, colours, behaviour):
- src/health.mjs (rules, `.fedit`, `.fbox`)
- logic/health.js:35-192
- `src/css.mjs`: colours and breakpoints; `boards-*.mjs`: the state each board starts in

## Checklist

- [ ] "In effect", fact "What every agent reads when it starts a task" (true with this round), `learned.md` link at the right.
- [ ] Row: name, start of the text, date; chat and more on hover or focus. Above 4 rules: groups "How the team works", "How it reports to you", "What it must not touch" with counts. Above 8: "Find a rule"; none found: "No rule says that. Ask the Lead below, it can make one."
- [ ] Open: the whole text (addresses show their host with an icon, the whole address in the tooltip), "You decided it yesterday at 16:20. 3 tasks have run under it.", before / since in one line when there is something to compare, Show Less. More: Ask the Lead About It, Change the Wording…, Copy Text, Remove This Rule → "Removed. It no longer applies to new tasks." + Undo.
- [ ] A rule without a name (older): the first words of its text, and no date it does not know.
- [ ] Change the wording: textarea in the row, Save ⌘↵, Cancel Esc, "Applies from the next task. The Lead is told."; Save off when empty or the same; at most 1,200 characters, the count shown from 1,000; focus back on More; notice with Undo; then "You changed the wording just now".
- [ ] Proposals: chat badge, "New wording: …" / "New rule: …", "From your message, 15:12"; open: "You wrote: “…”", Now and New Wording side by side (one under the other below 640 px) with the changed words marked by background AND by underline/strike (not colour alone); Use the New Wording / Keep the Old, Add the Rule / Not Now; notices "The new wording applies from the next task.", "The old wording stays. The Lead is told.", "Added. It applies from the next task.", "Not added. The Lead is told." each with Undo (`reopenRule`).
- [ ] `words.ts compare(a, b)`: word diff by the longest common run, as in `logic/health.js:132-147`, at most 400 words a side, else whole texts.
- [ ] Box: context chip "Health", placeholder "Tell the Lead a rule, or ask why something keeps happening", with a quote "What should change, or what do you want to know?"; send 24; Shift+Enter breaks; Esc, or Backspace in an empty box, drops the quote. Sends `askLead` with `about.place: "health"`, `about.of`.
- [ ] Over it the last exchange: "You: …", the answer, "Lead is reading it" with `Dots`, "Open the Conversation", "Not delivered yet. It is sent when the Lead answers again."
- [ ] "Looking back": "7 finished tasks, made today at 10:15", Look Back Now (tooltip "It is also made after every ten finished tasks and when the goal is met"); times, table Size, Model, Tasks, Sent back, Cost ("$19.05+" from `atLeastUsd`), "Found too late: …" with names; "The Lead looked back at 7 finished tasks. It found nothing new to suggest."; a link "Earlier Look-Backs" to the Plan tab for what came back, limits hit, access asked.

### Motion

- [ ] Rules open with `Fold`. An accepted proposal travels to its rule. Your words leave the box; the answer is read in; a new proposal arrives first in the list with the tint, and the page scrolls to it only when the person is at the box.
- [ ] Reduced motion: nothing moves, at most an 80 ms fade. Typing, dragging, scrolling and resizing animate nothing. First render: nothing. Focus and clicks never wait.

## Tests you write

- [ ] `Rules.test.tsx`: groups at 5, search at 9, reword with keyboard, undo, remove and put back, a rule without a name.
- [ ] `words.test.ts`: nothing in common, equal, one word, code and addresses as one word.
- [ ] `TalkBox.test.tsx`: quote dropped by Backspace, send, waiting, not delivered.
- [ ] `e2e/factory-rules.spec.ts`: scenes `FactoryRules`, `FactoryRulesLight`, `FactoryManyRules`, `FactoryAsk`, `FactoryProposal`, `FactoryProposalLight`, `FactoryReword`, `MotionHealthAsk`; 900 px.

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
- `scratch/impl3/text/26.en.json` and `26.zh.json`: every NEW key, in both (for a plain English key the en value is the same text; Chinese in the words `zh.json` already uses: look them up).
- `scratch/impl3/text/26.rename.json`: `{ "old key": "new key" }` for keys that only change a placeholder or a full stop; it is applied in all languages.
- `scratch/impl3/text/26.remove.json`: `["key", …]` that nobody uses any more. Search the whole of `src/` first; if another package may still use it, say so in the report instead.
A stale or missing key fails `textCatalog.test.ts`.

**The factory feature** is a layer over the IDE: in a project without a factory nothing of what you build may be visible or cost anything, unless the brief says so.

## When you are done

Go through the checklist once more with the pictures open and tick each line honestly. Then write `factory/reports/26-health-rules.md`: files changed and new · checklist lines not done, and why · what the integrator must know (order, expected test changes, requests to other packages with file and exact change) · new host sentences · what could not be checked because nothing was run. Short.

## Extract: what the app has today, and the exact difference

Read in the code before the round. `F/` = `src/features/factory/`, `H/` or `host/` = `crates/ide-host/src/factory/`, `E/` or `fac/` = `crates/ide-factory/src/`; `M/`, `B/`, `P/` = `F/manage/`, `F/board/`, `F/place/`. "Decisions" or "open questions" in it are settled by the brief above.

### From inventory/factory.md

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

##### 1.6 "Looking back" (end of Health)

| Element | Status | Difference |
|---|---|---|
| Fact "7 finished tasks, made today at 10:15" | partial | `Retro.done`, `Retro.toMs`; page `M/Retro.tsx` in the Plan tab |
| **Look Back Now**, tooltip "It is also made after every ten finished tasks and when the goal is met" | partial | `retroMake` (`M/Retro.tsx:215`). The tooltip is true: `look_back` in `E/engine/goal.rs`, constant `LOOK_BACK` |
| Notice "The Lead looked back at 7 finished tasks. It found nothing new to suggest." | missing | |
| Time rows: Building, Testing, Waiting for a Tester, Waiting for you, Building again | partial | `Retro.time[].what` are English host strings: "Building", "Testing", "Waiting to be tried out", "Fixing returns", "Waiting for you" (`E/retro.rs` make), and rows of zero are left out |
| Table Size, Model, Tasks, Sent back, Cost | partial | `RetroModel.work` is a string "Large tasks". `costUsd` is null as soon as ONE task is unknown, so "$19.05+" cannot be shown |
| "Found too late: slow photos on #40, fixed by CRT-741" | partial | `Retro.foundLate[]` is a ready English sentence |
| Not drawn: what came back, limits hit, access asked, costs per task, earlier retrospectives | app has more | `M/Retro.tsx` |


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
- `e2e/motion.spec.ts` (package 14, on disk) relies on the placeholder text of your box under Health and on the button "Add the Check": read that spec and `factory/reports/14-motion-tokens.md`, and keep those exact words.

## Addendum from the orchestrator (binding): the frame (package 24) is written

Read `factory/reports/24-factory-frame.md` first: "For packages 25 to 29" and the exact lines it asks of your package. Export your `register…()` function under the exact name `src/features/factory/manage/activate.ts` already calls (read that file; do not edit it); it calls `registerSection(id, { render, count?, tip? })` from `./FactoryView`. `render` gets no props; the frame supplies scrolling, padding, width and gap, so add none of your own; after handling `part`, set it back to null. Use `PageHead`, `GridTable` from `./parts`, `SectionFoot` from `./FactoryView`, and `useSection`, `openSection`, `showSection`, `editNow`, `leaveEdit`, `change` from `./state`.
