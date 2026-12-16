/**
 * The line comments of a review not sent yet ("Your review of PR n"), under their lines in the
 * editor: "Draft", the comment, and a link to the session whose card posts it. The card publishes
 * its comments, as the user edits them, while it is active; nothing here writes anywhere.
 */
import { Compartment, type Extension } from "@codemirror/state";
import { EditorView, ViewPlugin } from "@codemirror/view";
import clsx from "clsx";
import { create } from "zustand";
import type { EditorDocContext } from "@/editor/api";
import { defineLineInlays, type LineInlay } from "@/workbench/review/lineInlays";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import styles from "./Review.module.css";

export interface LineDraft {
  id: string;
  /** The session whose card holds the comment. */
  task: string;
  /** Absolute path of the file. */
  path: string;
  /** 1-based line, as the card names it. */
  line: number;
  text: string;
}

/** The unsent line comments, by card (`cardKey`). */
export const useLineDrafts = create<{ byCard: ReadonlyMap<string, readonly LineDraft[]> }>(() => ({
  byCard: new Map(),
}));

const sameDrafts = (a: readonly LineDraft[] | undefined, b: readonly LineDraft[]) =>
  !!a &&
  a.length === b.length &&
  a.every((d, i) => {
    const o = b[i]!;
    return d.id === o.id && d.path === o.path && d.line === o.line && d.text === o.text && d.task === o.task;
  });

/** Sets the card's unsent line comments; an empty list (a sent or dismissed card) removes them. */
export function publishLineDrafts(card: string, drafts: readonly LineDraft[]) {
  useLineDrafts.setState((s) => {
    if (!drafts.length) {
      if (!s.byCard.has(card)) return s;
      const byCard = new Map(s.byCard);
      byCard.delete(card);
      return { byCard };
    }
    if (sameDrafts(s.byCard.get(card), drafts)) return s;
    return { byCard: new Map(s.byCard).set(card, drafts) };
  });
}

/** The drafts on `path`, as 0-based inlay lines within a document of `lineCount` lines. */
export function draftsOn(byCard: ReadonlyMap<string, readonly LineDraft[]>, path: string, lineCount: number) {
  const out: { draft: LineDraft; line: number }[] = [];
  for (const drafts of byCard.values())
    for (const d of drafts)
      if (d.path === path && d.line >= 1) out.push({ draft: d, line: Math.min(d.line, lineCount) - 1 });
  return out.sort((a, b) => a.line - b.line);
}

function DraftInlay({ draft }: { draft: LineDraft }) {
  const t = useTx();
  return (
    <div className={clsx(styles.inlay, styles.draftInlay)} data-review-draft={draft.id}>
      <div className={styles.draftRow}>
        <span className={styles.draftTag}>{t("Draft")}</span>
        <span className={styles.draftText}>{draft.text}</span>
        <button
          type="button"
          className={styles.draftLink}
          title={t("Your finding is not posted yet; Send review in the agent panel posts it")}
          onClick={() => void executeAction("agents.openTask", draft.task)}
        >
          {t("Post from the agent panel")}
        </button>
      </div>
    </div>
  );
}

const draftInlays = defineLineInlays();
const compartment = new Compartment();

class DraftsEditor {
  private installed = false;
  private destroyed = false;
  private readonly unsubscribe: () => void;

  constructor(
    readonly view: EditorView,
    readonly path: string,
  ) {
    this.unsubscribe = useLineDrafts.subscribe((s, prev) => {
      if (s.byCard !== prev.byCard) queueMicrotask(() => this.render());
    });
    queueMicrotask(() => this.render());
  }

  update() {}

  destroy() {
    this.destroyed = true;
    this.unsubscribe();
  }

  private render() {
    if (this.destroyed) return;
    const placed = draftsOn(useLineDrafts.getState().byCard, this.path, this.view.state.doc.lines);
    if (!placed.length && !this.installed) return;
    const inlays: LineInlay[] = placed.map(({ draft, line }) => ({
      key: `draft:${draft.id}`,
      line,
      content: <DraftInlay draft={draft} />,
    }));
    const effects = [];
    if (!this.installed) {
      this.installed = true;
      effects.push(compartment.reconfigure(draftInlays.extension));
    }
    effects.push(draftInlays.set(inlays));
    this.view.dispatch({ effects });
  }
}

/** The editor contribution: a file editor shows the unsent review comments on its lines. */
export function reviewDraftsEditorExtension(ctx: EditorDocContext): Extension {
  if (ctx.virtual || ctx.doc < 0) return [];
  return [compartment.of([]), ViewPlugin.define((view) => new DraftsEditor(view, ctx.path))];
}
