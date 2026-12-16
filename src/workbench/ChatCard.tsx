/**
 * The two shapes everything an agent shows in a chat takes, for every feature that draws cards:
 * a request ({@link RequestFrame}), which waits above the message box with one row of buttons,
 * and a report ({@link ReportLine}), one line in the conversation that opens in place.
 * {@link ChatCardFrame} draws a workflow card as either.
 */
import { useTx } from "@/platform/i18n";
import { Icon, Menu, type IconName } from "@/ui";
import { Spinner } from "@/ui/Spinner";
import clsx from "clsx";
import { createContext, useContext, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import styles from "./ChatCard.module.css";
import { ChatCardUpdated } from "./ChatCardUpdated";
import type { ChatCardProps } from "./contributions";

/**
 * `main`: the answer Enter gives. `variant`: another way to say yes, in the main button's menu.
 * `no`: the quiet answer, Escape (more than one: the rest go in its menu). `link`: opens or shows
 * something and answers nothing.
 */
export type ChatCardButtonKind = "main" | "variant" | "no" | "link";

export interface ChatCardButton {
  id: string;
  /** Translated. */
  label: string;
  kind: ChatCardButtonKind;
  run: () => void;
  disabled?: boolean;
  busy?: boolean;
  /** Translated; the tooltip. */
  detail?: string;
  /** Escape gives this "no" rather than the first one. */
  escape?: boolean;
}

/** What the keys do on the request shown: Enter, Escape, and 1–9. */
export interface RequestKeys {
  main?: () => void;
  no?: () => void;
  digits?: readonly (() => void)[];
}

/** Where the request shown publishes its keys, for the dock that listens for them. */
export const RequestKeysContext = createContext<((keys: RequestKeys | null) => void) | null>(null);

/** Publishes the request's keys while it is mounted; the latest render's count. */
export function useRequestKeys(keys: RequestKeys) {
  const publish = useContext(RequestKeysContext);
  useLayoutEffect(() => publish?.(keys));
  useLayoutEffect(() => () => publish?.(null), [publish]);
}

function ActionGroup({
  buttons,
  tone,
  keyLabel,
  trailing,
  more,
}: {
  buttons: readonly ChatCardButton[];
  tone: "main" | "no";
  keyLabel?: string;
  trailing?: boolean;
  /** The menu button's label. */
  more: string;
}) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const [first, ...rest] = buttons;
  if (!first) return null;
  return (
    <span className={clsx(styles.split, trailing && styles.trailing)}>
      <button
        type="button"
        className={clsx(styles.action, styles[tone])}
        disabled={first.disabled || first.busy}
        aria-busy={first.busy || undefined}
        title={first.detail ?? first.label}
        data-request-action={tone}
        onClick={first.run}
      >
        {first.busy && <Spinner size={12} />}
        <span className={styles.actionLabel}>{first.label}</span>
        {keyLabel && (
          <kbd className={styles.key} aria-hidden="true">
            {keyLabel}
          </kbd>
        )}
      </button>
      {rest.length > 0 && (
        <>
          <button
            ref={anchor}
            type="button"
            className={clsx(styles.action, styles[tone], styles.more)}
            aria-label={more}
            title={more}
            aria-haspopup="menu"
            aria-expanded={open}
            disabled={rest.every((b) => b.disabled)}
            onClick={() => setOpen((v) => !v)}
          >
            <Icon name="chevron-down" size={12} />
          </button>
          <Menu
            open={open}
            anchor={anchor}
            placement={trailing ? "top-end" : "top-start"}
            aria-label={more}
            onClose={() => setOpen(false)}
            items={rest.map((b) => ({
              id: b.id,
              label: b.label,
              hint: b.detail,
              shortcut: b.escape ? "Esc" : undefined,
              verbatim: true,
              disabled: b.disabled || b.busy,
              run: b.run,
            }))}
          />
        </>
      )}
    </span>
  );
}

/** The one row of buttons every request ends with, which never wraps. `extra` sits between the answers. */
export function RequestActions({
  buttons,
  digits,
  extra,
}: {
  buttons: readonly ChatCardButton[];
  /** What 1–9 do: pick an option. Nothing when left out, as no button shows a number. */
  digits?: readonly (() => void)[];
  extra?: ReactNode;
}) {
  const t = useTx();
  const yes = [...buttons.filter((b) => b.kind === "main"), ...buttons.filter((b) => b.kind === "variant")];
  const no = buttons.filter((b) => b.kind === "no");
  const links = buttons.filter((b) => b.kind === "link");
  const main = buttons.find((b) => b.kind === "main");
  const escape = no.find((b) => b.escape) ?? no[0];
  const usable = (b: ChatCardButton | undefined) => (b && !b.disabled && !b.busy ? b.run : undefined);
  useRequestKeys({
    main: usable(main),
    no: usable(escape),
    digits,
  });
  if (!buttons.length && !extra) return null;
  return (
    <div className={styles.actions}>
      <ActionGroup buttons={yes} tone="main" keyLabel={main ? "↵" : undefined} more={t("More ways to answer")} />
      {links.length > 0 && <TextButtons buttons={links} />}
      {extra}
      <ActionGroup
        buttons={no}
        tone="no"
        keyLabel={escape && escape === no[0] ? "esc" : undefined}
        trailing={yes.length > 0}
        more={t("More ways to decline")}
      />
    </div>
  );
}

