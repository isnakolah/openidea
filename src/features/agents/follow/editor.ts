/**
 * Agent changes in the editor: lines an agent writes are tinted in its colour while it writes
 * them, flash in the inserted colour once done and keep a faint wash of it, with the agent's
 * strip in the change lane, until VCS no longer reports them. The agent's caret and name flag
 * sit at the end of its latest write while its edit tool runs, and between writes while it
 * works on the file and is followed. Lines it just read are banded for a moment. The step being
 * read is lit in its file; scrolling, selecting or typing in an editor holds it.
 */
import {
  EditorSelection,
  RangeSet,
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
  type Range,
  Text,
  type Transaction,
} from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type GutterMarker,
  type ViewUpdate,
} from "@codemirror/view";
import { Chunk } from "@codemirror/merge";
import {
  LaneMarker,
  gutterLaneMarkers,
  keepRevealed,
  lineChanges,
  remoteChange,
  type EditorDocContext,
} from "@/editor/api";
import { tx } from "@/platform/i18n";
import { isFollowing } from "./followState";
import {
  atLatest,
  editingTask,
  holdStep,
  saveMarks,
  savedMarks,
  setCaretLine,
  taskStyle,
  useFollow,
} from "./followStore";
import { attributeChange } from "./model";
import {
  FRESH_MS,
  SEEN_AFTER_MS,
  addSpans,
  changedSpans,
  latestMark,
  mapMarks,
  markSeen,
  marksAt,
  phaseOf,
  pruneUnchanged,
  restoreMarks,
  spansFromBase,
  spansOfEdits,
  uncoveredSpans,
  type AgentMark,
  type EditText,
} from "./ranges";

/** Marks spanning more lines get only their strip, not a background per line. */
const MAX_LINES_PER_MARK = 5_000;
/** Bigger files show a step without lighting its lines. */
const MAX_LIT_CHARS = 1_000_000;

const refreshEffect = StateEffect.define<null>();
/** The file's base text was set: mark what differs from it. */
const baseEffect = StateEffect.define<null>();

/** How long a base text marks what reaches the editor late (the file reloading after the write). */
const BASE_KEEP_MS = 10_000;
/** A change Follow reveals stays this many lines clear of the editor's top and bottom edges. */
const REVEAL_MARGIN_LINES = 2;

/**
 * What the followed agent's latest edit of a file changed, by path: the edit's own texts when
 * the agent gave them (exactly what it just did), else the file as its turn found it.
 */
const bases = new Map<string, { task: string; base: string | null; edits: readonly EditText[]; until: number }>();
const views = new Map<string, Set<EditorView>>();

/**
 * An edit of `task` to `path` finished: its editors mark the lines it wrote, found by its
 * `edits` texts, or without them every line that differs from `base` (the file as the turn
 * started; "" for a file the turn created), in an editor opened later too. Unlike the marks of
 * a reload, this doesn't depend on the editor being open in time.
 */
export function markEdit(
  path: string,
  task: string,
  change: { edits: readonly EditText[]; base?: undefined } | { base: string; edits?: undefined },
  now = Date.now(),
) {
  bases.set(path, { task, base: change.base ?? null, edits: change.edits ?? [], until: now + BASE_KEEP_MS });
  for (const view of views.get(path) ?? []) view.dispatch({ effects: baseEffect.of(null) });
}

/** `marks` with the lines of `doc` that differ from the base text of `path`, if it has a fresh one. */
function withBase(path: string, doc: Text, marks: readonly AgentMark[], now: number): readonly AgentMark[] {
  const b = bases.get(path);
  if (!b) return marks;
  if (b.until < now) {
    bases.delete(path);
    return marks;
  }
  if (useFollow.getState().cleared.has(b.task)) return marks;
  // The edit's text isn't in the editor yet (the file reloads after the write): wait for it.
  const found = b.edits.length ? spansOfEdits(b.edits, doc) : spansFromBase(b.base ?? "", doc);
  if (!found) return marks;
  const spans = uncoveredSpans(marks, found, b.task);
  return spans.length ? addSpans(marks, spans, b.task, now) : marks;
}
/** The step being read, in its file: what it added, lit, and what it took away, above it. */
export interface Spotlight {
  path: string;
  before: string;
  after: string;
}

