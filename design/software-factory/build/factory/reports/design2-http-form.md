# http-form: the editor's frame, the Form and the endpoints view

All paths are repository-relative, in a side checkout; `api/` is `src/features/http-client/api/`. Nothing is committed.

## Not done, or not known

- **Nobody has looked at it yet.** It was not run in the app and there are no screenshots. Layout, both themes, 900 px, a half-width split group and the phone layout are built for but unseen.
- Typecheck, lint, format, knip, build and e2e were not run (not mine to run). The code was only run through vitest, which does not check types: expect a few type and format fixes.
- The new and changed Playwright cases in `e2e/apiTesting.spec.ts` have never run.
- Dragging (steps, and endpoints from the Endpoints window) was carried over from the old page and adapted. It has no unit test.
- The boards `HttpFailedLight`, `HttpEndpointLight` and `HttpFileLight` were not opened. Light uses the same tokens as Dark.
- "Debug This Step" works only for files in the API folder, as before. For others the button is off and its tooltip says so.
- A step's title can only be changed in Source, as before.
- Before the first run, a variable that comes only from an environment file reads "no value yet, nothing sets it". The form doesn't read environment values. After a run the real value shows.

## Board by board

| Board | Built | Different, and why |
| --- | --- | --- |
| `HttpFlow` | Header, timing bar, steps opening in place, values with their source, checks, passed-on values, add field, answer panel with four tabs, Check This / Pass On | Each row also has a More button, so its menu is reachable without a right-click. Headers, Needs and Body Form/JSON stay in the open step: the board leaves them out, but they exist today. |
| `HttpFailed` | The failed step opens with what was expected and what came, the API's message, and Debug This Step, Open Handler, Ask Claude; header button is Rerun | "Rerun from Step N" is in the step's menu |
| `HttpEndpoint` | Requests it needs above it, marked "runs first"; Send | The sign-in line stands above the steps after a send. "Send Again When Code Changes" keeps its button in the header. |
| `HttpFile` | Run All, Make a Flow, "Add a request" field, Request Files in the Endpoints window | Make a Flow shows only with two or more requests |

## Before → after

### What Split offered
Split showed the form and the source together: side by side in proportion 3:2 for a flow with the source scrolled to the step, and form above source for an endpoint.
- Seeing the source of a step → **Show Source** in the step's menu: switches to Source and goes to that request.
- Editing either one → the Form/Source switch; both are the same text with one undo.
- Seeing both at once → gone, as decided.
- A saved `split` opens in Form (tested with the value the old version stored).

### Flow tab
| Before | After |
| --- | --- |
| Name, host, profile, Run/Stop | Header; under 860 px the host shrinks to its dot, address in the tooltip |
| Path button | Tooltip of the name |
| Save as Test…, Show Waterfall, Save the Profile in the Flow | More |
| Open as HTTP File | Source |
| Total ("Failed at step 2") | Header, with the step's name |
| Step list and a detail pane | Steps open in place |
| Drag to reorder by a grip; drop endpoints | Drag the row; dropping is the same |
| Add Step picker | The add field, which searches the same endpoints |
| Step menu, ⌥↑ ⌥↓, ⌫, ⌘Z, ⇧⌘Z | Same |
| Rerun from Step N button | Step menu |
| Checks, Add Check, Pass on with "used by" | In the open step; a check or value is edited after a click |
| Covers | Closed section at the foot |
| Renamed-route and missing-route banners, learned rule, Claude's answers | Same, in the steps |
| Failed run selects the failed step | Opens it |

### Endpoint tab
| Before | After |
| --- | --- |
| URL field in the bar | Request field of the open step |
| Open Handler, host, profile, Send/Stop | Header |
| Questions before sending, Start and Send, Set Up Sign-In, Use an Existing… | Answer panel |
| Notes on values taken from a list | Open step |
| "Done first" / "Your request" | Steps marked "runs first", and its own; each opens its own answer |
| Send Again When Code Changes, with history | Header button, strip and history |
| Add as Check | Check This |
| Save as Flow | More, and the answer's head |
| Key hint | Beside Send while nothing was sent |

