/** A JSON answer whose values can be picked, to check them or pass them on. */
import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import clsx from "clsx";
import { Button } from "@/ui";
import { isSecretName } from "../values";
import { jsonLines, type JsonLeaf } from "../jsonLines";
import styles from "./JsonView.module.css";

const SHOWN = 2_000;

const look = (value: string) =>
  value.startsWith('"') ? styles.text : /^(?:true|false|null)$/.test(value) ? styles.word : styles.number;

/** Whether an answer of this size is shown this way: beyond it, the plain text is quicker. */
export const pickable = (text: string) => text.length <= 400_000 && jsonLines(text) !== null;

export function JsonView({
  text,
  label,
  picked,
  onPick,
}: {
  text: string;
  label: string;
  picked: string | null;
  onPick: (leaf: JsonLeaf) => void;
}) {
  const lines = useMemo(() => jsonLines(text) ?? [], [text]);
  const [all, setAll] = useState(false);
  const [at, setAt] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const shown = all ? lines : lines.slice(0, SHOWN);
  const stop = at ?? picked ?? lines.find((l) => l.leaf)?.leaf?.path;
  const onKeyDown = (e: KeyboardEvent) => {
    const by = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!by || e.altKey || e.metaKey || e.ctrlKey) return;
    const leaves = [...box.current!.querySelectorAll<HTMLElement>("[data-path]")];
    const next = leaves[leaves.indexOf(document.activeElement as HTMLElement) + by];
    e.preventDefault();
    next?.focus();
  };
  return (
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- the arrows move between the values in it
    <div ref={box} className={styles.json} role="group" aria-label={label} onKeyDown={onKeyDown}>
      {shown.map((l, i) => (
        // oxlint-disable-next-line react/no-array-index-key -- a line is its place
        <div key={i} className={styles.line} style={{ paddingLeft: `${l.depth * 2}ch` }}>
          {l.key && (
            <>
              <span className={styles.key}>{l.key}</span>
              {": "}
            </>
          )}
          {l.leaf ? (
            <button
              type="button"
              data-path={l.leaf.path}
              tabIndex={l.leaf.path === stop ? 0 : -1}
              aria-pressed={l.leaf.path === picked}
              className={clsx(styles.value, look(l.leaf.value), l.leaf.path === picked && styles.picked)}
              onFocus={() => setAt(l.leaf!.path)}
              onClick={() => onPick(l.leaf!)}
            >
              {isSecretName(l.leaf.path) && l.leaf.value.startsWith('"') ? '"••••••••"' : l.leaf.value}
            </button>
          ) : (
            l.mark
          )}
          {l.comma && ","}
        </div>
      ))}
      {shown.length < lines.length && (
        <Button size="small" onClick={() => setAll(true)}>
          Show All
        </Button>
      )}
    </div>
  );
}