let lit: Spotlight | null = null;
const spotlightEffect = StateEffect.define<null>();

/** Lights what a step changed in its file, in editors open now or later; null puts the light out. */
export function spotlight(next: Spotlight | null) {
  const paths = [lit?.path, next?.path];
  lit = next;
  for (const path of new Set(paths))
    if (path) for (const view of views.get(path) ?? []) view.dispatch({ effects: spotlightEffect.of(null) });
}

/** The lines a step took away, as they were. */
class RemovedLines extends WidgetType {
  constructor(readonly text: string) {
    super();
  }
  override eq(other: RemovedLines) {
    return other.text === this.text;
  }
  override toDOM() {
    const box = document.createElement("div");
    box.className = "cm-openidea-stepRemoved";
    for (const line of this.text.split("\n")) {
      const row = document.createElement("div");
      row.textContent = line || "\u200b";
      box.appendChild(row);
    }
    return box;
  }
}

const ADDED = Decoration.line({ class: "cm-openidea-stepAdded" });

function spotlightOf(path: string, doc: Text): DecorationSet {
  if (lit?.path !== path || lit.after.length + lit.before.length > MAX_LIT_CHARS) return Decoration.none;
  // The file is still loading the step's text, or has moved on.
  if (doc.toString() !== lit.after.replace(/\r\n?/g, "\n")) return Decoration.none;
  const before = Text.of(lit.before.split(/\r\n?|\n/));
  const deco: Range<Decoration>[] = [];
  for (const chunk of Chunk.build(before, doc, { scanLimit: 5_000 })) {
    // A chunk ends one past its last line, which may lie outside the document.
    if (lit.before && chunk.toA > chunk.fromA) {
      const text = before.sliceString(chunk.fromA, Math.min(chunk.endA, before.length));
      deco.push(
        Decoration.widget({ widget: new RemovedLines(text), block: true, side: -1 }).range(
          Math.min(chunk.fromB, doc.length),
        ),
      );
    }
    for (let at = chunk.fromB; at < chunk.toB && at <= doc.length;) {
      const line = doc.lineAt(at);
      deco.push(ADDED.range(line.from));
      at = line.to + 1;
    }
  }
  return Decoration.set(deco, true);
}

const spotlightField = (path: string) =>
  StateField.define<DecorationSet>({
    create: (state) => spotlightOf(path, state.doc),
    update(value, tr) {
      if (tr.effects.some((e) => e.is(spotlightEffect))) return spotlightOf(path, tr.state.doc);
      if (!tr.docChanged) return value;
      // Reloaded with the step's text: light it. Changed after: keep the light where it was.
      const next = value === Decoration.none ? spotlightOf(path, tr.state.doc) : value.map(tr.changes);
      return next;
    },
    provide: (f) => EditorView.decorations.from(f),
  });

const seenEffect = StateEffect.define<ReadonlySet<number>>();

interface Shown {
  marks: readonly AgentMark[];
  deco: DecorationSet;
  lanes: RangeSet<GutterMarker>;
  /** When the marks look different next without an edit (a fade, a band ending); Infinity if never. */
  next: number;
  /** Some mark waits to be seen. */
  unseen: boolean;
  /** Where the agent's caret is drawn: its task and 0-based line. */
  caret: { task: string; line: number } | null;
}

const EMPTY: Omit<Shown, "marks"> = {
  deco: Decoration.none,
  lanes: RangeSet.empty,
  next: Infinity,
  unseen: false,
  caret: null,
};

