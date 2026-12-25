# Package 14: motion-tokens

Build the motion parts every page uses, once, so that no feature writes its own animation, and bring the new tokens and the changed sentences into the design system.

Repository: the repository (branch `dogfood`, the working tree as it is). The whole plan: `factory/PLAN.md` (you do not need it to start). Everything below is all you need.

## Your files

Existing files you own:
- `src/ui/index.ts`
- `src/styles/tokens.css`
- `src/styles/global.css`
- `DESIGN.md`
- `src/platform/motion.ts`
- `playwright.config.ts`

New files:
- `src/ui/motion/index.ts`
- `src/ui/motion/names.ts`
- `src/ui/motion/engine.ts`
- `src/ui/motion/MotionGroup.tsx`
- `src/ui/motion/Fold.tsx`
- `src/ui/motion/CountText.tsx`
- `src/ui/motion/Dots.tsx`
- `src/ui/motion/useLeave.ts`
- `src/ui/motion/motion.module.css`
- `src/ui/motion/motion.test.tsx`
- `src/ui/motion/engine.test.ts`
- `e2e/motion.spec.ts`

Nobody else writes in these.

## Not yours, and limits

- `src/ui/phoneMotion.ts` uses View Transitions behind a feature check: leave it.
- `plugins/themes.md` is generated (`pnpm gen:theme-docs`): the integrator does it.

## What it must look like and do

Pictures (under `scratch/shots2/`; look at every one before you write):
- **MotionSheet**: `motion/MotionSheet.png` · `all/all-MotionSheet.png`
- **MotionSheetLight**: `motion/MotionSheetLight.png` · `all/all-MotionSheetLight.png`

Canvas sources (under `scratch/wb2/`; exact words, sizes, colours, behaviour):
- logic/motion.js (all of it: the behaviour; NOT its way of patching the page)
- src/motion.mjs, boards-motion.mjs (the sheet: each row at rest and moving)
- src/css.mjs (search `mo`)
- `src/css.mjs`: colours and breakpoints; `boards-*.mjs`: the state each board starts in

## Checklist

- [ ] `engine.ts` without React: `measure(root)` of every `[data-mo]` (rect, list, page, kind, value, clip of its scroller), `play(before, after)`: moves by FLIP (`transform`), arrivals by kind, leavers as a clone in one fixed layer (`pointer-events: none`, `aria-hidden`, ids removed, no focusable inside), travel between lists 280 ms above everything, drift 48 px + fade over 700 px or out of sight, `from`/`to` anchors, an interrupted move goes on from where it is.
- [ ] `MotionGroup`: a class component with `getSnapshotBeforeUpdate` / `componentDidUpdate`; compares only when `when` changed; `page` changed → fades as a whole and nothing inside moves; nothing on mount; nothing while the last input was typing, dragging, scrolling or resizing.
- [ ] `say`: name at once, then lines in reading order within 440 ms (the lines through `Range.getClientRects`, no text split), chips and buttons after.
- [ ] `Fold`: from the measured height to 0 and back, `overflow: clip` only while it runs, content that changes while open is not animated; `CountText` keeps its width steady (tabular numbers) and gives only the new value to screen readers; `Dots`: three dots, 1.2 s, still when calm, `aria-hidden`.
- [ ] `calm()`: `data-reduce-motion` of the root or the media query (`src/platform/motion.ts`), or no `Element.prototype.animate`. Then only opacity up to 80 ms.
- [ ] Works in WebKit from Safari 15.4: `element.animate`, `clip-path: inset()`, `ResizeObserver`. Not used: View Transitions, `@starting-style`, `linear()`, `animation-timeline`, `interpolate-size`. Transforms are removed when they end (no blurred text, no broken `position: fixed` inside).
- [ ] Under 4 ms of work for 200 named things on one change; measuring reads all first and writes after.
- [ ] `tokens.css`: `--border-content` beside `--border` in every theme block as given (light, dark, high contrast, `[data-color-theme]` mix 70 % of `--palette-border` with `--palette-muted`, `[data-plugin-theme]` = `var(--border)`), `--dur-move`, `--dur-read`, `--dur-trace`, `--ease-leave`. `global.css`: the reduced-motion rule covers the new parts.
- [ ] `DESIGN.md`: line 148 "And it has no eye-catching animation." → "And nothing moves only to be noticed: motion shows where a thing came from or where it went." · line 260 add "; what appears may fade in over at most 80ms" · line 315 → "**Do** use motion to show a change: 80ms for hover and for what leaves, 140ms for menus and values, 220ms for what makes room, 280ms (`--dur-move`) for a thing that travels, at most 440ms (`--dur-read`) for an answer. A new arrival may keep a tint that fades over 600ms (`--dur-trace`). Under reduced motion nothing moves; fades take at most 80ms." · line 323 "no state transition over 220ms" → "nothing that makes the person wait to click or type", and "an agent writing" among the allowed loops · name `--border-content` where the borders are described · a short paragraph on the parts of `src/ui/motion`. Find the sentences by their words; the numbers may have moved.

