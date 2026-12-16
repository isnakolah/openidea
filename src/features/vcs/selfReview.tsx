/**
 * Self-review in Changes to push: a gutter on the working side where a click (or the context
 * menu's "Add a Note for Yourself") opens a note box under the line, notes shown under their
 * lines, and a mark on the lines the agent changed after the pre-review.
 *
 * Those lines come from the session's own history: the edits its tools made after the latest
 * `findings` card (the text each edit wrote, located in the working file now, less the lines it
 * kept from the text it replaced). Edits made outside the agent's tools are not marked.
 */
import { useState } from "react";
import { RangeSet, StateEffect, StateField, type Extension } from "@codemirror/state";
import { EditorView, GutterMarker, gutter } from "@codemirror/view";
import { tx, useTx } from "@/platform/i18n";
import { Button, IconButton, iconMarkup } from "@/ui";
import { maybeAgentsService, type AgentFileEdit } from "@/workbench/contributions";
import type { DiffData } from "./diffInput";
import type { DiffPaneInfo, DiffViewerContribution, DiffViewerHost, DiffViewerProvider } from "./diffViewerProviders";
import { defineLineInlays, type LineInlay } from "@/workbench/review/lineInlays";
import { editNote, setNote, useSelfReviewNotes, type SelfReviewNote } from "./selfReviewNotes";
import styles from "./ChangesToPush.module.css";

export const CHANGES_TO_PUSH_CONTEXT = "vcs.changesToPush";

/** What a Changes to push diff carries for self-review (`DiffData.context`). */
export type ChangesToPushContext = {
  kind: typeof CHANGES_TO_PUSH_CONTEXT;
  /** Where the notes are kept: the session, else the repository. */
  notes: string;
  /** The session whose agent's edits are marked. */
  task: string | null;
};

// Changed lines

const MAX_CELLS = 250_000;

/** 0-based lines of `next` that are not in a longest common subsequence with `prev`. */
export function changedLineOffsets(prev: string | null, next: string): number[] {
  const b = next.split("\n");
  const a = prev ? prev.split("\n") : [];
  if (!a.length || a.length * b.length > MAX_CELLS) return b.map((_, i) => i);
  const n = a.length;
  const m = b.length;
  const len: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      len[i]![j] = a[i] === b[j] ? len[i + 1]![j + 1]! + 1 : Math.max(len[i + 1]![j]!, len[i]![j + 1]!);
  const out: number[] = [];
  let i = 0;
  let j = 0;
  while (j < m) {
    if (i < n && a[i] === b[j]) {
      i++;
      j++;
    } else if (i < n && len[i + 1]![j]! >= len[i]![j + 1]!) i++;
    else out.push(j++);
  }
  return out;
}

/** 0-based lines of `text` that the edits wrote and that still read as they wrote them. */
export function agentChangedLines(text: string, edits: readonly AgentFileEdit[]): Set<number> {
  const lines = new Set<number>();
  for (const e of edits) {
    if (!e.newText?.trim()) continue;
    const at = text.indexOf(e.newText);
    if (at < 0) continue;
    const first = text.slice(0, at).split("\n").length - 1;
    for (const offset of changedLineOffsets(e.oldText, e.newText)) {
      if (e.newText.split("\n")[offset]?.trim()) lines.add(first + offset);
    }
  }
  return lines;
}

// The gutter

interface GutterState {
  notes: ReadonlySet<number>;
  agent: ReadonlySet<number>;
}

const setGutter = StateEffect.define<GutterState>();
const EMPTY: GutterState = { notes: new Set(), agent: new Set() };

const gutterField = StateField.define<GutterState>({
  create: () => EMPTY,
  update: (value, tr) => tr.effects.reduce((v, e) => (e.is(setGutter) ? e.value : v), value),
});

class NoteMarker extends GutterMarker {
  constructor(
    readonly note: boolean,
    readonly agent: boolean,
  ) {
    super();
  }
  override eq(other: GutterMarker) {
    return other instanceof NoteMarker && other.note === this.note && other.agent === this.agent;
  }
  override toDOM() {
    const dom = document.createElement("span");
    dom.className = "cm-selfReviewMarker";
    if (this.agent) {
      dom.classList.add("cm-selfReviewAgent");
      dom.title = tx("Changed by the agent after the pre-review");
    }
    if (this.note) dom.innerHTML = iconMarkup("review-comment", 12) ?? "";
    return dom;
  }
}

const NOTE = new NoteMarker(true, false);
const AGENT = new NoteMarker(false, true);
const BOTH = new NoteMarker(true, true);

const theme = EditorView.baseTheme({
  ".cm-selfReviewGutter": { width: "14px", cursor: "pointer" },
  ".cm-selfReviewGutter .cm-gutterElement": { display: "flex", alignItems: "center", justifyContent: "center" },
  ".cm-selfReviewGutter .cm-gutterElement:hover": { background: "var(--bg-hover)" },
  ".cm-selfReviewMarker": { display: "flex", alignItems: "center", height: "100%", color: "var(--accent)" },
  ".cm-selfReviewAgent": { boxShadow: "inset 2px 0 0 var(--warning)", paddingLeft: "3px" },
});

function selfReviewGutter(onLine: (line: number) => void): Extension {
  return [
    gutterField,
    theme,
    gutter({
      class: "cm-selfReviewGutter",
      markers: (view) => {
        const s = view.state.field(gutterField);
        const lines = [...new Set([...s.notes, ...s.agent])]
          .filter((l) => l >= 0 && l < view.state.doc.lines)
          .sort((a, b) => a - b);
        return RangeSet.of(
          lines.map((l) => {
            const marker = s.notes.has(l) && s.agent.has(l) ? BOTH : s.notes.has(l) ? NOTE : AGENT;
            return marker.range(view.state.doc.line(l + 1).from);
          }),
        );
      },
      domEventHandlers: {
        mousedown(view, block) {
          onLine(view.state.doc.lineAt(block.from).number - 1);
          return true;
        },
      },
    }),
  ];
}

