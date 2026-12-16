/** A button that opens every endpoint of the project, found by typing. */
import { useState, type KeyboardEvent } from "react";
import clsx from "clsx";
import { Button, Popup, SearchField, T } from "@/ui";
import type { EndpointEntry } from "@/workbench/contributions";
import { routeName } from "../cover";
import { entries } from "../project";
import { Method } from "./Parts";
import styles from "./PickEndpoint.module.css";

/** `todo post` finds `POST /api/v1/todos`. */
export const matching = (list: readonly EndpointEntry[], query: string): EndpointEntry[] => {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return list.filter((e) => words.every((w) => routeName(e).toLowerCase().includes(w)));
};

export function PickEndpoint({
  label,
  icon,
  onPick,
}: {
  label: string;
  icon?: string;
  onPick: (e: EndpointEntry) => void;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const found = anchor ? matching(entries(), query) : [];
  const close = () => {
    setAnchor(null);
    setQuery("");
    setAt(0);
  };
  const pick = (e: EndpointEntry | undefined) => {
    if (!e) return;
    close();
    onPick(e);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const go = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (go && found.length) {
      e.preventDefault();
      setAt((at + go + found.length) % found.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      pick(found[at]);
    }
  };
  return (
    <>
      <Button
        icon={icon}
        size="small"
        aria-haspopup="dialog"
        aria-expanded={!!anchor}
        onClick={(e) => (anchor ? close() : setAnchor(e.currentTarget))}
      >
        {label}
      </Button>
      <Popup open={!!anchor} anchor={anchor} onClose={close}>
        {/* oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- the arrows move in the list while the field has focus */}
        <div className={styles.chooser} onKeyDown={onKeyDown}>
          <SearchField
            autoFocus
            value={query}
            onChange={(q) => {
              setQuery(q);
              setAt(0);
            }}
            placeholder="Search endpoints"
            aria-label="Search endpoints"
          />
          <div className={styles.list} role="listbox" aria-label={label}>
            {found.map((e, i) => (
              <button
                key={`${routeName(e)}${e.path}:${e.line}`}
                ref={i === at ? (el) => el?.scrollIntoView({ block: "nearest" }) : undefined}
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected={i === at}
                className={clsx(styles.row, i === at && styles.on)}
                onMouseEnter={() => setAt(i)}
                onClick={() => pick(e)}
              >
                <Method method={e.method} className={styles.verb} />
                <span className={styles.path}>{e.url}</span>
              </button>
            ))}
            {!found.length && (
              <div className={styles.none}>
                <T>No endpoints match</T>
              </div>
            )}
          </div>
        </div>
      </Popup>
    </>
  );
}
