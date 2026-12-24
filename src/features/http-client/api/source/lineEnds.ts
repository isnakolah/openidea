/** What each request, check and passed value did last, at the end of its line. */
import type { Extension, Range } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { shownAgain } from "@/editor/api";
import { tx } from "@/platform/i18n";
import type { HttpExchange } from "@/platform/ipc";
import { statusLine } from "@/platform/statusCodes";
import { formatMs } from "../../format";
import { failureOf } from "../failure";
import type { StepRun } from "../flowRun";
import { lineAt, type HttpFile } from "../httpFile";
import { checkResults, stepIsStale, stepThen } from "../httpRun";
import { jsonOf, valueAt } from "../results";
import { troubleOf, wentWell } from "../runs";
import { HIDDEN, isSecretName } from "../values";
import { resultsChanged, type SourceHost } from "./host";
import { httpModel } from "./model";
import styles from "./Source.module.css";

export interface LineEnd {
  /** 0-based. */
  line: number;
  step: number;
  text: string;
  tone: "good" | "bad" | "plain";
  /** The request changed since. */
  stale: boolean;
  /** Said in full on hover, when `text` leaves something out. */
  more?: string;
}

const MOST = 60;
const short = (text: string) => (text.length > MOST ? `${text.slice(0, MOST - 1)}…` : text);
const print = (v: unknown) => (v === undefined ? tx("nothing") : JSON.stringify(v));

/** The value of a check as a value: `"open"` is `open` in quotes, `{{orderId}}` what it stood for. */
function wanted(value: string, run: StepRun): string {
  const name = /^\{\{\s*([\w.-]+)\s*\}\}$/.exec(value.trim())?.[1];
  const used = name && run.result?.uses.find((u) => u.name === name);
  if (!used) return value;
  return used.secret ? HIDDEN : jsonOf(used.value) === undefined ? JSON.stringify(used.value) : used.value;
}

export function lineEnds(
  file: HttpFile,
  results: readonly (StepRun | null)[],
  exchanges: Readonly<Record<string, HttpExchange>>,
): LineEnd[] {
  const out: LineEnd[] = [];
  file.steps.forEach((step, at) => {
    const run = results[at];
    if (!run) return;
    const line = step.requestLine;
    if (run.live) {
      out.push({ line, step: at, text: tx("sending…"), tone: "plain", stale: false });
      return;
    }
    const { result } = run;
    if (!result || result.state === "skipped") return;
    const stale = stepIsStale(run.run, step, file.text);
    if (result.status === null) {
      const text = troubleOf(result) === "notRunning" ? tx("The API isn't running") : tx("not sent");
      // In words; what the host said is in the answer.
      out.push({ line, step: at, text, tone: "bad", stale, more: failureOf(result, step, null)?.says });
      return;
    }
    const answered = statusLine(result.status, result.statusText);
    out.push({
      line,
      step: at,
      text: `${answered}, ${formatMs(result.totalMs ?? 0)}`,
      // A failed check says so on its own line; the status is red only when it is what's wrong.
      tone: wentWell(result) || result.status < 400 ? "good" : "bad",
      stale,
    });
    const exchange = result.exchange ? (exchanges[result.exchange] ?? null) : null;
    const then = stepThen(run.run, step, file.text);
    checkResults(step, result, then).forEach((went, i) => {
      const check = step.checks[i]!;
      if (!went) return;
      const checkLine = lineAt(file.lines, Math.max(check.span.from, check.span.to - 1));
      if (went.passed) {
        out.push({ line: checkLine, step: at, text: tx("passed"), tone: "good", stale });
        return;
      }
      let text = tx("failed");
      if (exchange?.response && check.subject) {
        const value = valueAt(exchange, check.subject);
        const got =
          isSecretName(check.subject) && typeof value === "string"
            ? HIDDEN
            : check.op === "count" && Array.isArray(value)
              ? tx`${value.length} items`
              : print(value);
        // The other comparisons are plain from the line itself.
        const was = short(got);
        const expected = short(wanted(check.value, run));
        text = check.op === "is" ? tx`was ${was}, expected ${expected}` : tx`it was ${was}`;
      }
      const more = went.message && went.message !== "assertion failed" ? went.message : undefined;
      out.push({ line: checkLine, step: at, text, tone: "bad", stale, more });
    });
    for (const pass of step.passes) {
      const saved = result.saved.find((s) => s.name === pass.name);
      if (!saved) continue;
      const hidden = saved.secret || isSecretName(pass.from);
      const given = exchange ? valueAt(exchange, pass.from) : undefined;
      // Variables are text; the answer says whether it was a number.
      const value = hidden
        ? HIDDEN
        : given === undefined || given === null
          ? JSON.stringify(saved.value)
          : print(given);
      out.push({
        line: lineAt(file.lines, Math.max(pass.span.from, pass.span.to - 1)),
        step: at,
        text: `= ${short(value)}`,
        tone: "plain",
        stale,
        more: value.length > MOST ? value : undefined,
      });
    }
  });
  return out;
}