/** An agent's caret with its name on it; without a `label`, only the caret. */
export class AgentCaret extends WidgetType {
  constructor(
    readonly label: string,
    readonly color: string,
  ) {
    super();
  }
  override eq(other: AgentCaret) {
    return other.label === this.label && other.color === this.color;
  }
  override toDOM() {
    const caret = document.createElement("span");
    caret.className = "cm-openidea-agentCaret";
    caret.style.setProperty("--agent-color", this.color);
    caret.setAttribute("aria-hidden", "true");
    if (!this.label) return caret;
    const flag = document.createElement("span");
    flag.className = "cm-openidea-agentFlag";
    flag.textContent = this.label;
    caret.appendChild(flag);
    return caret;
  }
  override ignoreEvent() {
    return true;
  }
}

const lineClass = (cls: string) => Decoration.line({ class: cls });
/** Just finished: flashes, then settles on the wash. */
const FLASH = lineClass("cm-openidea-agentFlash");
const WASH = lineClass("cm-openidea-agentWash");
const READ = lineClass("cm-openidea-agentRead");

const writingLines = new Map<string, Decoration>();
/** Lines the agent is writing now, tinted in its colour. */
function writingLine(color: string): Decoration {
  let d = writingLines.get(color);
  if (!d) {
    d = Decoration.line({ class: "cm-openidea-agentWriting", attributes: { style: `--agent-color: ${color}` } });
    writingLines.set(color, d);
  }
  return d;
}

/** The task whose caret `path` shows: the one writing it, else the followed one resting there. */
function caretTask(path: string, writing: string | null): string | null {
  if (writing) return writing;
  const { caretPath, task } = useFollow.getState();
  return caretPath === path ? task : null;
}

function build(state: EditorState, path: string, marks: readonly AgentMark[], now: number): Shown {
  const { bands, cleared } = useFollow.getState();
  const band = bands.get(path);
  const shownBand = band && band.until > now ? band : null;
  if (!marks.length && !shownBand) return { marks, ...EMPTY };
  let caret: Shown["caret"] = null;
  const doc = state.doc;
  const deco: Range<Decoration>[] = [];
  const lanes: Range<GutterMarker>[] = [];
  const writing = editingTask(path);
  const caretOf = caretTask(path, writing);
  let next = Infinity;
  let unseen = false;
  for (const m of marks) {
    if (cleared.has(m.task)) continue;
    const style = taskStyle(m.task);
    const first = doc.lineAt(Math.min(m.from, doc.length));
    if (m.deleted) {
      lanes.push(new LaneMarker(style.color, "deleted", tx`Changed by ${style.label}`).range(first.from));
      continue;
    }
    const last = doc.lineAt(Math.min(m.to, doc.length));
    const isWriting = writing === m.task;
    const phase = phaseOf(m, now, isWriting);
    if (phase === "fresh" && !isWriting) next = Math.min(next, m.writtenAt + FRESH_MS);
    if (phase === "unseen") unseen = true;
    const marker = new LaneMarker(style.color, "bar", tx`Changed by ${style.label}`);
    const background = isWriting ? writingLine(style.color) : phase === "fresh" ? FLASH : WASH;
    const lines = last.number - first.number + 1;
    for (let n = first.number; n <= last.number; n++) {
      const from = doc.line(n).from;
      lanes.push(marker.range(from));
      if (background && lines <= MAX_LINES_PER_MARK) deco.push(background.range(from));
    }
  }
  if (caretOf && !cleared.has(caretOf)) {
    const latest = latestMark(marks, caretOf);
    if (latest && !latest.deleted) {
      const style = taskStyle(caretOf);
      const at = Math.min(latest.caret, doc.length);
      deco.push(Decoration.widget({ widget: new AgentCaret(style.label, style.color), side: 1 }).range(at));
      caret = { task: caretOf, line: doc.lineAt(at).number - 1 };
    }
  }
  if (shownBand) {
    next = Math.min(next, shownBand.until);
    const to = Math.min(shownBand.toLine + 1, doc.lines);
    for (let n = Math.max(1, shownBand.fromLine + 1); n <= to; n++) deco.push(READ.range(doc.line(n).from));
  }
  return { marks, deco: Decoration.set(deco, true), lanes: RangeSet.of(lanes, true), next, unseen, caret };
}

