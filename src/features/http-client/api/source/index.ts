/** The Source of a `.http` file or an endpoint's request: what the text editor gets on top of its own. */
import { EditorState, type Extension } from "@codemirror/state";
import { ViewPlugin, type EditorView, type ViewUpdate } from "@codemirror/view";
import { CONTRIBUTED_STOPS } from "@/editor/api";
import { stepAt } from "../httpFile";
import { publishHttp } from "../httpDoc";
import { watchEnvironments } from "./environment";
import { runGutter } from "./gutter";
import { fileHost, type SourceHost } from "./host";
import { variableHover } from "./hover";
import { lineEndExtension } from "./lineEnds";
import { fileOf, httpModel, httpModelExtension } from "./model";
import { fileProblems } from "./problems";

/** Files the API editor opens; `http.requests` in `activate.ts` draws it around them. */
export const isRequestFile = (path: string): boolean => /\.(?:http|rest)$/i.test(path);

/** Tells the host which request the caret is in. */
const followCaret = (host: SourceHost): Extension =>
  ViewPlugin.fromClass(
    class {
      at: number;
      constructor(readonly view: EditorView) {
        this.at = this.step();
      }
      step() {
        const { state } = this.view;
        return stepAt(state.field(httpModel).file, state.selection.main.head);
      }
      update(u: ViewUpdate) {
        if ((!u.selectionSet && !u.docChanged) || !u.state.field(httpModel).current) return;
        const at = this.step();
        if (at === this.at) return;
        this.at = at;
        // Another part of the page may be drawing right now.
        if (at >= 0 && u.view.hasFocus) queueMicrotask(() => host.step?.(at));
      }
    },
  );

/** Next / Previous Method go from request to request. */
const requestStops = EditorState.languageData.of(() => [
  { [CONTRIBUTED_STOPS]: (state: EditorState) => fileOf(state).steps.map((s) => s.requestSpan.from) },
]);

export const sourceExtension = (host: SourceHost): Extension => [
  httpModelExtension,
  runGutter(host),
  lineEndExtension(host),
  followCaret(host),
  requestStops,
];

/** Everything of a file in its own tab, but the completion, which text in no file has too. */
export function fileSourceExtension(path: string): Extension {
  const host = fileHost(path);
  return [
    sourceExtension(host),
    publishHttp(path),
    fileProblems(path),
    variableHover(host),
    ViewPlugin.define(() => ({ destroy: watchEnvironments(path) })),
  ];
}
