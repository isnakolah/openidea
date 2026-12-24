/** A request's text with the real values in place of its `{{names}}`. The file keeps the names. */
import { useState, type ComponentProps, type ReactNode } from "react";
import clsx from "clsx";
import { tx } from "@/platform/i18n";
import { Input } from "@/ui";
import type { FlowStep } from "../flowFile";
import { whereFrom, withValues, type Value } from "../values";
import styles from "./Values.module.css";

export interface Known {
  values: ReadonlyMap<string, Value>;
  steps: readonly Pick<FlowStep, "title">[];
}

/** `{{orderId}} from 1, Create an order`; a missing one says that too. */
const told = (v: Value, steps: Known["steps"]) =>
  `{{${v.name}}} ${v.text === null ? tx`no value yet, ${whereFrom(v, steps)}` : whereFrom(v, steps)}`;

function pieces(text: string, { values, steps }: Known): ReactNode[] {
  return withValues(text, values).map((p, i) =>
    p.value ? (
      <span
        // oxlint-disable-next-line react/no-array-index-key -- pieces are their place
        key={i}
        className={clsx(styles.value, p.value.text === null && styles.missing)}
        title={told(p.value, steps)}
      >
        {p.text}
      </span>
    ) : (
      p.text
    ),
  );
}

/** Where the end of an address starts: its last part, with the query. */
const tailAt = (url: string): number => {
  const path = url.replace(/[?#].*$/, "");
  const at = path.lastIndexOf("/");
  return at > 0 && !path.slice(at).includes("}}") === !path.slice(at).includes("{{") ? at : url.length;
};

/** One line of an address: too long, it is cut in the middle, and the tooltip has all of it. */
export function UrlValues({ url, known, className }: { url: string; known: Known; className?: string }) {
  const at = tailAt(url);
  const whole = withValues(url, known.values)
    .map((p) => p.text)
    .join("");
  return (
    <span className={clsx(styles.url, className)} title={whole}>
      <span className={styles.start}>{pieces(url.slice(0, at), known)}</span>
      {at < url.length && <span className={styles.end}>{pieces(url.slice(at), known)}</span>}
    </span>
  );
}

const NAMED = /\{\{\s*[\w.-]+\s*\}\}/;

/** A field that shows the values while nobody types in it, and the `{{names}}` while someone does. */
export function ValueInput({
  known,
  className,
  ...props
}: ComponentProps<typeof Input> & { value: string; known?: Known }) {
  const [typing, setTyping] = useState(false);
  const shows = !!known && !typing && NAMED.test(props.value);
  return (
    <span
      className={clsx(styles.field, className)}
      title={
        shows
          ? withValues(props.value, known.values)
              .flatMap((p) => (p.value ? [told(p.value, known.steps)] : []))
              .join("\n")
          : undefined
      }
    >
      <Input
        {...props}
        mono
        className={clsx(styles.input, shows && styles.covered)}
        onFocus={(e) => {
          setTyping(true);
          props.onFocus?.(e);
        }}
        onBlur={(e) => {
          setTyping(false);
          props.onBlur?.(e);
        }}
      />
      {shows && (
        <span aria-hidden className={styles.cover}>
          {pieces(props.value, known)}
        </span>
      )}
    </span>
  );
}

/** A value on its own: `"o-7"`, or that there is none yet. */
export function ValueChip({ value }: { value: Value }) {
  return value.text === null ? (
    <span className={clsx(styles.chip, styles.none)}>{tx("no value yet")}</span>
  ) : (
    <span className={styles.chip} title={value.secret ? tx("Hidden: it looks like a secret") : value.text}>
      {value.text}
    </span>
  );
}