function initialMarks(path: string, state: EditorState): readonly AgentMark[] {
  const s = savedMarks(path);
  if (!s) return [];
  const { cleared } = useFollow.getState();
  return restoreMarks(s.marks, s.doc, state.doc).filter((m) => !cleared.has(m.task));
}

function marksField(path: string) {
  return StateField.define<Shown>({
    create: (state) => {
      const now = Date.now();
      return build(state, path, withBase(path, state.doc, initialMarks(path, state), now), now);
    },
    update(value, tr) {
      const now = Date.now();
      let marks = value.marks;
      let changed = false;
      if (tr.docChanged) {
        if (marks.length) {
          marks = mapMarks(marks, tr.changes, tr.state.doc);
          changed = true;
        }
        const remote = !!tr.annotation(remoteChange);
        const task = remote ? attributeChange(path, useFollow.getState().targets, now) : null;
        if (task) {
          marks = addSpans(marks, changedSpans(tr.changes, tr.state.doc), task, now);
          changed = true;
        }
        if (remote) {
          const next = withBase(path, tr.state.doc, marks, now);
          changed ||= next !== marks;
          marks = next;
        }
      } else if (marks.length && !tr.reconfigured) {
        // A VCS refresh: drop what it no longer reports as changed.
        const before = tr.startState.facet(lineChanges);
        const after = tr.state.facet(lineChanges);
        if (before !== after && (before.length || after.length)) {
          const pruned = pruneUnchanged(marks, after, now);
          changed ||= pruned !== marks;
          marks = pruned;
        }
      }
      let refresh = false;
      for (const e of tr.effects) {
        if (e.is(seenEffect)) {
          const next = markSeen(marks, e.value);
          changed ||= next !== marks;
          marks = next;
        } else if (e.is(refreshEffect)) refresh = true;
        else if (e.is(baseEffect)) {
          const next = withBase(path, tr.state.doc, marks, now);
          changed ||= next !== marks;
          marks = next;
        }
      }
      if (changed) {
        const { cleared } = useFollow.getState();
        if (marks.some((m) => cleared.has(m.task))) marks = marks.filter((m) => !cleared.has(m.task));
        saveMarks(path, tr.state.doc, marks);
      }
      if (!changed && !refresh) {
        if (!tr.docChanged || value.deco === Decoration.none) return value;
        return { ...value, deco: value.deco.map(tr.changes), lanes: value.lanes.map(tr.changes) };
      }
      return build(tr.state, path, marks, now);
    },
    provide: (f) => [EditorView.decorations.from(f, (v) => v.deco), gutterLaneMarkers.from(f, (v) => v.lanes)],
  });
}

/** Typing, keyboard navigation, undo and pointer selection; not the selection Follow itself reveals. */
function isUserInput(tr: Transaction): boolean {
  if (tr.annotation(remoteChange)) return false;
  return (
    tr.isUserEvent("input") ||
    tr.isUserEvent("delete") ||
    tr.isUserEvent("undo") ||
    tr.isUserEvent("redo") ||
    (tr.isUserEvent("select") && !tr.isUserEvent("select.reveal"))
  );
}

/** Typing, deleting, undoing: the user changes the file, not only looks at it. */
const isTyping = (tr: Transaction) =>
  !tr.annotation(remoteChange) &&
  tr.docChanged &&
  (tr.isUserEvent("input") || tr.isUserEvent("delete") || tr.isUserEvent("undo") || tr.isUserEvent("redo"));

/** Told when the user types in `path`; set by the follow driver. */
let onTyping: (path: string) => void = () => {};
export const setTypingWatch = (fn: (path: string) => void) => void (onTyping = fn);

