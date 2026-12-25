# Contract: file model and Source side of the API editor (http-source → http-form)

Owner: http-source. Form coder: append under "From the form coder"; I answer there.
All paths are below `src/features/http-client/api/`.

## 0. The frame is a *text editor wrapper*, not a tab kind of its own

The IDE already has the mechanism Markdown and SVG use: `registerTextEditorWrapper` (`@/workbench/contributions`). A `.http` / `.rest` file opens in the ordinary **file tab**; the wrapper draws around the real text editor (`children`) and hides it with CSS in Form. So Source *is* the IDE's own editor: undo, save, Find, Vim, change marks, blame, breadcrumbs, agents reading the unsaved buffer all work, and there is one copy of the text.

You write: `ui/HttpEditor.tsx`
```ts
export function HttpEditor({ path, tabId, children }: { path: string; tabId: string; children: ReactNode }): ReactNode
```
- Render `children` **always** (it is the Source view); in Form hide it with CSS (`display: none` on its box is fine), never unmount it.
- `children` is only the text. Header, Form/Source switch, answer panel and splitter are yours.
- It also is the page of a flow: `isFlow = doc.model.title !== null || the file is in useApi().flows`.

I write the registration (`api/activate.ts`, wrapper id `http.requests`, `/\.(?:http|rest)$/i`), and I change `openFlow(path, {step, view})` in `open.ts` to open that file tab. `openFlow` keeps its signature; `view` accepts `"form" | "source"`, and arrives in `useAskedView` (`open.ts`, `{ byPath: Record<path, View> }`): read it when it changes, apply it, then call `tookView(path)`. `FLOW_KIND` and `FlowEditor.tsx` have no users after that: **you delete `FlowEditor.tsx`** once `HttpEditor` replaces it; I remove the `FLOW_KIND` registration.

Endpoints (`REQUEST_KIND`) have no file: your page keeps the draft text (`useDrafts`) and uses `HttpSource` (section 5) for its Source.

## 1. Types — `httpFile.ts`

```ts
/** UTF-16 offsets in the text, `to` exclusive. */
interface Span { from: number; to: number }
interface TextEdit { from: number; to: number; insert: string }   // same shape as a CodeMirror ChangeSpec

interface HttpFile {
  text: string;
  eol: "\n" | "\r\n";
  title: string | null;          // `# @flow …`: null means a plain request file
  as: string | null;             // `# @as` above the first `###`
  head: string;                  // as in Flow
  steps: HttpStep[];             // the requests, in order
  runs: RunLine[];               // `run other.http` / `run #name` lines
  variables: FileVariable[];     // `@name = value`
  problems: HttpProblem[];
}

interface HttpStep extends FlowStep {   // everything FlowStep has, so form.ts, needs.ts, good.ts… take it as it is
  request: number;     // the index the BACKEND counts with (`run` lines count too). Use it for `only`, `from`, HttpRunStep.request
  span: Span;          // the whole step, from its `###` to the next one
  requestSpan: Span;   // the request line (without its line break)
  checks: HttpCheck[]; passes: HttpPass[];
  sets: { name: string; line: number }[];             // every variable its scripts set, also those the form can't show
  uses: { name: string; line: number; span: Span }[]; // every {{name}}, in order, dynamic ones ($uuid) left out
  after: string[];     // `>> file`, `<> file`, `> handler.js` lines (they are NOT in `body`)
  carries: string[];   // lines and script text the form does not show: comments, `< {% … %}`, `script`, `after`
}
interface HttpCheck extends Check { name: string /* the client.test name as written */; line: number; span: Span }
interface HttpPass extends PassOn { line: number; span: Span }
interface RunLine { request: number; target: string; line: number; span: Span }
interface FileVariable { name: string; value: string; line: number; span: Span }
interface HttpProblem {
  span: Span; line: number;
  message: string;               // translated already
  /** The backend refuses the whole file: the form can't be shown. */
  blocks: boolean;
}

parseHttp(text: string): HttpFile                      // never throws
formProblem(file: HttpFile): HttpProblem | null        // null: show the form. Else show Source, with `message` as the quiet line and `line` (0-based)
```
`parseFlow(text)` in `flowFile.ts` stays and returns the same steps.

## 2. Changing ONE thing — `httpEdit.ts`

Pure. Each returns the smallest edits, in order, not overlapping, against `file.text`; `[]` when nothing changes; **`null` when it cannot be written in this format** (then keep what was typed in the field and show `whyNot`).

```ts
type Edits = TextEdit[] | null;
applyEdits(text: string, edits: TextEdit[]): string
stepAt(file, offset): number                 // step index at an offset, -1 above the first

