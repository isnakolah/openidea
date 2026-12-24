/**
 * The box a comment is written in, under a task and under a review: the words, the files that go
 * with them, where they go, and Improve With Claude. Whom it sends to is its owner's business.
 * It floats over the end of a page, or stands `docked` in a bar of its owner's.
 */
import clsx from "clsx";
import {
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { open as pickFiles } from "@/platform/dialog";
import { useTx } from "@/platform/i18n";
import { basename } from "@/platform/project";
import { Icon, IconButton, Menu, tooltipAttrs } from "@/ui";
import { mo } from "@/ui/motion";
import { notifications } from "@/workbench/contributions";
import { refused, setDraft } from "../store";
import { improve, MOST_TO_IMPROVE } from "./improve";
import { useSendKey, useSendKeyName } from "./sendKey";
import { useGrow } from "./useGrow";
import styles from "./WriteBox.module.css";

export interface Improving {
  busy: boolean;
  /** The person's words before Claude improved them. */
  own: string | null;
  start: (text: string) => Promise<void>;
  stop: () => void;
  putBack: () => void;
}

/**
 * The words of the draft at `place` made clearer; the person reads them before they go anywhere,
 * and can take their own back. `after` gives the box the keyboard again.
 */
export function useImprove(
  place: string,
  [own, setOwn]: readonly [string | null, (own: string | null) => void],
  after: () => void,
): Improving {
  const tx = useTx();
  const [busy, setBusy] = useState(false);
  const turn = useRef<AbortController | null>(null);
  useEffect(() => () => turn.current?.abort(), []);
  const start = async (before: string) => {
    if (before.length > MOST_TO_IMPROVE)
      return refused("Claude can't improve it", tx("The comment is too long. Improve a part of it."));
    const { signal } = (turn.current = new AbortController());
    setBusy(true);
    try {
      const next = await improve(before, signal);
      if (signal.aborted) return;
      if (next === null) {
        notifications().notify({
          level: "warning",
          title: tx("No agent can improve it now"),
          body: tx("Sign in to Claude under Settings › Agents, then try again."),
          userInitiated: true,
        });
        return;
      }
      setDraft(place, next);
      setOwn(before);
    } catch (e) {
      if (!signal.aborted) refused("Claude can't improve it", e);
    } finally {
      setBusy(false);
      after();
    }
  };
  const putBack = () => {
    if (own === null) return;
    setDraft(place, own);
    setOwn(null);
    after();
  };
  return { busy, own, start, stop: () => turn.current?.abort(), putBack };
}

/** Files that go with the words, by their paths. */
export function useAddedFiles(after: () => void) {
  const tx = useTx();
  const [files, setFiles] = useState<readonly string[]>([]);
  const add = async () => {
    try {
      const picked = await pickFiles({ multiple: true, title: tx("Add Files") });
      if (picked?.length) setFiles((now) => [...new Set([...now, ...picked])]);
    } catch (e) {
      refused("The files could not be picked", e);
    }
    after();
  };
  const chips = files.map((path): Added => ({
    key: path,
    name: basename(path),
    drop: () => setFiles((now) => now.filter((f) => f !== path)),
  }));
  /** Files that were not sent after all come back, before what was added since. */
  const putBack = (back: readonly string[]) => setFiles((now) => [...new Set([...back, ...now])]);
  return { files, chips, add, clear: () => setFiles([]), putBack };
}

export interface Added {
  key: string;
  name: string;
  drop: () => void;
}

export interface WriteTo<T extends string> {
  id: T;
  label: string;
  icon: string;
}

/** Where the words go, and the menu to change it. `short` is what the button says. */
export function Where<T extends string>({
  to,
  all,
  short,
  label,
  onPick,
}: {
  to: T;
  all: readonly WriteTo<T>[];
  short: string;
  label: string;
  onPick: (to: T) => void;
}) {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={anchor}
        type="button"
        className={styles.where}
        data-to={to}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        onClick={() => setOpen(!open)}
        {...tooltipAttrs("Where this comment goes")}
      >
        <Icon name={all.find((d) => d.id === to)!.icon} size={14} />
        {short}
        <Icon name="chevron-down" size={12} />
      </button>
      <Menu
        open={open}
        onClose={() => setOpen(false)}
        anchor={anchor}
        placement="top-start"
        aria-label={tx("Where this comment goes")}
        items={all.map((d) => ({ ...d, verbatim: true, checked: d.id === to, run: () => onPick(d.id) }))}
      />
    </>
  );
}

/** A command in words among the box's icons. `tip` says what it does. */
export function WordButton({ label, tip, onClick }: { label: string; tip: string; onClick: () => void }) {
  const tx = useTx();
  return (
    <button type="button" className={styles.undo} onClick={onClick} {...tooltipAttrs(tip)}>
      {tx(label)}
    </button>
  );
}