const inputWatch = (path: string | null): Extension => [
  EditorView.domEventHandlers({
    mousedown: () => {
      holdStep();
      return false;
    },
    wheel: () => {
      holdStep();
      return false;
    },
  }),
  EditorView.updateListener.of((u) => {
    if (u.transactions.some(isUserInput)) holdStep();
    if (path !== null && u.transactions.some(isTyping)) onTyping(path);
  }),
];

/** A vertical extent in document pixels. */
interface Extent {
  top: number;
  bottom: number;
}

/**
 * How Follow scrolls to a change spanning `target` in an editor showing `screen`: not at all
 * when it is inside, `margin` clear of the edges; as little as needed when it fits and is partly
 * in view or near an edge; centred when it is out of view.
 */
export function revealMove(target: Extent, screen: Extent, margin: number): "none" | "nearest" | "center" {
  if (target.top >= screen.top + margin && target.bottom <= screen.bottom - margin) return "none";
  const fits = target.bottom - target.top <= screen.bottom - screen.top - 2 * margin;
  const inView = target.bottom > screen.top && target.top < screen.bottom;
  return fits && inView ? "nearest" : "center";
}

/** Whether `task` wrote in `after` since `before`: its latest mark is newer. */
function wroteSince(before: readonly AgentMark[], after: readonly AgentMark[], task: string | null): boolean {
  const now = task ? latestMark(after, task) : null;
  if (!now) return false;
  const then = latestMark(before, task!);
  return !then || now.writtenAt > then.writtenAt;
}

/** The document lines on screen, as offsets; null while the editor is hidden. */
function onScreen(view: EditorView): { from: number; to: number } | null {
  const rect = view.scrollDOM.getBoundingClientRect();
  if (rect.height <= 0 || document.visibilityState !== "visible") return null;
  const top = view.lineBlockAtHeight(rect.top - view.documentTop);
  const bottom = view.lineBlockAtHeight(rect.bottom - view.documentTop);
  return { from: top.from, to: bottom.to };
}

class FollowView {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private revealQueued = false;
  private readonly visibleSince = new Map<number, number>();
  private readonly unsubscribe: () => void;
  private destroyed = false;
  /** This view told the bar where the caret is. */
  private caretTold = false;

  constructor(
    private readonly view: EditorView,
    private readonly field: StateField<Shown>,
  ) {
    this.unsubscribe = useFollow.subscribe((s, prev) => {
      if (
        s.targets !== prev.targets ||
        s.bands !== prev.bands ||
        s.cleared !== prev.cleared ||
        s.styles !== prev.styles ||
        s.caretPath !== prev.caretPath ||
        s.task !== prev.task
      )
        this.later(() => this.refresh());
    });
    const path = this.pathOf();
    if (!views.has(path)) views.set(path, new Set());
    views.get(path)!.add(view);
    this.later(() => this.refresh());
    this.later(() => this.publishCaret());
    // Opened just after the followed agent changed it: show that change.
    const { task } = useFollow.getState();
    const latest = task ? latestMark(this.shown.marks, task) : null;
    if (latest && Date.now() - latest.writtenAt <= BASE_KEEP_MS) this.queueReveal();
  }

  private get shown() {
    return this.view.state.field(this.field);
  }

  update(u: ViewUpdate) {
    const before = u.startState.field(this.field);
    const after = u.state.field(this.field);
    // However its text arrived (written while the tool runs, or the file reloading after it ended).
    if (after.marks !== before.marks && wroteSince(before.marks, after.marks, useFollow.getState().task))
      this.queueReveal();
    if (u.selectionSet || u.viewportChanged || u.geometryChanged || after !== before) this.later(() => this.check());
    if (after.caret?.task !== before.caret?.task || after.caret?.line !== before.caret?.line)
      this.later(() => this.publishCaret());
  }

