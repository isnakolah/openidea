/** Parts of a file as the editor colours them: around where a test failed, or with what the tests covered. */
import clsx from "clsx";
import { useEffect, useMemo, useState } from "react";
import { previewColors } from "@/editor/lineTokens";
import { tokenSpans } from "@/ui/tokenSpans";
import type { Mark } from "./coverage";
import styles from "./checks.module.css";

type Colours = Awaited<ReturnType<typeof previewColors>>;

const COVER: Record<Mark, string | undefined> = {
  covered: styles.covered,
  partial: styles.partial,
  uncovered: styles.uncovered,
};
export function CodeLines({
  path,
  text,
  windows,
  hit,
  marks,
  label,
}: {
  path: string;
  text: string;
  /** 0-based, both ends included. */
  windows: readonly { from: number; to: number }[];
  /** The line it failed at. */
  hit?: number | null;
  marks?: ReadonlyMap<number, Mark>;
  label: string;
}) {
  const [colours, setColours] = useState<{ text: string; of: Colours } | null>(null);
  const lines = useMemo(() => {
    const out: { start: number; text: string }[] = [];
    let from = 0;
    for (const line of text.split("\n")) {
      out.push({ start: from, text: line.replace(/\r$/, "") });
      from += line.length + 1;
    }
    return out;
  }, [text]);
  useEffect(() => {
    let live = true;
    void previewColors(text, path).then((of) => live && setColours({ text, of }));
    return () => {
      live = false;
    };
  }, [text, path]);
  const known = colours?.text === text ? colours.of : null;
  return (
    <div className={styles.code} role="group" aria-label={label} tabIndex={0}>
      {windows.map(({ from, to }, i) => (
        <div key={from} className={clsx(styles.part, i > 0 && styles.next)}>
          {lines.slice(from, to + 1).map((line, n) => {
            const at = from + n;
            const mark = marks?.get(at);
            return (
              <div key={at} className={clsx(styles.line, at === hit && styles.hit)} data-line={at + 1} data-mark={mark}>
                {marks && <i aria-hidden="true" className={mark && COVER[mark]} />}
                <b>{at + 1}</b>
                <span>
                  {tokenSpans(
                    text,
                    line.start,
                    line.start + line.text.length,
                    known?.(line.start, line.start + line.text.length) ?? null,
                  )}
                </span>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
