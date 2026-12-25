# 24 factory-frame

Nothing was run: no type check, tests, formatter, lint or browser. The frame does not compile until 25 to 29 export their `register…` functions.

## Files
- New: `src/features/factory/manage/{sections.ts,FactoryView.tsx,FactoryView.module.css,FactoryView.test.tsx}`, `e2e/factory-sections.spec.ts`.
- Changed: `manage/{state.ts,activate.ts,ManageTab.tsx,parts.tsx,manage.module.css,Overlays.tsx}`, `board/{view.ts,workViews.ts,WorkBar.tsx,WorkBar.test.tsx,work.module.css}`.
- Not changed: `manage/search.ts`, `manage/TurnOff.tsx` (nothing in them had to change).
- Text: `24.en.json`, `24.zh.json` (4 keys), `24.remove.json` (2), `24.rename.json` (empty).

## For 25 to 29: how a section is built
```ts
// Your module exports this; manage/activate.ts calls it once.
export const registerLimits = () =>
  registerSection("limits", {
    render: () => <LimitsPage />,             // no props: read useFactory yourself
    count: (f) => ({ n: 1, tone: "warning" }), // or null; 0 is not drawn
    tip: (f) => "…",                          // translated; without it the tooltip is the section's name
  });
```
`activate.ts` imports exactly: `registerHealth` from `./Health` (25), `registerLimits` from `./Usage` (27), `registerTeam` from `./TeamPage` and `registerAccess` from `./AccessPage` (28), `registerEdits`, `registerVersions`, `registerSkills`, `registerSources` from `./Edits`, `./Versions`, `./Skills`, `./Sources` (29). `useSkills` stays exported from `./Skills`; `CleanupDialog` from `./Usage` and `RestoreDialog` from `./Versions`.

- From `./FactoryView`: `registerSection`, `SectionFoot`. `<SectionFoot>` puts its children under the scrolling page, always in sight (Health's talk box). Outside of the frame, as in a test, it draws them in place.
- From `./parts`: `PageHead`, `GridTable` (contract C18), and the older parts as before. A string for `title`, `fact`, `label` or in `head` is translated there. Each section draws its own `PageHead`: it is the page's only `h1`, takes focus with `.focus()`, and its title must be the section's name.
- `GridTable`: rows are yours, `<div role="row">` with one `role="cell"` per column. `data-end` on a cell, or on a `<span>` in `head`, sets it to the right. To give up columns, set `--columns` in your `className` in a container query and hide the cells with `[role="row"] > :nth-child(n)`.
- From `./state`: `useSection`, `openSection`, `showSection` (same, without opening the tab), `editNow`, `leaveEdit`, `change`.
- The frame gives the page its scroller, padding (8/16/16), width (1040) and gap (8). Bring none of these. An unnamed `@container (max-width: …)` measures the page.
- `part` and `of`: handle them in a `useEffect`, then set `useSection.setState({ part: null })`. If you do not, asking for the same part again does nothing.
- `editing` is `"limits"` or `"team"` while the fields are open. The frame ends it when another section opens.

## Not as the brief says
- "Read by another tool" and "out of reach" are not drawn in the frame. `BoardNotes` (`board/Notes.tsx`) already says both above the row of every view, so the frame would say them twice. The two old texts are in `24.remove.json`.
- `openWorkView("health")` opens Health; the tab itself goes back to the section it was left at. That needed a second argument, `"left"`.
- "What You Delegated to the Lead" and "Access the Lead Has Given" open their sections instead of dialogs. The action ids stay.
- Two hidden ids are new: `factory.manage.limits`, `factory.manage.health`.
- `factory.plan.retro` (`board/activate.ts`, not mine) is unchanged and still opens the Plan. Only `factory.manage.retro` opens Health with part `retro`.

- Name of `factory.setup.enable`: `ManageTab.tsx` now says "Make {project} a Factory" (32's `makeTitle`; "Make This Project a Factory" without a name), with a test. "Enable Factory" is left in 32's `setup/SetupTab.tsx:54` and `setup/Reading.tsx:173, 190`, so the key is not in `24.remove.json`; `setup/page/MakeFactory.tsx` (Settings) says "Make It a Factory".

## Requests to other packages
- 25: `healthDot` in `healthNumbers.ts` has no user now; remove it, its test and the text "The Lead has suggestions" if nothing else uses it.
- 27: `LimitsPopup.tsx:529` calls `openSection("usage", "days")`; it must be `openSection("limits", "days")`.
- 28: `Delegation.tsx:115, 264` call `showPopup("access")` and `showPopup("delegation")`, which no longer exist; use `openSection("access")` and `openSection("team")`. `DelegationDialog` and `AccessDialog` are drawn nowhere and can go.
- 29: `showWorkspaceOf` in `Versions.tsx` is not called any more; read part `"workspace"` and `of` (task number). In `manage.test.tsx`: line 556 is now `"health"` for an unknown name, 557 is `"health"` for `retro`, and the test at 121 needs `editInDialog("limits")` in place of `editNow("limits")`.
- 30: `Tools.tsx` can use `styles.long` and `styles.short` (they swap at 660) with an `aria-label` that has the words. The board's row no longer wraps at 640 unless the search is open, so until the short counters are in, a very narrow row can cut the tools. `e2e/factory-board.spec.ts:178-190` expects "Health" under More Pages: the tab is called Factory and never goes there, so use Browser.
- 32: `settingsPages.tsx:49` should call `editInDialog(what)`. `editNow` leaves Settings for the section when Settings is a dialog of the main window.
- 43: the e2e spec needs `Factory`, `FactoryBoard`, `FactoryFull` and `FactoryLimitsNarrow`, with 3 suggestions and the Lead's window open in `Factory`. The older scenes for delegation and access now show sections.

## For the integrator
- Order: merge the texts, then 25 to 29, then type check. Without the texts, `FactoryView.test.tsx` fails on the edits tooltip.
- `manage.module.css` lost `.tab`, `.columns`, `.content` and the padding of `.pane`. Classes that 25 to 29 stop using can go after them.
- `e2e/factory-health.spec.ts` opens the older scene `Health`; I did not go through what it expects.

## Host sentences
None new.

## Not checked
Types, tests, formatting, lint, knip. Nothing was seen on screen: both themes, the rail, the sliding marks, the page fade, focus after the search closes, and the row of the views below 700 px.
