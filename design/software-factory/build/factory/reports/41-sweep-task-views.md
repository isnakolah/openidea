# 41 sweep-task-views

Nothing was run: no build, type check, test, lint or format.

## Changed files

All in `src/features/factory/task/` unless a path is given.

- CSS, `--border` → `--border-content`: `ReviewPage`, `checks`, `Flows`, `UsagePage` (`.module.css`). `proof.module.css` had none. `checks.module.css` also has `.state` in place of `.row > svg`.
- Names instead of `#52`: `checksActions.ts`, `flowActions.ts`, `usageActions.ts`, `CoveragePane.tsx` (name of the coverage suite), `RowPane.tsx`, `TestsTree.tsx`, `ReviewPage.tsx` (the problem), `ReviewAside.tsx` (the note of the worktree).
- `ReviewPage.tsx`: "Open on the Pull Request". `review.ts`: hourglass. `UsagePage.tsx`: Limits opens the limits popup at the link. `usageWords.ts`: uses `ROLE_WORDS` of `standing.ts`, so the Committer has its word.
- `TestsTree.tsx`, `RowPane.tsx`, `ChecksPage.tsx`: the drawn check.
- `ChangesPage.tsx` (package 34's file, by addendum 5): tries and unfinished work take both folders from `useTops`.
- Tests: `ReviewPage`, `checks`, `UsagePage`, `changes` (`.test.tsx`), `review`, `usage` (`.test.ts`); `e2e/factory-{review,checks,flows,usage}.spec.ts`.

Not changed because nothing in them was wrong: `FlowsPage.tsx`, the Proof files, `ReviewTalk`, `ReviewThreads`, `ReviewBox`, `ReviewFindings`, `FlowsPage.test.tsx`, `e2e/unifiedDiffGutter.spec.ts` (it names no task). `e2e/factory-changes.spec.ts` already had the new placeholder.

## Expectations changed on purpose

- "Post and Resolve" is now in the menu "More for This Reply" (package 22). Unit and e2e tests go through the menu.
- "More for This Comment" → "More About This Comment".
- Four notice texts have a full stop (C17), and `#52` became `CRT-733`.
- `UsagePage.test.tsx`: Limits runs `factory.limits.open` with the link as `anchor`, and the link has the focus, which the popup gives back.
- New tests: the hourglass, the Committer's name, the problem and the coverage suite by name, the sign of a check that passes, a project below its repository (a try, and unfinished work).

## Differs from the brief or the canvas

1. **Hourglass.** The brief wants it for a reviewer who has not voted. The canvas (`review.mjs`, `logic/review.js`) has it for "Waiting for the author" and a dash for "No vote yet". The canvas was followed.
2. **Limits.** The brief names the section; the canvas opens the popup. The canvas was followed (corrected by the orchestrator). In the popup, "By Day and Task" and "Change…" lead to the section.
3. **Drawn check.** It is drawn when a check without a test run turns to passed on the open page. When a new test run arrives, the list is replaced by a spinner while the run is read and then appears as new, so nothing is drawn there. The sign also changes with the same motion when a passed check stops being passed (after Rerun).
4. Steps of a flow have no motion: they are not checks of the task.

## For the integrator

- `41.rename.json` keeps the translations of the other languages. The four texts that now end with a full stop still lack "。" in `zh.json`; add it by hand after the merge ("Off for…", "On again for…", "The Tester runs…", "The trace is copied…").
- `41.remove.json`: "Open in Azure DevOps" was used only by `ReviewPage.tsx`. "Open on the Pull Request" is in fragments 18 and 22.
- `src/bindings.ts` has no `committer` in `Role` yet. `usage.test.ts` and `standing.ts` need `pnpm gen:bindings` first.
- `oxfmt` will reflow some lines.

## For package 27: the limits popup at an anchor

`factory.limits.open` takes no anchor: the popup always opens at the ring. `UsagePage.tsx` already passes `{ anchor: <the link> }`. Until this is in, the link opens the popup at the ring. One line is not enough; in `src/features/factory/manage/`:

`state.ts`: in `ManageState`, after `popup`, and in the initial state after `popup: null`; then `showPopup`:
```ts
  /** What the limits popup stands at; the ring in the status bar without it. */
  anchor: Element | null;
```
```ts
  anchor: null,
```
```ts
export const showPopup = (popup: ManageState["popup"], anchor: Element | null = null) =>
  useManage.setState({ popup, anchor });
```
`activate.ts`, `run` of `factory.limits.open`:
```ts
        // `{ anchor? }`: the element the popup opens at. Asked again from there, it closes.
        run: ({ arg }) => {
          const given = field(arg, "anchor");
          const anchor = given instanceof Element ? given : null;
          const { popup, anchor: at } = useManage.getState();
          showPopup(anchor && popup === "limits" && at === anchor ? null : "limits", anchor);
        },
```
`LimitsPopup.tsx` (import `useManage` from `./state`): in `leave`, replace the first line; in `LimitsPopup`, replace the `anchor` state; on `<Popup>`, replace `placement` and `style`:
```tsx
  const { anchor } = useManage.getState();
  (anchor instanceof HTMLElement ? anchor : limitsRing.current)?.focus({ preventScroll: true });
```
```tsx
  const [from] = useState(() => useManage.getState().anchor);
  const [anchor] = useState<PopupAnchor>(
    () => from ?? limitsRing.current ?? { x: window.innerWidth, y: window.innerHeight - 28 },
  );
```
```tsx
      placement={from ? "bottom-end" : "top-end"}
      style={from ? undefined : { left: "auto", right: 8 }}
```

## For package 34 and the host: secrets in whole-file views

`factory_candidate_diff` masks the patch (`secrets::mask_diff`), and the pages show that patch as it comes. But in the diff viewer the two sides are read as whole files: a try through `vcs_file_at`, unfinished work through `fs_read_text` (`readNow` in `ChangesPage.tsx`). Those are not masked, so a secret in a changed file can be read there. The code of a failed test (`findFile` in `checksModel.ts`) and the Coverage pane also read files directly. This was so before; it was not changed, because the masked text of whole files has to come from the host. `SheetChanges` already handles files known to hold a secret.

## Previous version's projects

No newly stored field is read here without a fallback that I know of. `reports/46-migration.md` did not exist when this was written; whoever finishes 46 must check it for requests to 41.

## New host sentences

None.

## Check first

- The drawn check in the real app, and with reduced motion; both themes; 1440, 1100 and 900 px.
- A project below its repository, in the real app: a try, "Open in the Diff Editor", unfinished work.
- The alignment of the state icons in the list and the head of Checks: they are in a `span` now.
- The Limits link on the Usage page: where the popup stands in a low and a narrow window, a second press closes it, Escape gives the focus back to the link.