/** Small actions that answer nothing, as text links. */
export function TextButtons({ buttons, children }: { buttons: readonly ChatCardButton[]; children?: ReactNode }) {
  return (
    <div className={styles.links}>
      {buttons.map((b) => (
        <button
          key={b.id}
          type="button"
          className={styles.textButton}
          title={b.detail}
          disabled={b.disabled || b.busy}
          onClick={b.run}
        >
          {b.label}
        </button>
      ))}
      {children}
    </div>
  );
}

/** A request's frame: its question, a word about it, what it is about, and its answers. */
export function RequestFrame({
  title,
  caption,
  links,
  note,
  kind,
  children,
  actions,
}: {
  title: ReactNode;
  caption?: ReactNode;
  /** Text links that answer nothing: beside the title, or under the body when a caption is there. */
  links?: readonly ChatCardButton[];
  /** A line under the title ("Claude is paused until you answer"). */
  note?: ReactNode;
  /** The workflow card's kind, for tests and styles. */
  kind?: string;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  const id = useId();
  const more = links?.length ? <TextButtons buttons={links} /> : null;
  return (
    <section className={styles.request} aria-labelledby={id} data-workflow-card={kind}>
      <header className={styles.requestHead}>
        <h3 id={id} className={styles.requestTitle}>
          {title}
        </h3>
        {caption ? <span className={styles.caption}>{caption}</span> : more}
        {note && <span className={styles.note}>{note}</span>}
      </header>
      {children && <div className={styles.body}>{children}</div>}
      {caption && more}
      {actions}
    </section>
  );
}

/** Set while the conversation is searched: closed reports keep their content in the page, so it is found. */
export const ReportContentContext = createContext(false);

export type ReportTone = "good" | "bad" | "warn" | "running" | "none";

/** One line in the conversation: what happened, a figure, and the rest a click away. */
export function ReportLine({
  title,
  figure,
  figureTone,
  tone = "none",
  icon,
  kind,
  defaultOpen = false,
  onShow,
  children,
}: {
  title: ReactNode;
  figure?: ReactNode;
  figureTone?: "bad";
  tone?: ReportTone;
  icon?: IconName | (string & {});
  kind?: string;
  defaultOpen?: boolean;
  /** The line leads somewhere else instead of opening. */
  onShow?: () => void;
  children?: ReactNode;
}) {
  const t = useTx();
  // Until the user opens or closes it, it follows `defaultOpen` (checks that fail later open it).
  const [chosen, setChosen] = useState<boolean | null>(null);
  const open = chosen ?? defaultOpen;
  const searched = useContext(ReportContentContext);
  const name = icon ?? (tone === "good" ? "check" : tone === "bad" ? "error" : tone === "warn" ? "warning" : undefined);
  const line = (
    <>
      {tone === "running" ? (
        <span className={styles.mark}>
          <Spinner size={12} label={t("Running")} />
        </span>
      ) : (
        name && (
          <span className={clsx(styles.mark, tone !== "none" && styles[tone])} aria-hidden="true">
            <Icon name={name} size={14} />
          </span>
        )
      )}
      <span className={styles.lineTitle}>{title}</span>
      {figure != null && figure !== "" && (
        <span className={clsx(styles.figure, figureTone === "bad" && styles.figureBad)}>{figure}</span>
      )}
    </>
  );
  if (onShow)
    return (
      <div className={styles.report} data-workflow-card={kind}>
        <button type="button" className={styles.line} onClick={onShow}>
          {line}
        </button>
      </div>
    );
  if (!children)
    return (
      <div className={styles.report} data-workflow-card={kind}>
        <div className={styles.line}>{line}</div>
      </div>
    );
  return (
    <details className={styles.report} data-workflow-card={kind} open={open}>
      <summary
        className={styles.line}
        onClick={(e) => {
          e.preventDefault();
          setChosen(!open);
        }}
      >
        {line}
        <Icon name="chevron-right" size={12} className={styles.chevron} />
      </summary>
      {(open || searched) && <div className={styles.reportBody}>{children}</div>}
    </details>
  );
}

const kept = new Map<string, unknown>();

/** What the user typed or ticked on a request, kept while another request is shown instead. */
export function useKept<T>(key: string, initial: T): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(() => (kept.has(key) ? (kept.get(key) as T) : initial));
  const change = (next: T) => {
    kept.set(key, next);
    setValue(next);
  };
  return [value, change];
}

