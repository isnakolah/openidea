/** A few lines of a step's file around its last change, small and only to look at. */
import { memo, useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { previewColors } from "@/editor/lineTokens";
import { tokenSpans, type SourceToken } from "@/ui/tokenSpans";
import type { CodePage } from "./code";
import { tileRows } from "./tileRows";
import styles from "./Tile.module.css";

/** Bigger files are coloured by the lines shown alone. */
const MAX_PARSE = 100_000;

type Colors = (from: number, to: number) => SourceToken[];

function useColors(text: string, path: string): Colors | null {
  const [read, setRead] = useState<{ text: string; colors: Colors | null } | null>(null);
  useEffect(() => {
    let live = true;
    void previewColors(text, path).then((colors) => live && setRead({ text, colors }));
    return () => {
      live = false;
    };
  }, [text, path]);
  return read?.text === text ? read.colors : null;
}

/** `caret`: the line (0-based) being written now. */
export const TileCode = memo(function TileCode({ page, caret }: { page: CodePage; caret: number | null }) {
  const { rows, shown, from } = useMemo(() => tileRows(page), [page]);
  const whole = page.text.length <= MAX_PARSE;
  const source = whole ? page.text : shown;
  const colors = useColors(source, page.path);
  return (
    <div className={styles.code}>
      {rows.map(({ key, kind, line, text, at }) => {
        const here = kind !== "removed" && line === caret;
        // Where the row stands in the text that was coloured; a removed line is not in it.
        const start = whole ? at : at - from;
        return (
          <div key={key} className={clsx(styles.row, styles[kind], here && styles.here)} data-kind={kind}>
            {page.state !== "part" && <span className={styles.number}>{line + 1}</span>}
            <code className={styles.line}>
              {colors && kind !== "removed"
                ? tokenSpans(source, start, start + text.length, colors(start, start + text.length))
                : text}
              {here && <span className={styles.caret} />}
            </code>
          </div>
        );
      })}
    </div>
  );
});
