/**
 * The form of one kind of new project, apart from what holds it: the New Project window, a dialog in the page, or
 * the right side of Welcome. The form says which buttons belong to it; its holder draws them.
 */
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from "react";
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import { isImeKey } from "@/platform/ime";
import { hasPrimaryModifier } from "@/platform/keymap";
import { Icon, IconButton, Input, type DialogButton, type IconName } from "@/ui";
import styles from "./Pane.module.css";

export interface PaneFrame {
  /** A `cancel` button without a handler closes the window. */
  buttons: readonly DialogButton[];
  /** What comes next, or what is going on, beside the buttons. */
  note?: ReactNode;
  /** Escape and the close button, where they do something else than close. */
  onCancel?: () => void;
  /** Something was entered that closing the window would lose. */
  unsaved?: boolean;
  /** Work is under way: no other kind can be picked. */
  busy?: boolean;
}

interface PaneHostValue {
  /** What was typed before the form was opened. */
  text: string;
  /** On Welcome's right side: in place of the form's own heading. */
  heading: { title: string; icon: IconName } | null;
  /** The form is done, or was given up. */
  close(): void;
  /** Goes to another kind. */
  show(kind: string): void;
  setFrame(frame: PaneFrame): void;
  /** Presses the default button. */
  submit(): void;
}

const PaneContext = createContext<PaneHostValue | null>(null);

export function usePaneHost(): PaneHostValue {
  const host = useContext(PaneContext);
  if (!host) throw new Error("a form of a new project needs a PaneHost");
  return host;
}

/** Tells the holder of the form its buttons, after every render of the form. */
export function usePaneFrame(frame: PaneFrame): void {
  const { setFrame } = usePaneHost();
  useLayoutEffect(() => setFrame(frame));
}

export const NO_FRAME: PaneFrame = { buttons: [] };

export function pressDefault(frame: PaneFrame): void {
  const button = frame.buttons.find((b) => b.role === "default");
  if (button && !button.disabled && !button.busy) button.onClick?.();
}

/**
 * Holds one form. `onFrame` gets its buttons; it may render the holder again, so `children` must be the same
 * element from one render to the next, or the form would answer with new buttons without end.
 */
export function PaneHost({
  text = "",
  heading,
  onClose,
  onShow,
  onFrame,
  children,
}: {
  text?: string;
  heading?: { title: string; icon: IconName };
  onClose: () => void;
  onShow: (kind: string) => void;
  onFrame: (frame: PaneFrame) => void;
  children: ReactNode;
}) {
  const last = useRef<PaneFrame>(NO_FRAME);
  const handlers = useRef({ onClose, onShow, onFrame });
  useLayoutEffect(() => {
    handlers.current = { onClose, onShow, onFrame };
  });
  const title = heading?.title;
  const icon = heading?.icon;
  const value = useMemo<PaneHostValue>(
    () => ({
      text,
      heading: title && icon ? { title, icon } : null,
      close: () => handlers.current.onClose(),
      show: (kind) => handlers.current.onShow(kind),
      setFrame: (frame) => {
        last.current = frame;
        handlers.current.onFrame(frame);
      },
      submit: () => pressDefault(last.current),
    }),
    [text, title, icon],
  );
  return <PaneContext.Provider value={value}>{children}</PaneContext.Provider>;
}

/** The heading and the fields. Enter in a field, and the primary Enter anywhere, press the default button. */
export function PaneForm({
  title,
  about,
  children,
  className,
}: {
  title: string;
  about?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const tx = useTx();
  const { heading, submit } = usePaneHost();
  const id = useId();
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Enter" || e.defaultPrevented || isImeKey(e.nativeEvent) || !hasPrimaryModifier(e.nativeEvent))
      return;
    e.preventDefault();
    if (!e.repeat) submit();
  };
  return (
    <form
      className={clsx(styles.form, heading && styles.embedded, className)}
      aria-labelledby={id}
      onKeyDown={onKeyDown}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {/* The buttons are outside the form; Enter in a field needs one in it. */}
      <button type="submit" hidden />
      <PaneHead id={id} title={title} about={about && typeof about === "string" ? tx(about) : about} />
      {children}
    </form>
  );
}

