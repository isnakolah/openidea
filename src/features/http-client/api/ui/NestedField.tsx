/** An object or a list in the request form: its fields as rows, folded or as JSON. */
import { useEffect, useRef, useState } from "react";
import { tx } from "@/platform/i18n";
import { Icon, IconButton } from "@/ui";
import { blankOf, printJson, readJson, shown, typed } from "../form";
import { childrenOf, isList, isNested, newItem, problemAt, summaryOf, type Path } from "../nested";
import { itemOf, type Field } from "../openapi";
import { FieldRow, labelWidth } from "./FieldRow";
import { SourceEditor } from "./SourceEditor";
import styles from "./Form.module.css";

/** Longer lists start with their items folded. */
const OPEN_ITEMS = 2;

interface Props {
  field: Field;
  value: unknown;
  path: Path;
  rejected: Readonly<Record<string, string>>;
  /** Undefined takes the value out. */
  onChange: (path: Path, value: unknown) => void;
  onSubmit: () => void;
  /** In a list longer than `OPEN_ITEMS`. */
  folded?: boolean;
}

export function NestedField({ field, value, path, rejected, onChange, onSubmit, folded = false }: Props) {
  const inside = problemAt(rejected, path, true);
  const [open, setOpen] = useState<boolean | null>(null);
  const [asJson, setAsJson] = useState(false);
  const label = field.name;
  const item = typeof path.at(-1) === "number";
  const sent = value !== undefined && value !== null;
  const list = isList(value) ? value : null;
  const takesItems = list !== null || (!!field.shape && itemOf(field.shape) !== null);
  const children = childrenOf(field, value);
  // What the API refused is in view, until it is folded by hand.
  const shows = sent && (asJson || (open ?? (inside !== undefined || !folded)));
  const problem = problemAt(rejected, path) ?? (shows ? undefined : inside);
  const add = () => {
    setOpen(true);
    if (takesItems) onChange(path, [...(list ?? []), newItem(field, list ?? [])]);
    else onChange(path, blankOf(field));
  };
  const summary = sent ? (item && shows ? "" : summaryOf(value)) : tx("not sent");
  return (
    <div className={styles.nested} role="group" aria-label={item ? tx`Item ${label}` : label}>
      <div className={styles.nestedHead}>
        <button
          type="button"
          className={styles.nestedToggle}
          aria-expanded={shows}
          disabled={!sent}
          title={field.description || label}
          onClick={() => {
            setAsJson(false);
            setOpen(!shows);
          }}
        >
          <Icon name={shows ? "chevron-down" : "chevron-right"} size={16} />
          <span className={styles.mono}>{label}</span>
          {field.required && (
            <span className={styles.required} aria-label={tx("Required")}>
              *
            </span>
          )}
          <span className={styles.nestedNote}>{summary}</span>
        </button>
        {(takesItems || !sent) && <IconButton icon="plus" size="small" title={tx`Add to ${label}`} onClick={add} />}
        {sent && !item && (
          <IconButton
            icon="edit"
            size="small"
            title="Edit as JSON"
            pressed={asJson}
            onClick={() => setAsJson(!asJson)}
          />
        )}
        {sent && (item || !field.required) && (
          <IconButton icon="trash" size="small" title={tx`Remove ${label}`} onClick={() => onChange(path, undefined)} />
        )}
      </div>
      {problem && <span className={styles.nestedProblem}>{problem}</span>}
      {shows &&
        (asJson ? (
          <JsonValue value={value} label={label} onChange={(v) => onChange(path, v)} onSubmit={onSubmit} />
        ) : (
          children.length > 0 && (
            <div className={styles.nestedBody} style={labelWidth(children.map((c) => c.field))}>
              {children.map((c) => {
                const at = [...path, c.key];
                return isNested(c.field, c.value) ? (
                  <NestedField
                    key={c.key}
                    field={c.field}
                    value={c.value}
                    path={at}
                    rejected={rejected}
                    folded={list !== null && list.length > OPEN_ITEMS}
                    onChange={onChange}
                    onSubmit={onSubmit}
                  />
                ) : (
                  <FieldRow
                    key={c.key}
                    field={c.field}
                    name={list ? tx`${label} ${c.field.name}` : undefined}
                    value={shown(c.value)}
                    problem={problemAt(rejected, at)}
                    onChange={(text) => onChange(at, typed(text, c.field) ?? (list ? "" : undefined))}
                    onRemove={list ? () => onChange(at, undefined) : undefined}
                    onSubmit={onSubmit}
                  />
                );
              })}
            </div>
          )
        ))}
    </div>
  );
}

const LINE = 18;
/** Tall enough for what is in it, within reason. */
export const jsonHeight = (text: string) => Math.min(320, Math.max(5, text.split("\n").length + 1) * LINE);

/** One value as JSON. Half-typed text stays here until it can be read. */
function JsonValue({
  value,
  label,
  onChange,
  onSubmit,
}: {
  value: unknown;
  label: string;
  onChange: (value: unknown) => void;
  onSubmit: () => void;
}) {
  const outside = printJson(value);
  const [text, setText] = useState(outside);
  const told = useRef(outside);
  useEffect(() => {
    // Changed by something else (Fill It In): shown as it is now.
    if (outside === told.current) return;
    told.current = outside;
    setText(outside);
  }, [outside]);
  const bad = readJson(text) === undefined;
  return (
    <>
      <div className={styles.text} style={{ height: jsonHeight(text) }}>
        <SourceEditor
          value={text}
          language="json"
          path={`${label}.json`}
          label={label}
          onChange={(next) => {
            setText(next);
            const read = readJson(next);
            if (read === undefined) return;
            told.current = printJson(read);
            onChange(read);
          }}
          onSubmit={onSubmit}
        />
      </div>
      {bad && <span className={styles.nestedProblem}>{tx("Not valid JSON yet. The last valid value is sent.")}</span>}
    </>
  );
}
