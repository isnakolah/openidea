/**
 * ⌥-click on a code-symbol link: a peek card with the language, path and line, Open and Close,
 * the lines around the symbol coloured by the editor's highlighter (skipped spans as ⋯, the
 * linked lines highlighted), and whether the link still matches the code.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import clsx from "clsx";
import { codeHighlighter, languageForPath, type CodeToken } from "@/editor/lsp/markdown";
import { tx } from "@/platform/i18n";
import { Button, IconButton, Popup } from "@/ui";
import { tokenSpans } from "@/ui/tokenSpans";
import type { SymbolLink } from "./symbolLinks";
import { ideResolveDeps, type SymbolResolution } from "./symbolResolve";
import styles from "./Reading.module.css";

export type PeekRow = { line: number } | { gap: true };

/** Bigger files show their lines plain (the editor's whole-file parse cap). */
const MAX_HIGHLIGHT = 500_000;

/** Lines a peek shows at most. */
const PEEK_LINES = 14;

/**
 * The rows a peek shows of a file with `count` lines for the linked lines `start`–`end`: a little
 * context around them, and for a range longer than fits its first and last lines with a ⋯ between.
 */
export function peekRows(count: number, start: number, end: number, max = PEEK_LINES): PeekRow[] {
  if (count <= 0) return [];
  const first = Math.min(Math.max(0, start), count - 1);
  const last = Math.min(Math.max(first, end), count - 1);
  const rows: PeekRow[] = [];
  const range = (from: number, to: number) => {
    for (let l = Math.max(0, from); l <= Math.min(count - 1, to); l++) rows.push({ line: l });
  };
  if (last - first + 1 <= max - 3) {
    const before = Math.min(2, first);
    range(first - before, Math.min(count - 1, Math.max(last + 2, first - before + max - 1)));
  } else {
    const half = Math.floor((max - 1) / 2);
    range(first, first + half - 1);
    rows.push({ gap: true });
    range(last - (max - 1 - half) + 1, last);
  }
  return rows;
}

function lineOffsets(text: string): number[] {
  const out = [0];
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) out.push(i + 1);
  return out;
}

export function SymbolPeek({
  link,
  resolution,
  anchor,
  displayPath,
  onOpen,
  onClose,
}: {
  link: SymbolLink;
  resolution: SymbolResolution | undefined;
  anchor: HTMLElement;
  /** The path as the card shows it (relative to the project). */
  displayPath: (path: string) => string;
  onOpen: (path: string, line: number) => void;
  onClose: () => void;
}) {
  const target =
    resolution && resolution.status !== "stale"
      ? { path: resolution.path, line: resolution.line }
      : { path: link.path, line: link.line };
  const end = target.line + ((link.endLine ?? link.line) - link.line);
  const [file, setFile] = useState<{
    path: string;
    text: string | null;
    tokens: CodeToken[] | null;
  } | null>(null);
  useEffect(() => {
    let alive = true;
    void ideResolveDeps.readText(target.path).then(async (text) => {
      if (!alive) return;
      setFile({ path: target.path, text, tokens: null });
      if (text === null || text.length > MAX_HIGHLIGHT) return;
      const highlight = await codeHighlighter(text, languageForPath(target.path)).catch(() => null);
      if (alive && highlight) setFile({ path: target.path, text, tokens: highlight(0, text.length) });
    });
    return () => {
      alive = false;
    };
  }, [target.path]);
  const loaded = file?.path === target.path ? file : null;
  const body = useMemo((): ReactNode => {
    if (!loaded) return null;
    if (loaded.text === null) return <div className={styles.peekEmpty}>{tx("The file can't be read.")}</div>;
    const text = loaded.text;
    const offsets = lineOffsets(text);
    const rows = peekRows(offsets.length, target.line, end);
    return rows.map((row) => {
      if ("gap" in row)
        return (
          // A peek has at most one gap.
          <div key="gap" className={clsx(styles.peekLine, styles.peekGap)} aria-hidden>
            <span className={styles.peekNumber} />⋯
          </div>
        );
      const from = offsets[row.line]!;
      const to = Math.max(from, (offsets[row.line + 1] ?? text.length + 1) - 1);
      const marked = row.line >= target.line && row.line <= end;
      return (
        <div key={row.line} className={clsx(styles.peekLine, marked && styles.peekMarked)}>
          <span className={styles.peekNumber}>{row.line + 1}</span>
          {tokenSpans(text, from, to, loaded.tokens, `${row.line}:`)}
        </div>
      );
    });
  }, [loaded, target.line, end]);

  const status = resolution?.status ?? "pending";
  const statusText =
    status === "found"
      ? tx("Matches the code now")
      : status === "moved"
        ? target.path === link.path
          ? tx`Moved from line ${link.line + 1} to ${target.line + 1}`
          : tx`Moved to ${displayPath(target.path)}`
        : status === "stale"
          ? tx("Not found in the code now; showing where it was")
          : tx("Checking the code…");
  const language = languageForPath(target.path);

  return (
    <Popup
      open
      onClose={onClose}
      anchor={anchor}
      placement="bottom-start"
      offset={6}
      role="dialog"
      aria-label={tx`Peek: ${link.symbol}`}
      className={styles.peek}
      autoFocus
      restoreFocus
    >
      <div className={styles.peekHeader}>
        {language && <span className={styles.peekLanguage}>{language}</span>}
        <span className={styles.peekPath}>{displayPath(target.path)}</span>
        <span className={styles.peekLineNo}>:{target.line + 1}</span>
        <span className={styles.peekSpacer} />
        <Button size="small" variant="primary" onClick={() => onOpen(target.path, target.line)} data-autofocus>
          Open
        </Button>
        <IconButton icon="close" size="small" title="Close" shortcut="Esc" onClick={onClose} />
      </div>
      <div className={styles.peekBody}>{body}</div>
      <div className={styles.peekFooter}>
        <span className={styles.peekDot} data-status={status} />
        <span className={styles.peekStatus}>
          {statusText}
          {link.note && ` · ${link.note}`}
        </span>
      </div>
    </Popup>
  );
}