export function PaneHead({ id, title, about }: { id?: string; title: string; about?: ReactNode }) {
  const tx = useTx();
  const { heading } = usePaneHost();
  return (
    <header className={styles.head}>
      {heading && <Icon name={heading.icon} size={20} />}
      <div>
        <h2 id={id}>{heading?.title ?? tx(title)}</h2>
        {about && <p>{about}</p>}
      </div>
    </header>
  );
}

/** A label and its control; without a label the control keeps to its column. */
export function PaneRow({ label, htmlFor, children }: { label?: string; htmlFor?: string; children: ReactNode }) {
  const tx = useTx();
  return (
    <div className={styles.row}>
      {label ? htmlFor ? <label htmlFor={htmlFor}>{tx(label)}</label> : <span>{tx(label)}</span> : <span />}
      <div className={styles.control}>{children}</div>
    </div>
  );
}

/** What did not work and what to do about it. In a small window it stands below the fold, so it is brought in sight. */
export function PaneProblem({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => void box.current?.scrollIntoView?.({ block: "nearest" }), [children]);
  return (
    <div ref={box} className={styles.problem} role="alert">
      <Icon name="error" size={16} />
      <div>{children}</div>
    </div>
  );
}

interface PlaceFieldsProps {
  nameLabel?: string;
  name: string;
  /** The person named it; otherwise the name is a suggestion. */
  typed: boolean;
  /** `null`: the name was given up, so the suggested one is back. */
  onName: (name: string | null) => void;
  location: string;
  onLocation: (location: string) => void;
  onBrowse?: () => void;
  /** Where it will be, in a sentence. */
  hint?: ReactNode;
  /** In place of the hint; `text` is shown as it is. */
  error?: { text: string; field: "name" | "location" | null } | null;
  disabled?: boolean;
  /** The name comes first in this form. */
  autoFocus?: boolean;
  nameRef?: Ref<HTMLInputElement>;
}

/** Name and Location, with the whole path under them. */
export function PlaceFields(props: PlaceFieldsProps) {
  const {
    nameLabel = "Name:",
    name,
    typed,
    onName,
    location,
    onLocation,
    onBrowse,
    hint,
    error,
    disabled,
    nameRef,
  } = props;
  const id = useId();
  /** The name when the field got the focus, for Escape. */
  const before = useRef({ name, typed });
  const said = `${id}-said`;
  return (
    <>
      <PaneRow label={nameLabel} htmlFor={`${id}-name`}>
        <Input
          ref={nameRef}
          id={`${id}-name`}
          data-autofocus={props.autoFocus ? "" : undefined}
          value={name}
          maxLength={100}
          spellCheck={false}
          readOnly={disabled}
          invalid={error?.field === "name"}
          aria-describedby={said}
          onFocus={() => {
            before.current = { name, typed };
          }}
          onChange={(e) => onName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Escape" || name === before.current.name) return;
            // Gives up the change, not the window.
            e.preventDefault();
            e.stopPropagation();
            onName(before.current.typed ? before.current.name : null);
          }}
          onBlur={() => {
            if (typed && !name.trim()) onName(null);
          }}
        />
      </PaneRow>
      <PaneRow label="Location:" htmlFor={`${id}-location`}>
        <Input
          id={`${id}-location`}
          value={location}
          spellCheck={false}
          readOnly={disabled}
          invalid={error?.field === "location"}
          aria-describedby={said}
          onChange={(e) => onLocation(e.target.value)}
        />
        <IconButton icon="folder-open" title="Browse…" disabled={disabled || !onBrowse} onClick={onBrowse} />
      </PaneRow>
      <div id={said} className={clsx(styles.under, error && styles.wrong)} role={error ? "alert" : undefined}>
        {error?.text ?? hint}
      </div>
    </>
  );
}

/** Asks again `after` ms once nothing changed, and never answers for what is no longer there. */
export function useSettled(run: (live: () => boolean) => void, after: number, on: readonly unknown[]): void {
  const latest = useRef(run);
  useLayoutEffect(() => {
    latest.current = run;
  });
  useEffect(() => {
    let live = true;
    const timer = setTimeout(() => latest.current(() => live), after);
    return () => {
      live = false;
      clearTimeout(timer);
    };
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- the caller names what it depends on
  }, on);
}

export { styles as paneStyles };