### Motion

- [ ] This package is the motion. Every kind of the sheet works in both themes.
- [ ] Reduced motion: nothing moves, at most an 80 ms fade. Typing, dragging, scrolling and resizing animate nothing. First render: nothing. Focus and clicks never wait.

## Tests you write

- [ ] `engine.test.ts` with faked rects: move, travel between lists, too far, leave, interrupted, scroll in between counted out.
- [ ] `motion.test.tsx`: no animation on mount; without `animate` (jsdom) everything is simply there; leavers are gone from the accessibility tree at once; focus stays on a moved element.
- [ ] `playwright.config.ts`: add `motion.spec.ts` to the `testMatch` of the `webkit` project, nothing else, so it runs in Chromium and in WebKit.
- [ ] `e2e/motion.spec.ts`: with reduced motion emulated no transform is ever set; without it a card that changes lists ends where it should and the layer is empty afterwards; typing in a box moves nothing. Uses scene `MotionBoard`, `MotionHealth`.

Vitest beside the code (style of the neighbouring `*.test.tsx`). Playwright: open `/?factory=<Scene>`, wait for `html[data-factory-scene=open]`, collect page errors as `e2e/factory-changes.spec.ts` does. Scenes have the names of the artboards; 42 and 43 write them (run scenes: 37). Never weaken an expectation just because it is in the way: change it only when the behaviour changed on purpose, and say so.

## Good to know

- Six other packages call these names while you write them. Do not rename.

## Contracts

The types come from `src/bindings.ts` once the integrator has generated it (import them from `@/platform/ipc` as the code around does). Command results go through `call` as usual; factory commands through `factoryClient()` (15). Fields that are *gained* are optional: read them with a default.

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
- `scratch/impl3/text/14.en.json` and `14.zh.json`: every NEW key, in both (for a plain English key the en value is the same text; Chinese in the words `zh.json` already uses: look them up).
- `scratch/impl3/text/14.rename.json`: `{ "old key": "new key" }` for keys that only change a placeholder or a full stop; it is applied in all languages.
- `scratch/impl3/text/14.remove.json`: `["key", …]` that nobody uses any more. Search the whole of `src/` first; if another package may still use it, say so in the report instead.
A stale or missing key fails `textCatalog.test.ts`.

**The factory feature** is a layer over the IDE: in a project without a factory nothing of what you build may be visible or cost anything, unless the brief says so.

## When you are done

Go through the checklist once more with the pictures open and tick each line honestly. Then write `factory/reports/14-motion-tokens.md`: files changed and new · checklist lines not done, and why · what the integrator must know (order, expected test changes, requests to other packages with file and exact change) · new host sentences · what could not be checked because nothing was run. Short.

## Extract: what the app has today, and the exact difference

Read in the code before the round. `F/` = `src/features/factory/`, `H/` or `host/` = `crates/ide-host/src/factory/`, `E/` or `fac/` = `crates/ide-factory/src/`; `M/`, `B/`, `P/` = `F/manage/`, `F/board/`, `F/place/`. "Decisions" or "open questions" in it are settled by the brief above.

### From inventory/shared.md

#### C. Borders

| Token (`styles/tokens.css`) | Dark | Light | High contrast | `data-color-theme` (Solarized) |
|---|---|---|---|---|
| `--border` :102, :724, :1113, :1510 | #26282c | #e9eaee | #45474d | `--palette-border` |
| `--border-popup` :103, :725, :1114, :1519 | #33353b | #d1d3d9 | #55585f | `--palette-border` |
| `--border-strong` :104, :726, :1115, :1521 | #40434a | #d1d3d9 | #6f737a | `--palette-muted` |
| **canvas line** | **#33353b** | **#dddfe4** | - | - |
| canvas edge | #40434a | #d1d3d9 | - | - |

- Edge = `--border-strong` in both themes already (90 uses in factory CSS). Nothing to do.
- No token has light #dddfe4. `--border-popup` matches only in dark.
- `--border` cannot change: 972 uses across the IDE.
- **Proposal: a new token `--border-content`**, next to `--border`:
  - `:root` / dark `#33353b`; light `#dddfe4`; high contrast `#55585f`
  - `:root[data-color-theme]`: `color-mix(in srgb, var(--palette-border) 70%, var(--palette-muted))` (my value, look at it in both Solarized themes)
  - `:root[data-plugin-theme]` (`tokens.css:1779`, the block for derived tokens): `var(--border)`. Without it an imported theme keeps our grey line. An importer that sets `--border` then stays consistent
  - optionally `"--border-content": ["Borders.color"]` in `features/plugins/intellijTheme.ts:42`; not needed with the line above
