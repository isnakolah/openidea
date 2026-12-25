/** The checks of a request as rows: what, how, expected. */
import { tx } from "@/platform/i18n";
import { Button, EditableCombo, IconButton, Input, Select } from "@/ui";
import { CHECK_OPS, fieldSubject, opTakesValue, type Check, type CheckOp } from "../flowFile";
import styles from "./Form.module.css";

const OPS: Record<CheckOp, string> = {
  is: "is",
  isNot: "is not",
  isSet: "is set",
  isNotSet: "is not set",
  contains: "contains",
  matches: "matches",
  greater: "is over",
  less: "is under",
  count: "has items",
};

const isJson = (text: string) => {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
};

/** What someone typed as the value a check compares: `Write it` is the text `"Write it"`. */
export const literalOf = (text: string): string =>
  /^\{\{.*\}\}$/.test(text.trim()) || isJson(text.trim()) ? text.trim() : JSON.stringify(text);
/** And back: text without its quotes, unless it would read as something else. */
export const plainOf = (value: string): string => {
  if (!/^".*"$/s.test(value) || !isJson(value)) return value;
  const text = JSON.parse(value) as string;
  return isJson(text) ? value : text;
};

/** The paths of an answer a check can be about: `id`, `data[0].title`. */
export function subjectsOf(body: unknown, at = "", depth = 0): string[] {
  if (depth > 3 || typeof body !== "object" || body === null) return [];
  if (Array.isArray(body)) return [at, ...subjectsOf(body[0], `${at}[0]`, depth + 1)].filter(Boolean);
  return Object.entries(body).flatMap(([k, v]) => {
    const path = /^[A-Za-z_$][\w$]*$/.test(k) ? (at ? `${at}.${k}` : k) : `${at}[${JSON.stringify(k)}]`;
    return [path, ...subjectsOf(v, path, depth + 1)].map((p) => (at ? p : fieldSubject(p)));
  });
}

const NONE: readonly string[] = [];

export function CheckRow({
  check: c,
  subjects = NONE,
  onChange,
  onRemove,
}: {
  check: Check;
  subjects?: readonly string[];
  onChange: (check: Check) => void;
  onRemove: () => void;
}) {
  const options = [...new Set(["status", ...subjects])].map((value) => ({ value, label: value, verbatim: true }));
  return (
    <div className={styles.checkRow}>
      <EditableCombo
        value={c.subject}
        options={options}
        aria-label="Field"
        onChange={(subject) => onChange({ ...c, subject })}
      />
      <Select
        value={c.op}
        aria-label="Comparison"
        options={CHECK_OPS.map((op) => ({ value: op, label: OPS[op] }))}
        onChange={(op) => onChange({ ...c, op, value: opTakesValue(op) ? c.value || '""' : "" })}
      />
      {opTakesValue(c.op) ? (
        <Input
          mono
          aria-label="Expected value"
          value={plainOf(c.value)}
          onChange={(e) => onChange({ ...c, value: literalOf(e.target.value) })}
        />
      ) : (
        <span />
      )}
      <IconButton icon="close" size="small" title="Remove Check" onClick={onRemove} />
    </div>
  );
}

export function ChecksEditor({
  checks,
  onChange,
  subjects = NONE,
}: {
  checks: readonly Check[];
  onChange: (checks: Check[]) => void;
  /** Fields of the last answer. */
  subjects?: readonly string[];
}) {
  return (
    <div className={styles.checks} role="group" aria-label={tx("Checks")}>
      {checks.map((c, i) => (
        <CheckRow
          // oxlint-disable-next-line react/no-array-index-key -- two checks may be equal while one is being typed
          key={i}
          check={c}
          subjects={subjects}
          onChange={(check) => onChange(checks.map((x, at) => (at === i ? check : x)))}
          onRemove={() => onChange(checks.filter((_, at) => at !== i))}
        />
      ))}
      <div>
        <Button
          size="small"
          variant="ghost"
          icon="plus"
          onClick={() =>
            onChange([
              ...checks,
              checks.some((c) => c.subject === "status")
                ? {
                    subject: subjects.find((s) => !checks.some((c) => c.subject === s)) ?? "id",
                    op: "isSet",
                    value: "",
                  }
                : { subject: "status", op: "is", value: "200" },
            ])
          }
        >
          Add Check
        </Button>
      </div>
    </div>
  );
}