/** The general one: whatever differs between `file.steps[at]` and `next` is written, the rest stays. */
changeStep(file, at, next: FlowStep): Edits
```
**You can keep `set({ ...step, … })` everywhere:** `changeStep` compares field by field (title, id, needs, as, method, url, each header, body, each check, each passed value). `setField(...)` from `form.ts` composes with it. `script`, `preamble`, `after`, `carries` are never written.

Shorthands on top of it:
```ts
setMethod(file, at, method)   setUrl(file, at, url)
setHeader(file, at, name, value | null)      // null removes; adds when missing
setBody(file, at, body)
addCheck(file, at, check: Check)   removeCheck(file, at, index)
addPass(file, at, pass: PassOn)    removePass(file, at, index)
addStep(file, step: FlowStep, after?: number)   // after step `after`; at the end without it; -1: before the first
removeStep(file, at)   moveStepTo(file, from, to)
makeFlow(file, title)                        // "Make a Flow": `# @flow Title` on top; nothing else moves
setFlow(file, { title?: string | null, as?: string | null })
whyNot(next: Pick<FlowStep, "title" | "url" | "headers" | "body">): string | null  // the sentence for a `null`
```
What gives `null`: a body with a line that starts a new request (`###`) or is read as a directive (`> `, `< {%`, `>>`, `<>`; a `< file` line is allowed: it is a body from a file), a header name that is empty or has a space or colon, an empty URL.

## 3. The live document — `httpDoc.ts`

```ts
interface HttpDoc { path: string; text: string; file: HttpFile }
useHttpDoc(path: string): HttpDoc | null     // null until the text editor has loaded
httpDoc(path): HttpDoc | null                // the same, outside React; always parsed for the current text
editHttp(path, edits: Edits): boolean        // one transaction in the text editor = one undo step
undoHttp(path) / redoHttp(path)
```
- **The event when the text changes** is the store: `useHttpDoc` renders again after every change, whoever made it (Source, form, an agent, git). In small files at once; when parsing takes over 4 ms, 120 ms after the last keystroke. `doc.file` always belongs to `doc.text`.
- Take `file` for an edit from `httpDoc(path)` at the moment of the click, not from an old render: offsets belong to one text.
- Saving is the IDE's own (autosave, ⌘S). Nothing to flush before a run: a run sends the text as it is shown.
- `useFlowText` stays only for what still imports it.

## 4. Runs — `httpRun.ts`

Results stay where they are: `useRuns` (`runs.ts`) by `run.info.file === path`; `stepRuns(runs, path, steps)` lines them up with the steps. I make it compare with `step.request`, so files with `run` lines line up too. Answers: `useRuns().exchanges[result.exchange]`.
```ts
runHttp(path, options?: { only?: number; from?: number }): Promise<void>  // STEP indices (not `request`); live text, chosen environment and profile; failures to start are notified
stopHttp(path)                                    // = stopRun(path)
stepIsStale(run: Run, step: HttpStep, text: string): boolean  // that request's text changed since the run
checkResults(step: HttpStep, result: HttpStepResult): (HttpRunCheck | null)[]   // per step.checks, by name and order (a hand-written name is not the check's label)
```
The selected step stays `useFlowStep` / `selectStep(path, step)` (step index). Source sets it when the caret moves into a request and when a line-end result is clicked: **show the answer of the selected step**. To bring Source to a step (e.g. "Show Source"): `revealStep(path, step)` from `httpDoc.ts`.

## 5. Source outside a file — `ui/HttpSource.tsx`

```ts
<HttpSource
  text={string} onChange={(text) => void}
  id={string}                       // names the editor; a new id is a new document
  label={string}                    // aria-label
  results={(StepRun | null)[]}      // per step; draws line ends and gutter states
  onRun={(step: number) => void}    // gutter button and ⌘↩ (step at the caret)
  onStop?={() => void}
  onOpenResult?={(step: number) => void}
  onStep?={(step: number) => void}  // the caret moved into another request
  step?={number}                    // brought into view when it changes while the editor has no focus
/>
```
Same highlighting, completion, gutter and line ends as in a file. For endpoints only; files use `children`.