  /** Tells the bar the line of the followed agent's caret in this file. */
  private publishCaret() {
    const caret = this.shown.caret;
    this.caretTold = !!caret;
    setCaretLine(this.pathOf(), caret?.task ?? null, caret?.line ?? null);
  }

  private later(fn: () => void) {
    queueMicrotask(() => {
      if (!this.destroyed) fn();
    });
  }

  private refresh() {
    this.view.dispatch({ effects: refreshEffect.of(null) });
    this.check();
  }

  /** Reveals the followed agent's latest change once this update is through; one reveal per burst. */
  private queueReveal() {
    if (this.revealQueued) return;
    this.revealQueued = true;
    this.later(() => {
      this.revealQueued = false;
      this.reveal();
    });
  }

  /**
   * Brings the followed agent's latest change into view while following (see `revealMove`).
   * While it writes, its caret stays in view; a finished change taller than the editor shows
   * from its first line. The place is kept while the layout settles (`keepRevealed`), which
   * also ends the hold of an earlier reveal (opening the file at the tool's line) that would
   * otherwise pull the view back there.
   */
  private reveal() {
    const { follow, task, held } = useFollow.getState();
    // Only while the user is with the agent: a step being read never scrolls away.
    if (!task || !isFollowing(follow) || held || !atLatest()) return;
    const latest = latestMark(this.shown.marks, task);
    if (!latest) return;
    const view = this.view;
    const end = view.state.doc.length;
    const caret = Math.min(latest.caret, end);
    const writing = editingTask(this.pathOf()) === task;
    const first = view.lineBlockAt(Math.min(latest.from, caret));
    const last = view.lineBlockAt(Math.min(Math.max(latest.to, caret), end));
    const rect = view.scrollDOM.getBoundingClientRect();
    const margin = Math.min(REVEAL_MARGIN_LINES * view.defaultLineHeight, rect.height / 4);
    let target = { from: first.from, to: last.to, top: first.top, bottom: last.bottom };
    if (target.bottom - target.top > rect.height - 2 * margin) {
      const line = writing ? view.lineBlockAt(caret) : first;
      target = { from: line.from, to: line.to, top: line.top, bottom: line.bottom };
    }
    const top = rect.top - view.documentTop;
    const hidden = rect.height <= 0 || document.visibilityState === "hidden";
    const move = hidden ? "center" : revealMove(target, { top, bottom: top + rect.height }, margin);
    const range = EditorSelection.range(target.from, target.to);
    const y = move === "center" ? "center" : "nearest";
    view.dispatch({
      effects: [
        ...(move === "none" ? [] : [EditorView.scrollIntoView(range, { y, yMargin: margin })]),
        keepRevealed.of({ pos: writing ? caret : target.from, y }),
      ],
    });
  }

  private pathOf(): string {
    return paths.get(this.field) ?? "";
  }

  /** Marks unseen lines as seen (caret in them, or in view long enough) and schedules the next look. */
  private check() {
    const shown = this.shown;
    const now = Date.now();
    const seen = new Set<number>();
    if (shown.unseen) {
      const writing = editingTask(this.pathOf());
      for (const id of marksAt(shown.marks, this.view.state.selection.main.head)) seen.add(id);
      const screen = onScreen(this.view);
      for (const m of shown.marks) {
        if (m.seen || phaseOf(m, now, writing === m.task) !== "unseen") {
          this.visibleSince.delete(m.id);
          continue;
        }
        const visible = !!screen && m.from <= screen.to && m.to >= screen.from;
        if (!visible) this.visibleSince.delete(m.id);
        else if (!this.visibleSince.has(m.id)) this.visibleSince.set(m.id, now);
        else if (now - this.visibleSince.get(m.id)! >= SEEN_AFTER_MS) seen.add(m.id);
      }
    } else this.visibleSince.clear();
    if (seen.size) {
      for (const id of seen) this.visibleSince.delete(id);
      this.view.dispatch({ effects: seenEffect.of(seen) });
      return;
    }
    let wake = shown.next;
    if (this.visibleSince.size) wake = Math.min(wake, Math.min(...this.visibleSince.values()) + SEEN_AFTER_MS);
    this.schedule(wake === Infinity ? null : Math.max(16, wake - now));
  }

