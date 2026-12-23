/** A unified diff as it reads: one column, both line numbers in place, coloured like the editor. */
import clsx from "clsx";
import { useEffect, useMemo, useState } from "react";
import { previewColors } from "@/editor/lineTokens";
import { useTx } from "@/platform/i18n";
import { Button } from "@/ui";
import { tokenSpans, type SourceToken } from "@/ui/tokenSpans";
import type { PatchFile, PatchHunk } from "./patch";
import styles from "./PatchView.module.css";

type Colors = ((from: number, to: number) => SourceToken[]) | null;

/** Colours by one parse of the shown lines: parts of a file, so an open comment above them is not known. */
function useColors(text: string, path: string): Colors {
  const [colors, setColors] = useState<{ text: string; colors: Colors } | null>(null);
  useEffect(() => {
    let live = true;
    void previewColors(text, path).then((c) => live && setColors({ text, colors: c }));
    return () => {
      live = false;
    };
  }, [text, path]);
  return colors?.text === text ? colors.colors : null;
}

function Hunk({ hunk, path, asked }: { hunk: PatchHunk; path: string; asked?: number }) {
  const tx = useTx();
  const { text, starts } = useMemo(() => {
    const at: number[] = [];
    let next = 0;
    for (const l of hunk.lines) {
      at.push(next);
      next += l.text.length + 1;
    }
    return { text: hunk.lines.map((l) => l.text).join("\n"), starts: at };
  }, [hunk]);
  const colors = useColors(text, path);
  return (
    <>
      {hunk.skipped > 0 && (
        <div className={styles.skipped}>
          {hunk.skipped === 1 ? tx("1 line not shown") : tx`${hunk.skipped} lines not shown`}
        </div>
      )}
      {hunk.lines.map((line, i) => {
        const start = starts[i]!;
        const end = start + line.text.length;
        return (
          <div
            // oxlint-disable-next-line react/no-array-index-key -- lines repeat; position in the patch is the identity
            key={i}
            className={clsx(
              styles.line,
              styles[line.kind],
              asked !== undefined && line.after === asked && styles.asked,
            )}
            data-line={line.after ?? undefined}
          >
            <span className={styles.number}>{line.after ?? line.before}</span>
            <span className={styles.sign} aria-label={line.kind === "same" ? undefined : tx(line.kind)}>
              {line.kind === "added" ? "+" : line.kind === "removed" ? "−" : ""}
            </span>
            <code>{colors ? tokenSpans(text, start, end, colors(start, end), `${i}:`) : line.text}</code>
          </div>
        );
      })}
    </>
  );
}

/** Lines of one file drawn before the reader asks for the rest. */
const LIMIT = 600;

/** `asked`: the line a link came for, 1-based and in the file after the change. */
export function PatchView({ file, asked }: { file: PatchFile; asked?: number }) {
  const tx = useTx();
  const [all, setAll] = useState(false);
  const lines = file.hunks.reduce((n, h) => n + h.lines.length, 0);
  if (file.binary) return <div className={styles.empty}>{tx("Not a text file")}</div>;
  if (!lines) return <div className={styles.empty}>{tx("Only its name or its rights changed")}</div>;
  if (lines > LIMIT && !all && asked === undefined)
    return (
      <div className={styles.empty}>
        {tx`${lines} changed lines`}{" "}
        <Button size="small" onClick={() => setAll(true)}>
          {tx("Show Them")}
        </Button>
      </div>
    );
  return (
    <div className={styles.patch} role="group" aria-label={file.path}>
      <div>
        {file.hunks.map((hunk, i) => (
          // oxlint-disable-next-line react/no-array-index-key -- position in the patch is the identity
          <Hunk key={i} hunk={hunk} path={file.path} asked={asked} />
        ))}
      </div>
    </div>
  );
}