class EndWidget extends WidgetType {
  constructor(
    readonly end: LineEnd,
    readonly open: ((step: number) => void) | undefined,
  ) {
    super();
  }
  override eq(other: EndWidget): boolean {
    const [a, b] = [this.end, other.end];
    return a.text === b.text && a.tone === b.tone && a.stale === b.stale && a.step === b.step && a.more === b.more;
  }
  override toDOM(): HTMLElement {
    // Takes no width, as the other line-end notes: the text neither moves nor wraps for it. The
    // class is what an inline blame steps past.
    const anchor = document.createElement("span");
    anchor.className = `${styles.anchor ?? ""} cm-plugin-after`;
    const { text, tone, stale, more, step } = this.end;
    const button = document.createElement("button");
    button.type = "button";
    // The caret in the request shows the same answer.
    button.tabIndex = -1;
    button.className = styles.end ?? "";
    button.dataset.tone = tone;
    if (stale) button.dataset.stale = "";
    button.dataset.httpResult = "";
    button.textContent = text;
    const why = stale ? tx("Before the last change") : undefined;
    button.title = [more, why].filter(Boolean).join("\n") || tx("Show the Answer");
    button.addEventListener("mousedown", (e) => e.preventDefault());
    button.addEventListener("click", () => this.open?.(step));
    anchor.append(button);
    return anchor;
  }
  override ignoreEvent(): boolean {
    return true;
  }
}

function build(view: EditorView, host: SourceHost): DecorationSet {
  const { file } = view.state.field(httpModel);
  const { doc } = view.state;
  const ends = lineEnds(file, host.results(file.steps), host.exchanges());
  const ranges = ends.flatMap((end): Range<Decoration>[] =>
    end.line < doc.lines
      ? [Decoration.widget({ widget: new EndWidget(end, host.open), side: 1 }).range(doc.line(end.line + 1).to)]
      : [],
  );
  return Decoration.set(ranges, true);
}

export const lineEndExtension = (host: SourceHost): Extension =>
  ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      off: () => void;
      waiting = false;
      gone = false;
      constructor(readonly view: EditorView) {
        this.decorations = build(view, host);
        this.off = host.onResults(() => {
          if (this.waiting) return;
          this.waiting = true;
          // The store may change while the editor updates; several events at once are one look.
          queueMicrotask(() => {
            this.waiting = false;
            if (!this.gone) this.view.dispatch({ effects: resultsChanged.of(null) });
          });
        });
      }
      update(u: ViewUpdate) {
        const now = u.state.field(httpModel);
        const news = u.transactions.some((tr) => tr.effects.some((e) => e.is(resultsChanged)));
        if (now.current && (news || shownAgain(u) || now.file !== u.startState.field(httpModel).file))
          this.decorations = build(u.view, host);
        else if (u.docChanged) this.decorations = this.decorations.map(u.changes);
      }
      destroy() {
        this.gone = true;
        this.off();
      }
    },
    { decorations: (p) => p.decorations },
  );