  private schedule(ms: number | null) {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = ms === null ? null : setTimeout(() => this.refresh(), ms);
  }

  destroy() {
    this.destroyed = true;
    const open = views.get(this.pathOf());
    open?.delete(this.view);
    if (open && !open.size) views.delete(this.pathOf());
    // The view may hold its next document's state by now, which has no such field.
    if (this.caretTold) setCaretLine(this.pathOf(), null, null);
    this.unsubscribe();
    if (this.timer !== null) clearTimeout(this.timer);
  }
}

const paths = new WeakMap<StateField<Shown>, string>();

const WASH_BG = "color-mix(in srgb, var(--gutter-added) 10%, transparent)";

export const agentCaretTheme = EditorView.baseTheme({
  "@keyframes cm-openidea-agentBlink": {
    "50%": { borderInlineStartColor: "transparent" },
  },
  ".cm-openidea-agentCaret": {
    position: "relative",
    display: "inline-block",
    width: "0",
    height: "1.2em",
    marginInlineEnd: "-2px",
    borderInlineStart: "2px solid var(--agent-color)",
    verticalAlign: "text-bottom",
    pointerEvents: "none",
    animation: "cm-openidea-agentBlink 1s steps(1) infinite",
  },
  ".cm-openidea-agentFlag": {
    position: "absolute",
    insetInlineStart: "-2px",
    bottom: "100%",
    padding: "0 var(--space-1)",
    borderRadius: "var(--radius-small) var(--radius-small) var(--radius-small) 0",
    background: "var(--agent-color)",
    color: "var(--fg-on-agent)",
    font: "600 var(--fs-tiny) / 1.3 var(--font-ui)",
    whiteSpace: "nowrap",
  },
  "@media (prefers-reduced-motion: reduce)": { ".cm-openidea-agentCaret": { animation: "none" } },
});

const theme = EditorView.baseTheme({
  "@keyframes cm-openidea-agentFlash": {
    from: { backgroundColor: "color-mix(in srgb, var(--gutter-added) 32%, transparent)" },
    to: { backgroundColor: WASH_BG },
  },
  ".cm-openidea-agentFlash": {
    backgroundColor: WASH_BG,
    animation: `cm-openidea-agentFlash ${FRESH_MS}ms ease-out both`,
  },
  ".cm-openidea-agentWash": { backgroundColor: WASH_BG },
  ".cm-openidea-agentWriting": { backgroundColor: "color-mix(in srgb, var(--agent-color) 10%, transparent)" },
  ".cm-openidea-stepAdded": {
    backgroundColor: "var(--diff-inserted)",
    boxShadow: "inset 3px 0 0 var(--agent-claude)",
  },
  ".cm-openidea-stepRemoved": {
    padding: "0 var(--space-1)",
    backgroundColor: "var(--diff-deleted)",
    color: "var(--fg-muted)",
    whiteSpace: "pre",
    overflow: "hidden",
    userSelect: "text",
  },
  ".cm-openidea-agentRead": {
    backgroundColor: "color-mix(in srgb, var(--accent) 14%, transparent)",
    boxShadow: "inset 3px 0 0 var(--gutter-modified)",
  },
  "@media (prefers-reduced-motion: reduce)": {
    ".cm-openidea-agentFlash": { animation: "none" },
  },
});

/** Extensions for one text editor. */
export function followEditorExtensions(ctx: EditorDocContext): Extension {
  if (ctx.virtual) return inputWatch(null);
  const field = marksField(ctx.path);
  paths.set(field, ctx.path);
  return [
    field,
    spotlightField(ctx.path),
    theme,
    agentCaretTheme,
    inputWatch(ctx.path),
    ViewPlugin.define((view) => new FollowView(view, field)),
  ];
}