const NONE: readonly string[] = [];
const NO_BUTTONS: readonly ChatCardButton[] = [];
const SAYS_NO = /^(?:no|not now|dismiss|skip|cancel|later|decline|reject|ignore)\b/i;

/** The agent's own buttons (`card.actions`), except those the renderer draws, as answers. */
export function agentButtons(
  props: Pick<ChatCardProps, "card" | "runAction">,
  own: readonly string[] = NONE,
): ChatCardButton[] {
  const rest = (props.card.actions ?? []).filter((a) => !own.includes(a.id));
  const main = rest.find((a) => a.primary) ?? rest.find((a) => !SAYS_NO.test(a.label) && !SAYS_NO.test(a.id));
  return rest.map((a) => ({
    id: a.id,
    label: a.label,
    kind: a === main ? "main" : SAYS_NO.test(a.label) || SAYS_NO.test(a.id) ? "no" : "variant",
    run: () => props.runAction(a.id),
  }));
}

/**
 * A workflow card. Above the message box it is a request: `ask`, the body, its buttons. In the
 * conversation it is one line: "Waiting below" while it is asked there, what the user answered
 * afterwards, or its state when it asks nothing.
 */
export function ChatCardFrame({
  props,
  title,
  ask,
  caption,
  figure,
  progress,
  tone,
  icon,
  buttons = NO_BUTTONS,
  own = NONE,
  digits,
  extra,
  defaultOpen,
  children,
}: {
  props: Omit<ChatCardProps, "fallback">;
  /** Names the card: "Plan", "Pull request 412". */
  title: string;
  /** The question it asks above the message box; the title when left out. */
  ask?: ReactNode;
  caption?: ReactNode;
  /** The line's figure in the conversation; the caption when left out. */
  figure?: ReactNode;
  /** The line's figure once things moved on since the answer ("2 of 4 done"). */
  progress?: ReactNode;
  tone?: ReportTone;
  icon?: IconName | (string & {});
  /** The renderer's own buttons, before the agent's. */
  buttons?: readonly ChatCardButton[];
  /** Ids of agent buttons the renderer draws itself. */
  own?: readonly string[];
  digits?: readonly (() => void)[];
  extra?: ReactNode;
  defaultOpen?: boolean;
  children?: ReactNode;
}) {
  const t = useTx();
  const { card, surface, request } = props;
  const agents = card.state === "active" ? agentButtons(props, own) : [];
  if (surface === "dock") {
    const all = [...buttons];
    // One main answer: the renderer's own comes first, the agent's join its menu.
    const hasMain = all.some((b) => b.kind === "main");
    for (const b of agents) all.push(b.kind === "main" && hasMain ? { ...b, kind: "variant" } : b);
    if (!all.some((b) => b.kind === "no") && props.dismiss)
      all.push({
        id: "dismiss",
        label: t("Not now"),
        kind: "no",
        run: props.dismiss,
      });
    return (
      <RequestFrame
        title={ask ?? title}
        caption={caption}
        links={all.filter((b) => b.kind === "link")}
        kind={card.kind}
        actions={<RequestActions buttons={all.filter((b) => b.kind !== "link")} digits={digits} extra={extra} />}
      >
        {children}
      </RequestFrame>
    );
  }
  if (request?.state === "open")
    return (
      <ReportLine
        title={title}
        figure={t("Waiting below")}
        icon={icon ?? "arrow-down"}
        kind={card.kind}
        onShow={request.show}
      />
    );
  const answer = request?.answer ?? null;
  const state = card.state === "dismissed" ? t("Dismissed") : null;
  const links = buttons.filter((b) => b.kind === "link");
  const body = children || links.length > 0 || request?.ask;
  return (
    <ReportLine
      title={title}
      figure={state ?? progress ?? (answer === null ? null : t(answer)) ?? figure ?? caption}
      tone={card.state === "dismissed" ? "none" : answer && !tone ? "good" : tone}
      icon={card.state === "dismissed" ? "minus" : icon}
      kind={card.kind}
      defaultOpen={defaultOpen}
    >
      {body ? (
        <>
          {children}
          <TextButtons
            buttons={[
              ...links,
              ...(request?.ask
                ? [
                    {
                      id: "ask",
                      label: answer === null ? t("Answer") : t("Change Answer"),
                      kind: "link" as const,
                      run: request.ask,
                    },
                  ]
                : []),
            ]}
          />
          <ChatCardUpdated updatedMs={card.updatedMs} />
        </>
      ) : null}
    </ReportLine>
  );
}