interface WriteBoxProps extends Omit<ComponentProps<"form">, "onSubmit" | "children"> {
  fieldRef: RefObject<HTMLTextAreaElement | null>;
  text: string;
  placeholder: string;
  hint?: string;
  /** What the text area needs besides; its keys come before the box's own. */
  area: Omit<ComponentProps<"textarea">, "onKeyDown"> & { onKeyDown?: (e: KeyboardEvent) => boolean };
  added?: readonly Added[];
  /** Without it no files go with the words. */
  onAdd?: () => void;
  /** Why no files can be added. */
  addOff?: string | null;
  improving?: Improving;
  /** Without it the box has no Improve. */
  improves?: boolean;
  sending: boolean;
  canSend: boolean;
  onSend: () => void;
  /** Stands over the box. */
  over?: ReactNode;
  /** After Add Files: more to add, and where it goes. */
  tools?: ReactNode;
  /** The look of a box in a bar: where it goes and the hint come first, then what can be added. */
  docked?: boolean;
  /** Docked: where it goes, before the hint. */
  start?: ReactNode;
  /** Docked: in the frame, over the words. */
  top?: ReactNode;
  /** The whole sentence of a short hint. */
  hintTip?: string;
  /** The name its words travel from when they are sent. */
  moName?: string;
}

const NOTHING_ADDED: readonly never[] = [];

export function WriteBox({
  fieldRef,
  text,
  placeholder,
  hint,
  area: { onKeyDown, ...area },
  added = NOTHING_ADDED,
  onAdd,
  addOff,
  improving,
  improves,
  sending,
  canSend,
  onSend,
  over,
  tools,
  docked,
  start,
  top,
  hintTip,
  moName,
  className,
  ...form
}: WriteBoxProps) {
  const tx = useTx();
  const sends = useSendKey();
  const sendKey = useSendKeyName();
  const busy = improving?.busy ?? false;
  useGrow(fieldRef, text);
  const onKey = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing || onKeyDown?.(e)) return;
    if (e.key === "Escape" && busy) {
      e.preventDefault();
      e.stopPropagation();
      improving?.stop();
    } else if (sends(e)) {
      e.preventDefault();
      onSend();
    }
  };
  const adding = (
    <>
      {onAdd && (
        <IconButton
          icon="plus"
          title="Add Files"
          disabled={!!addOff}
          onClick={onAdd}
          {...(addOff ? tooltipAttrs(addOff) : {})}
        />
      )}
      {tools}
    </>
  );
  return (
    <form
      {...form}
      className={clsx(docked ? styles.docked : styles.box, className)}
      onSubmit={(e) => {
        e.preventDefault();
        onSend();
      }}
    >
      {over}
      {top}
      <textarea
        {...(moName ? mo(moName) : {})}
        rows={1}
        placeholder={placeholder}
        aria-label={placeholder}
        {...area}
        ref={fieldRef}
        value={text}
        readOnly={busy}
        onKeyDown={onKey}
      />
      {added.length > 0 && (
        <ul className={styles.chips}>
          {added.map((c) => (
            <li key={c.key}>
              <Icon name="paperclip" size={12} />
              <span>{c.name}</span>
              <IconButton icon="close" size="small" title={tx`Remove ${c.name}`} onClick={c.drop} />
            </li>
          ))}
        </ul>
      )}
      <div className={styles.tools}>
        {docked ? start : adding}
        <span className={styles.hint} role="status" {...tooltipAttrs(hintTip, undefined, true)}>
          {hint}
        </span>
        {improving && improving.own !== null && !busy && (
          <IconButton
            icon="undo"
            title="Undo Improve"
            data-tooltip-focus=""
            onClick={improving.putBack}
            {...tooltipAttrs("Undo Improve: your own words come back")}
          />
        )}
        {docked && adding}
        {improves && improving && (
          <IconButton
            icon={busy ? "stop" : "optimize-prompt"}
            title={busy ? "Stop Improving" : "Improve With Claude"}
            disabled={!text.trim() || sending}
            onClick={() => (busy ? improving.stop() : void improving.start(text))}
            {...(busy
              ? {}
              : tooltipAttrs("Improve With Claude: the same content, clearer. You read it before it goes anywhere"))}
          />
        )}
        <button
          type="submit"
          className={styles.send}
          disabled={!canSend}
          aria-label={tx("Send")}
          {...tooltipAttrs("Send", sendKey)}
        >
          <Icon name="arrow-up" size={14} />
        </button>
      </div>
    </form>
  );
}