- Then `pnpm gen:theme-docs` rewrites `plugins/themes.md` (`scripts/theme/theme.test.ts` fails otherwise). `docs/en|zh/plugins/guides/themes.mdx` need no line. `DESIGN.md` should name the new token.

##### Factory rules to switch from `--border` (135 uses in 36 files)

- **board/BrowserView**: 18 `.bar`; 145, 309 `.beside`; 169 `.steps li`
- **board/board**: 35 `.space`; 110 `.lane`; 223 `.rail`
- **board/card**: 9 `.card`
- **board/lead**: 54 `.plan`; 98 `.planFacts`; 248 `.facts > li`; 330 `.events`
- **board/plan**: 58 `.scroll`; 106 `.met`; 197 `.rows`; 201 `.rows > li`; 277 `.change`; 286 `.apart`
- **board/quit** 48 `.notes`; **board/resume** 76 `.tasks td`; **board/team** 208 `.events > li`; **board/work** 15 `.bar`
- **board/standup**: 208 `.rule`; 223 `.item + .item`; 421 `.dock`
- **design/Book** 138 `.detail`; **design/Design** 30 `.bar`, 83 `.list`, 208 `.narrow .group + .group`; **design/Versions** 17 header, 66 footer
- **design/WorkDesign**: 59, 636 `.list`; 137 `.head`; 410 `.change`; 511 `.notes li`
- **manage/Health**: 151 `.tiles > div`; 249 `.rows`; 254 `.rows > li + li`; 412, 425, 518 `.evidence`
- **manage/manage**: 26, 898 `.columns > nav`; 250 `.rows > li + li`; 292 `.box`; 327 `.table td`; 549 `.filters`; 570 `.hits`; 649 `.preview > header`; 673 `.memoryFoot`; 871 `.record > li + li`; 919 `.exchange > button`
- **place/place** 89, 129 `.tile` header, footer; **place/worktreeBar** 8 `.bar`
- **setup/setup**: 71 `.foot`; 138 `.section > header`; 174 `.rows > li + li`; 272 `.found`; 280 `.list`; 567 `.limit`; 598 `.table td`; 766 `.assume + .assume`; 847 `.box`; 875 `.band`
- **shared/CommentCard**: 6 `.card`; 24 `.header`; 193 `.footer`
- **shared/Message**: 124 `.event::before/::after`; 290 `.thumb`; 660 `.saySoft`
- **shared/MessageText**: 118 `hr`; 219 `.table td`; 307 `.written pre`; **shared/WriteBox** 160 `.chips > li`
- **task/Brought**: 82 `.diff, .run`; 155 `.code`; 250 `.fact`; **task/JiraText**: 5, 69, 84
- **task/Flows**: 21 `.toolbar`; 54 `.notice`; 78, 527 `.side`; 209 `.covered`; 330 `.checks li`; 385 `.code`
- **task/Properties**: 10, 161 `.properties`; 24 `dl + dl`; **task/TaskHeader**: 9 `.header`; 88 `.tree`
- **task/ReviewPage**: 53 `.head`; 98 `.tree`; 154 `.ticket`; 199 `.problem`; 235 `.box`; 251 `.finding + .finding`; 362 `.own`; 377 `.send, .done`; 475, 480, 683 `.aside`
- **task/TicketPage**: 43 `.head`; 128, 149 `.aside`; 198 `.banner`; 256 `pre`; 272 `th, td`; 292 `.rows > li`; 340 `.nothing`
- **task/UsagePage**: 128 `.tile`; 183 `.box`; 492 `.turns`; 641 `tbody tr`; 647, 652 `.trace`
- **task/changes**: 15 `.about`; 135 `.card[data-source="pullRequest"]`; 148 `.head`; **task/checkList**: 34, 38 `.list`; **task/task**: 321 `.fileBody`; 471 `.linkLog li`
- **task/checks**: 30 `.toolbar`; 106 `.list`; 358 `.code`; 418 `.proof`; 451 `.columns`; 500 `.unmeasured`; 570 `.list, .table`
- **sample/kindsTwo**: 63, 95 (fixture page, leave or switch)

A plain replace of `var(--border)` by `var(--border-content)` under `F/**/*.css` does all of it. `var(--border-…)` names are not matched because of the closing bracket. Lines that `src/ui` primitives draw on these pages (inputs, buttons, tables) keep the IDE's tokens.

---


