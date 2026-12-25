# 14 motion-tokens

**Nothing was run.** No type check, test, formatter, browser or timing. Everything below is written and re-read only.

## Files
- Changed: `src/ui/index.ts`, `src/styles/tokens.css`, `src/styles/global.css` (comment only), `DESIGN.md`, `playwright.config.ts` (`motion.spec.ts` in `webkit`).
- `src/platform/motion.ts`: read, no change needed.
- New: all twelve files of the brief, and two more in the same folder: `src/ui/motion/ghost.ts` (the copies and their layer) and `src/ui/motion/quiet.ts` (typing, dragging, scrolling, resizing).
- Texts: none, so no `text/14.*` files.

## Different from the brief
- `say` uses `clip-path: polygon()`, not `inset()`: a line drawn from left to right under finished lines has a corner `inset()` cannot make. Try it in WebKit first.
- The tint is an inset `box-shadow`, not `::after` with opacity: a feature's own `::after` and `position` stay free.
- Under calm a leaving thing is gone at once; only arrivals and pages fade (80 ms).
- Under 4 ms for 200 things is NOT measured. `e2e/motion.spec.ts` only guards 16 ms (best of 10), so slow CI does not fail it.
- The sheet itself (`MotionSheet`) is not a page of the app; its kinds are the parts here. Progress bars and turning chevrons have no part in C14: features use `transition: transform var(--dur-slow) var(--ease)`.
- A side window leaves without the 4 px frame-coloured ring of the canvas.
- When a page changes, the new one fades in; the old one is not copied.

## Integrator
1. `crates/ide-host/src/bin/openidea-plugin/theme-template/themes/harbor-night.theme.json`: after `"--border": "#1f252e",` add `"--border-content": "#2a333f",`. Without it `scripts/theme/theme.test.ts` fails. Then `pnpm gen:theme-docs`.
2. **Tests of other packages can see a thing twice for up to 280 ms**: a leaving or travelling copy is in the DOM, last in `body`, `aria-hidden`. `getByRole` ignores it; `getByText` and CSS locators do not. Copies lose ids, `data-testid`, `data-card`, `data-lane`, `data-toolwindow` and the other hooks in `HOOKS` (`ghost.ts`). Safest: `reducedMotion: "reduce"` for the other `factory-*.spec.ts`; then there are no copies. `motion.spec.ts` must keep motion on.
3. `e2e/motion.spec.ts` needs scenes `MotionBoard` (42) and `MotionHealth` (43), the button names "Add It" and "Add the Check", `[data-card]` in `[data-lane]`, and the placeholder of 26's box.
4. Run `oxfmt` on the new files.

## For packages that use it
- `mo(name)` without a kind only moves. With a kind it also leaves by that kind; `out: "none"` stops that.
- `list` may stand on the thing or on a box around it.
- `value`: figures count, a sign without words (an svg) is drawn from left to right, other words change over.
- An empty element (the mark of a chosen tab) also fits its width while it slides.
- `from` a text field works only for words that were in it, once.
- Optional attributes inside a thing: `data-mo-words`, `data-mo-read`, `data-mo-late`. Without them the engine guesses.
- `Fold` puts `className` on an inner element, so padding closes too. Pass the children also while `open` is false. Closed, it renders nothing.
- `useLeave` only keeps the thing mounted; its own style does the fade.
- An array in `when` is compared item by item.

## To look at
- `--border-content` in both Solarized themes and Atom One.
- `say`, long lists and the board in the desktop app (WebKit).
- Cards in the layer: `:nth-child` and sibling rules beyond the direct neighbours do not reach a copy.
