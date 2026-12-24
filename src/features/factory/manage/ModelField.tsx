/** One model to choose: those of the account, the one that is not there any more, and any other by its id. */
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { useTx } from "@/platform/i18n";
import { Icon, Input, Select, type SelectOption } from "@/ui";
import { notAvailable } from "../shared/models";
import styles from "./TeamPage.module.css";

/** No model is called this. */
const OTHER = "\u2026other";
const LONGEST = 80;

/** A model id as typed, or `null` for what can't be one. */
export function idIn(text: string): string | null {
  const id = text.trim();
  return id && id.length <= LONGEST && !/\s/.test(id) ? id : null;
}

interface ModelFieldProps {
  /** Already translated. */
  label: string;
  value: string;
  /** Stands for no model. */
  none: string;
  models: readonly string[];
  nameOf: (model: string) => string;
  isMissing: (model: string) => boolean;
  onChange: (model: string) => void;
}

export function ModelField({ label, value, none, models, nameOf, isMissing, onChange }: ModelFieldProps) {
  const tx = useTx();
  const id = useId();
  const [text, setText] = useState<string | null>(null);
  const back = useRef(false);
  /** Taking the field away blurs it, which must not keep what Esc gave up. */
  const left = useRef(false);
  const typing = text !== null;
  useEffect(() => {
    if (typing || !back.current) return;
    back.current = false;
    document.getElementById(id)?.focus({ preventScroll: true });
  }, [typing, id]);

  if (typing) {
    const typed = idIn(text);
    const wrong = text.trim() !== "" && typed === null;
    const leave = (to: string | null) => {
      if (left.current) return;
      left.current = true;
      if (to && to !== value) onChange(to);
      setText(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.nativeEvent.isComposing || e.metaKey || e.ctrlKey || (e.key !== "Enter" && e.key !== "Escape")) return;
      // The page would save or leave the form.
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Enter" && !typed) return;
      back.current = true;
      leave(e.key === "Enter" ? typed : null);
    };
    return (
      <Input
        autoFocus
        className={styles.typed}
        aria-label={label}
        placeholder={tx("Model id")}
        title={wrong ? tx("A model id has no spaces") : undefined}
        spellCheck={false}
        maxLength={LONGEST}
        invalid={wrong}
        aria-invalid={wrong}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKeyDown}
        onBlur={() => leave(typed)}
      />
    );
  }

  const missing = isMissing(value);
  const options: SelectOption[] = [
    { value: "", label: none },
    ...models.map((m) => ({
      value: m,
      label: nameOf(m),
      keywords: m,
      verbatim: true,
      ...(isMissing(m) && { icon: "warning", detail: notAvailable(), verbatimDetail: true }),
    })),
    { value: OTHER, label: "Other…" },
  ];
  return (
    <Select
      id={id}
      aria-label={label}
      aria-description={missing ? notAvailable() : undefined}
      title={missing ? notAvailable() : undefined}
      value={value}
      options={options}
      renderValue={
        missing
          ? () => (
              <span className={styles.missing}>
                <Icon name="warning" size={14} />
                <span>{nameOf(value)}</span>
              </span>
            )
          : undefined
      }
      searchable
      searchPlaceholder="Find or type a model"
      customOption={(query) => ({ value: query, label: query, verbatim: true, disabled: !idIn(query) })}
      onChange={(to) => {
        if (to !== OTHER) return onChange(to);
        left.current = false;
        setText("");
      }}
    />
  );
}
