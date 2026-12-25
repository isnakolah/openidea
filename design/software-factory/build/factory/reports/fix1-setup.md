# fix1-setup

`pnpm vitest run src/features/factory/setup`: 7 files, 144 tests, all pass. Before the last change (ticket keys) it also passed together with `everywhereModel.test.ts`, `everywhereFilters.test.ts` and `src/platform/actions.test.ts`. The app, the browser tests, the type check, lint and the formatter were not run, so layout, both themes and every changed `e2e/` test are unproven. The reading at 900 px and in both themes was done from the CSS, the scenes and the design pictures, not in a running window.

## Rows

- **B2, page half: closed.** `HostChoice.tsx`, its action, overlay, scene, CSS and the link in `Review.tsx` are gone. Whether the sandbox is on, and why not, now stands under "Runs on" in the review and as a row of "Left alone". Read Again no longer sends a machine. Tests: `hostText.test.tsx`, `plan.test.tsx`.
- **F2, page part: closed.** Go On and Try Again show a spinner, keep the focus and are `aria-disabled` while they wait; a second press does nothing, and `startSetup` lets one start run per project. After 0.6 s the head says "Waiting for the stopped reading to end". A refusal shows below the head and the button works again. An answer that comes after a switch to another project is dropped. Tests: three in `page.test.tsx`.
- **F3, page half: closed.** New `page/firstCommit.tsx`, used by the start page and the head of the plan. Without a repository or a commit the head says so and offers "Create a Repository and Continue" or "Make the First Commit and Continue" in place of Start, with "Choose Files…"; then it reads again. The project is looked at again when a reading ends, when the window gets the focus while Git is missing, and after a refused start. Tests: five in `page.test.tsx`. Scene `SetupPlanNoGit`, with a browser test.
- **F4: closed.** Head and "Left alone" name `.openidea/workflow.toml` when the start writes it. Tests: `page.test.tsx`, `plan.test.tsx`.
- **F5: closed.** New `page/enable.test.ts`; the `SetupFind` browser test now presses Enter and checks the start page.
- **F6: closed; no name changed.** "New Factory Project…" keeps its name everywhere. The search lowers a title for its length and for how late the word comes, so a project's name pushed "Make orders a Factory" below it, and nothing in the registry could say otherwise. A tie-break on equal scores would not have helped: the scores differ (551 and 572 for `orders`, more for longer names). Added instead: an optional `rank` on an action (`src/platform/actions.ts`, `matchActions` in `src/features/search/everywhere/model.ts`). It counts only among enabled actions of one category whose titles match in the same way; actions without it keep their order. `factory.setup.enable` has `rank: 1`. Tests: `everywhereModel.test.ts` (the search's own file, since the ordering is there), `enable.test.ts` with short and long project names; the browser test asserts the order.
- **F11: closed.** `started` is out of the store and the board scene. `SetupLook.kept` is out of `client.ts` (`noLook`), the sample and the tests; no reader is left in `src/` outside `bindings.ts`.
- **G13: closed.** "The review is saved."
- **T2: closed.** "on the server {name}", with a test. `{agent} is not installed` was only a doubled catalog key; the fragments keep `{name} is not installed`.
- **T3: closed.** "Initial commit" and "indeterminate" are constants now and are not translated.
- **R2: closed for `breathe`.** It is in `src/ui/motion` (`breathing`), with both reduced-motion rules.
- **"Open the Factory Review": closed.** It is "Open the Review" now, on only for a project from an idea that was not started. For an existing project the status item, the tab and the notice open Work. Test: `enable.test.ts`, `setup.test.tsx`.

## A ticket's key said once (from fix1-board)

Changed, all with the helpers of `shared/names.ts`:
- `MissingRunner.tsx`: the task link at the top. Test: `hostText.test.tsx`.
- `plan/PlanLead.tsx`: the tooltip of a card link in the Lead's words.
- `plan/CardPopover.tsx`: the popover's title, now the same as on its card (not in the board coder's list).
- `plan/planMenus.ts`: the rows of "Which card is the same work?" (not in the list). Tests for these three: `plan.test.tsx`.

The plan's cards needed nothing: they are drawn by the board's `Card`, which leaves the key out already. Notices and the menu's name ("… is off the board", "Actions for …") keep the full title, because no key stands beside it there.

## Fixed while reading as a user

Cut off:
- The head's sentence at 900 px and narrower goes on its own line and wraps; warnings and errors always do.
- The strip after the start wraps at narrow widths, and so do its read-only facts.
- Titles, rows and paths in the plan's popovers wrap.
- "Show the Files It Adds" shows the path below the common folder, not only the file name, and marks a file that exists already.

Said twice:
- The empty Planned column repeated the head. It now says "Nothing is planned."; what to do stands beside Start.
- With nothing to hand over, the head no longer says "Hand a card to the team"; it says to tell the Lead.

Not reachable by keyboard:
- Tooltips of the fact cells, of a Start that is off and of an Undo the Start that is off.
- Lists in the popovers that scroll.
- "Sign In…" was missing when the project names several trackers; it now asks which one.
- Stop, Start and Go On no longer drop the focus while they work.

## Design decisions

- Git comes first in the head, in the start page's words, so there is one name for one step.
- What is missing is shown as a warning over the plan; the plan stays readable below it.
- Go On says that it waits only once it is noticeable, so a normal Go On does not flicker.
- Long values in popovers wrap instead of having a tooltip.

## For the integrator

- Merge `text2/setup.{en,zh,rename,remove}.json`. Until then the new texts have no Chinese. `samples.remove.json` also lists `on {host}` and `{agent} is not installed`; that is the same removal.
- Run `pnpm gen:bindings` (`SetupLook` lost `kept`), then the formatter, type check, lint and knip.
- Browser tests to run: `factory.spec.ts`, `factory-setup.spec.ts`, `factory-setup-plan.spec.ts`.
- I also ran three test sets beyond my own folder, because I had changed files they cover: the sample tests and `webkitCompatibility.test.ts` pass. In `src/ui/motion/engine.test.ts`, "has the durations and curves of the design tokens" fails: it reads every token as undefined, although `tokens.css` has them. I changed neither file and did not look for the cause.
- The text catalog test still fails, on my texts until the merge and on others' (for example `factory.viewLabel` in `board/WorkBar.tsx:168`).

## For testers

- 900 px with the Lead open, Islands Light and Dark: head, strip, popovers, files dialog.
- Stop, then Go On at once, on a large project.
- A project without Git that was read before: the head offers the repository, then reads again, and Start comes back.
- Keyboard only: Tab through the facts, a Start that is off, a long popover list.

## For the translation table

No sentences beyond those in 07's report.

## For the docs

- `docs/en/guide/software-factory/decisions.mdx:99` names "Choose Where the Factory Lives…". The sandbox is now told under "Left alone", and under "Runs on" for a project from an idea.
- A project without a repository or a commit gets one from the head of the plan too.
