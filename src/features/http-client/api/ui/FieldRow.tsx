/** One value of a request, with the control that fits its kind. */
import type { CSSProperties } from "react";
import clsx from "clsx";
import { tx } from "@/platform/i18n";
import { EditableCombo, IconButton, Select } from "@/ui";
import type { Field } from "../openapi";
import { whereFrom } from "../values";
import { ValueInput, type Known } from "./Values";
import styles from "./Form.module.css";

/** A label column wide enough for these names, as far as the panel can spare it. */
export function labelWidth(fields: readonly Pick<Field, "name" | "required">[]): CSSProperties {
  const longest = Math.max(0, ...fields.map((f) => f.name.length + (f.required ? 1.5 : 0)));
  return { "--label": `${Math.min(120, Math.max(72, Math.ceil(longest * 7.8)))}px` } as CSSProperties;
}

export function FieldRow({
  field,
  name,
  value,
  problem,
  onChange,
  onSubmit,
  onRemove,
  known,
}: {
  field: Field;
  /** What it is called where its label is only a number. */
  name?: string;
  value: string;
  problem?: string;
  onChange: (text: string) => void;
  onSubmit: () => void;
  /** An item of a list can go. */
  onRemove?: () => void;
  /** Shows the value a `{{name}}` stands for, and where it is from. */
  known?: Known;
}) {
  const label = field.name || tx("Body");
  const common = { "aria-label": name ?? label };
  const invalid = problem !== undefined;
  const control =
    field.kind === "boolean" ? (
      <Select
        {...common}
        value={value}
        options={[
          ...(field.required ? [] : [{ value: "", label: "Not sent" }]),
          { value: "true", label: "true", verbatim: true },
          { value: "false", label: "false", verbatim: true },
        ]}
        onChange={onChange}
      />
    ) : field.choices.length ? (
      <EditableCombo
        {...common}
        liveEdit
        value={value}
        invalid={invalid}
        options={field.choices.map((c) => ({ value: c, label: c, verbatim: true }))}
        onChange={onChange}
      />
    ) : (
      <ValueInput
        {...common}
        known={known}
        className={styles.control}
        value={value}
        invalid={invalid}
        placeholder={field.required ? tx("Required") : field.example}
        title={field.description || undefined}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            e.stopPropagation();
            onSubmit();
          }
        }}
      />
    );
  const only = /^\{\{\s*([\w.-]+)\s*\}\}$/.exec(value)?.[1];
  const given = only === undefined ? undefined : known?.values.get(only);
  return (
    <div className={styles.field}>
      <span className={clsx(styles.label, styles.name, styles.mono)} title={field.description || label}>
        <span>{label}</span>
        {field.required && (
          <span className={styles.required} aria-label={tx("Required")}>
            *
          </span>
        )}
      </span>
      {onRemove ? (
        <span className={styles.withRemove}>
          {control}
          <IconButton icon="trash" size="small" title={tx`Remove ${name ?? label}`} onClick={onRemove} />
        </span>
      ) : (
        control
      )}
      {given && (
        <span className={styles.given}>
          {given.text === null
            ? tx`no value yet, ${whereFrom(given, known!.steps)}`
            : whereFrom(given, known!.steps)}
        </span>
      )}
      {problem && <span className={styles.problem}>{problem}</span>}
    </div>
  );
}