### Answer
Response: body, checks, schema match, values used, sign-in, headers, error with stack frames. Data: saved rows, Open in Database, Ask Claude per row. SQL and Log as before. Find, copy, Ask Claude and the difference since the last code change stay. `AgentEditor` still uses the old wide layout.

### Strip above `.http` text
Run All and Stop → header. Environment → header button when the file has any, always under More with source, reload and add. cURL → More and the step's menu.

### Changed behaviour
- **Enter on a step opens it**; it used to run it. ⌘Enter runs the open step, or everything when none is open.
- A flow opens in a file tab, so an old flow tab is not a separate kind any more.
- No action id was changed by me.

## Files

New in `api/`: `view.ts`, `values.ts`, `failure.ts`, `jsonLines.ts` (each with a test), `typed.ts`, `requestFiles.ts`.
New in `api/ui/`: `HttpEditor.tsx`, `EditorFrame.tsx`, `StepList.tsx`, `StepCard.tsx`, `AnswerPanel.tsx`, `AddStep.tsx`, `JsonView.tsx`, `Values.tsx`, `RequestFilesSection.tsx`, `stepsDoc.ts`, `useSteps.ts`, `testEditor.tsx` (test helper), `Editor.module.css`, `JsonView.module.css`, `Values.module.css`, and tests `HttpEditor`, `RequestEditor`, `RequestFiles`.
Rewritten: `api/ui/RequestEditor.tsx` (still exports `useDraft`).
Changed: `ResultView.tsx`, `RequestForm.tsx`, `FieldRow.tsx`, `ChecksEditor.tsx`, `Form.module.css`, `Parts.module.css`, `endpointsWindow/EndpointsView.tsx`, tests `ui`, `asking`, `troubles`, `upkeep`, and `e2e/apiTesting.spec.ts`.
Deleted: `FlowEditor.tsx`, `Flow.module.css`.
`FlowsSection.tsx` and `Parts.tsx` needed no change.

## Tests

Last run: `api/ui`, my four module tests and `endpointsWindow`: **20 files, 218 passed, 0 failed**. That includes tests of the Source coder in `api/ui`. `HttpEditor.test.tsx` uses the real `httpDoc`/`httpEdit` with a real text editor, not mocks, so Check This, Pass On and undo are tested down to the text.

Old specs that need new expectations (not run, not changed): `e2e/httpEnvSource.spec.ts` (used the strip and the visible text), `e2e/httpJsonValidation.spec.ts` (expects the text editor visible at once; switch to Source first), and possibly `e2e/httpHighlight.spec.ts`.

## Rust
No change needed. The failure text for a missing variable is read from the runner's message `unresolved variable(s): …`; if that wording changes, `failure.ts` falls back to a general sentence.

## Steps for a tester
1. Open a flow from Endpoints. It opens in Form with one step open. Arrows, Enter and Esc move, open and close.
2. Run. Values replace the names; hover one to see its step.
3. Click a value in Response, then Check This. See it in Checks, press Undo. Repeat with Pass On.
4. Make a step fail. It opens and says why; try its three buttons.
5. Type `/`, then a known path, then a sentence in the add field. The sentence gives a proposal that is only added with Add.
6. Open a plain `.http` file with two requests from Request Files; press Make a Flow.
7. Open an endpoint that needs another; the needed one is marked "runs first".
8. Put `< {%` without an end above a request line in Source: Form is off and a line says why.
9. At 900 px and in a half-width split, in both themes: nothing cut off, the answer moves below when narrow.
10. With the old setting on Split, start the new version: Form opens.

## Facts for the docs
`docs/en/guide/api-testing.mdx` and `http-client.mdx` (and `zh`): Form and Source instead of three views; `.http` files open in Form when they can be read; the choice is kept per file; Request Files; Make a Flow; adding by typing; Check This and Pass On; Enter opens a step.

## For others
- Source coder: the title `API Editor` in `api/activate.ts` and the texts of `api/source/`, `httpFile.ts` and `httpEdit.ts` have no catalog entry from me.

## For the integrator
- Texts: `text4/http-form.{en,zh,rename,remove}.json`. "Failed at {title}" uses the existing entry "Failed at {time}", whose Chinese suits both.
- Run typecheck and format first, then `e2e/apiTesting.spec.ts`.