// The note box

function NoteBox({ notes, path, line, note }: { notes: string; path: string; line: number; note?: SelfReviewNote }) {
  const t = useTx();
  const [text, setText] = useState(note?.text ?? "");
  const save = () => {
    setNote(notes, path, line, text);
    editNote(null);
  };
  return (
    <div className={styles.note}>
      <textarea
        className={styles.noteInput}
        aria-label={tx`Note on line ${line + 1}`}
        placeholder={tx("A note for yourself; it is never pushed")}
        value={text}
        rows={2}
        // oxlint-disable-next-line jsx-a11y/no-autofocus -- opened by a click on its line
        autoFocus
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape") editNote(null);
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) save();
        }}
      />
      <div className={styles.noteButtons}>
        <Button size="small" onClick={() => editNote(null)}>
          {t("Cancel")}
        </Button>
        <Button size="small" variant="primary" onClick={save}>
          {t("Save Note")}
        </Button>
      </div>
    </div>
  );
}

function NoteView({ notes, note }: { notes: string; note: SelfReviewNote }) {
  return (
    <div className={styles.note}>
      <span className={styles.noteText}>{note.text}</span>
      <IconButton
        icon="edit"
        title="Edit Note"
        size="small"
        onClick={() => editNote({ key: notes, path: note.path, line: note.line })}
      />
      <IconButton
        icon="trash"
        title="Delete Note"
        size="small"
        onClick={() => setNote(notes, note.path, note.line, "")}
      />
    </div>
  );
}

// The contribution

class SelfReviewDiff implements DiffViewerContribution {
  private host: DiffViewerHost | null = null;
  private readonly inlays = defineLineInlays();
  private readonly off: (() => void)[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private agentCache: { text: string; edits: number; last: string | null; lines: Set<number> } | null = null;

  constructor(
    private readonly data: DiffData,
    private readonly context: ChangesToPushContext,
  ) {
    this.off.push(useSelfReviewNotes.subscribe(() => this.push()));
    const agents = maybeAgentsService();
    // The conversation changes with every streamed word; its edits are read again once it settles.
    if (context.task && agents?.subscribeSessionCards)
      this.off.push(
        agents.subscribeSessionCards(() => {
          clearTimeout(this.timer);
          this.timer = setTimeout(() => this.push(), 500);
        }),
      );
  }

  extensions(pane: DiffPaneInfo): Extension {
    if (pane.side !== "right") return [];
    return [this.inlays.extension, selfReviewGutter((line) => this.open(line))];
  }

  attach(host: DiffViewerHost) {
    this.host = host;
    this.push();
    return () => {
      if (this.host === host) this.host = null;
    };
  }

  contextMenuItems(at: { side: "left" | "right"; line: number }) {
    if (at.side !== "right") return [];
    return [{ label: "Add a Note for Yourself", icon: "comment-add", run: () => this.open(at.line) }];
  }

  dispose() {
    clearTimeout(this.timer);
    this.off.forEach((f) => f());
    this.host = null;
  }

  private agentLines(text: string, edits: readonly AgentFileEdit[]): Set<number> {
    if (!edits.length) return new Set();
    const last = edits.at(-1)?.newText ?? null;
    const c = this.agentCache;
    if (c && c.text === text && c.edits === edits.length && c.last === last) return c.lines;
    this.agentCache = { text, edits: edits.length, last, lines: agentChangedLines(text, edits) };
    return this.agentCache.lines;
  }

  private open(line: number) {
    editNote({ key: this.context.notes, path: this.data.path, line });
  }

  private push() {
    const host = this.host;
    if (!host) return;
    const state = useSelfReviewNotes.getState();
    const notes = (state.byKey.get(this.context.notes) ?? []).filter((n) => n.path === this.data.path);
    const editing =
      state.editing?.key === this.context.notes && state.editing.path === this.data.path ? state.editing : null;
    const key = this.context.notes;
    const inlays: LineInlay[] = notes
      .filter((n) => n.line !== editing?.line)
      .map((n) => ({ key: `note:${n.id}`, line: n.line, content: <NoteView notes={key} note={n} /> }));
    if (editing) {
      const note = notes.find((n) => n.line === editing.line);
      inlays.push({
        key: `edit:${editing.line}`,
        line: editing.line,
        content: <NoteBox notes={key} path={this.data.path} line={editing.line} note={note} />,
      });
    }
    const edits = this.context.task
      ? (maybeAgentsService()?.editsAfterCard?.(this.context.task, "findings") ?? []).filter(
          (e) => e.path === this.data.path,
        )
      : [];
    const pane = host.panes().find((p) => p.side === "right");
    if (!pane) return;
    const agent = this.agentLines(pane.view.state.doc.toString(), edits);
    pane.view.dispatch({
      effects: [this.inlays.set(inlays), setGutter.of({ notes: new Set(notes.map((n) => n.line)), agent })],
    });
  }
}

/** Changes to push diffs: notes for yourself and the agent's late edits on the working side. */
export const selfReviewDiffProvider: DiffViewerProvider = {
  id: "vcs.selfReview",
  create(data) {
    const c = data.context as Partial<ChangesToPushContext> | undefined;
    if (c?.kind !== CHANGES_TO_PUSH_CONTEXT || typeof c.notes !== "string" || data.right.type !== "worktree")
      return null;
    return new SelfReviewDiff(data, { kind: CHANGES_TO_PUSH_CONTEXT, notes: c.notes, task: c.task ?? null });
  },
};
