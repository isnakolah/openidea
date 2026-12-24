/** The run button of each request and of the whole flow, and what is being sent. */
import { RangeSet, type EditorState, type Extension } from "@codemirror/state";
import { gutter, GutterMarker, type EditorView } from "@codemirror/view";
import { tx } from "@/platform/i18n";
import { gutterIconMarkup } from "@/ui";
import { spinnerNode } from "@/ui/iconNode";
import type { HttpFile } from "../httpFile";
import type { SourceHost } from "./host";
import { fileOf, httpModel } from "./model";
import styles from "../../HttpClient.module.css";

interface Button {
  /** 0-based. */
  line: number;
  /** Null for the whole file. */
  request: number | null;
  name: string;
}

/** Every line that can be run. */
export function runButtons(file: HttpFile, all: boolean): Button[] {
  const out: Button[] = [
    ...(all && file.tags.flow && file.steps.length + file.runs.length > 0
      ? [{ line: file.tags.flow.line, request: null, name: file.title ?? "" }]
      : []),
    ...file.steps.map((s) => ({ line: s.requestLine, request: s.request, name: s.title || `${s.method} ${s.url}` })),
    ...file.runs.map((r) => ({ line: r.line, request: r.request, name: r.target })),
  ];
  return out.sort((a, b) => a.line - b.line);
}

class RunMarker extends GutterMarker {
  constructor(
    readonly button: Button,
    readonly running: boolean,
  ) {
    super();
  }
  override eq(other: GutterMarker): boolean {
    return (
      other instanceof RunMarker &&
      other.running === this.running &&
      other.button.name === this.button.name &&
      (other.button.request === null) === (this.button.request === null)
    );
  }
  override toDOM(): Node {
    const el = document.createElement("button");
    el.type = "button";
    // ⌘Enter runs from the keyboard; a tab stop per request would sit between the gutter and the text.
    el.tabIndex = -1;
    el.className = styles.runMarker ?? "";
    el.title = this.running ? tx("Stop") : tx`Run '${this.button.name}'`;
    el.setAttribute("aria-label", el.title);
    if (this.running) {
      el.dataset.running = "";
      el.append(spinnerNode(12));
    } else el.innerHTML = gutterIconMarkup(this.button.request === null ? "gutter-run-all" : "gutter-run") ?? "";
    return el;
  }
}

function markers(state: EditorState, host: SourceHost): RangeSet<GutterMarker> {
  // While a long text is typed in, the buttons are those of the text before: a line may be off until the pause.
  const { file } = state.field(httpModel);
  const now = host.sending();
  return RangeSet.of(
    runButtons(file, !!host.runAll).flatMap((b) =>
      b.line < state.doc.lines
        ? [
            new RunMarker(b, !!now && (b.request === null ? now.all : now.request === b.request)).range(
              state.doc.line(b.line + 1).from,
            ),
          ]
        : [],
    ),
    true,
  );
}

function press(view: EditorView, from: number, host: SourceHost): boolean {
  const line = view.state.doc.lineAt(from).number - 1;
  const button = runButtons(fileOf(view.state), !!host.runAll).find((b) => b.line === line);
  if (!button) return false;
  const now = host.sending();
  if (now && (button.request === null ? now.all : now.request === button.request)) host.stop?.();
  else if (button.request === null) host.runAll?.();
  else host.run(button.request);
  return true;
}

export const runGutter = (host: SourceHost): Extension =>
  gutter({
    class: `${styles.runGutter} cm-openidea-gutter-http`,
    markers: (view) => markers(view.state, host),
    initialSpacer: () => new RunMarker({ line: 0, request: 0, name: "" }, false),
    domEventHandlers: {
      mousedown: (view, block, event) => {
        if ((event as MouseEvent).button !== 0 || !press(view, block.from, host)) return false;
        event.preventDefault();
        return true;
      },
    },
  });