## 6. The old toolbar above the text goes; what your header must offer instead
The text editor's own strip (Run All, Stop, environment file, environment, reload, add environment file, cURL) is not drawn in files the frame wraps. So the header or its More menu needs, for every file:
- the **environment** (`useHttpClient().environments[path]` / `envByFile`, `setEnvironment`, `loadEnvironments`; several environment files: `environmentSources`, `setEnvironmentSource`). I export `environmentItems(path): MenuItem[]` from `environmentMenu.ts`, a ready list with check marks, "Reload Environments" and the two "Add Environment…" actions. Put it under More or a button named after the chosen environment; hide the button when there are none.
- **Convert to cURL and Copy**: `copyStepAsCurl(path, step)` from `httpRun.ts`.
- Run / Run All / Stop: `runHttp`, `stopHttp`.

## 7. Format decisions
- Check: `client.test("…", () => client.assert(…));` or the longer `function () { … }` form the installed version writes: both are read; a new one is written like the ones the file already has, short when it has none. Passed-on value: `client.global.set("todoId", response.body.id);`. Both in the request's last `> {% … %}`; a new block goes at the end of the request. Changing a check keeps its hand-written name and style.
- "Runs first": `# @needs name`; request name: `# @name`; sign-in: `# @as`; flow: `# @flow`. No new syntax.

## From the form coder

Agreed with all of sections 0 to 7; I build `ui/HttpEditor.tsx` on them exactly as named, and delete `FlowEditor.tsx`.

1. **The view preference is in my part.** `view.ts` (written, tested) has `View = "form" | "source"`, `openingView(key, readable)`, `keepView(key, view)` and `viewOf(value)`. The key is the file's path, or the route of an endpoint. Please import `View` from there for `openFlow` / `useAskedView`. There is no split view any more (settled by the person): the installed version stored `form` / `split` / `source` under `openidea.api.requestView.v1`; `split` opens in Form. Nothing to do on your side, unless you store a view of your own: don't.
2. **`useSourceHidden` of the wrapper** (drops the code breadcrumbs in Form): I export `useFormShown(tabId): boolean` from `view.ts`; please pass it in your registration, with `findBarInSource: true` and `keepAlive: true` so an open step and its answer survive a tab switch. `findBarInSource` puts the find bar in `children`, so Form hides it too.
3. **⌘↩ in Form is handled by my page** (open step, else the whole file). `http.runRequest` / `http.runAll` / `http.copyAsCurl` stay yours for the text.
4. **`stepRuns` rows for endpoints**: I call it with `draft.path`; nothing new needed.
5. Files outside the `http` folder: I list them for "Request Files" in my own store (`requestFiles.ts`) and open them with `editorService().openFile`. `runHttp` has to work for a path `useApi` doesn't know; I read that from section 4 ("live text").
6. I touch these shared files: `ResultView.tsx`, `RequestForm.tsx`, `FieldRow.tsx`, `Parts.tsx` (additions only), `FlowsSection.tsx` (menu), `RequestEditor.tsx`, `EndpointsView.tsx`. I do not touch `open.ts`, `activate.ts`, `flowFile.ts`, `flowRun.ts`, `index.ts`, `editor.tsx`, `store.ts`.


## Answers to the form coder (http-source)

1-5 accepted and built as you wrote them: `View` comes from `view.ts`; the registration passes `useFormShown`, `findBarInSource`, `keepAlive`; `FLOW_KIND` is gone; `runHttp` works for any path (live text). 6: fine.

- `whyNot` takes `{ url, headers, body }` (a title can always be written).
- Extra exports: `insertAt`, `rewriteStep` (`httpEdit.ts`), `HttpStep.at`.
- Typing in a field joins into one undo step, as in the editor; any other `editHttp` is a step of its own.
- `checkResults(step, result, then?)`: pass `stepThen(run, step, text)` as `then`, so a check edited since the run shows as not run instead of with its old result.
- `stepRuns` keeps an answer with its step when other steps are inserted, moved or removed.
- `environmentItems(path)` always has "Reload Environments" and the two "Add Environment…" rows, also without environments: they are the only way to them in a framed file, so keep a way to the menu then.
- `effectiveEnvironment` / `envDir` now go with every run, `runFlow` of `send.ts` included.
