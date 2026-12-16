/** Pieces every API testing view shares. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import clsx from "clsx";
import { highlightTokens } from "@/editor/lsp/markdown";
import { executeAction } from "@/platform/actions";
import { hasPrimaryModifier } from "@/platform/keymap";
import { isImeKey } from "@/platform/ime";
import { tx } from "@/platform/i18n";
import { maybeAgentsService, useDebugRunSessions, useWebRunConfigs } from "@/workbench/contributions";
import { Button, Icon, IconButton, Input, Popup, Select, showContextMenu, Spinner, T, type MenuItem } from "@/ui";
import { ConsoleFindBar } from "@/ui/ConsoleFindBar";
import { DEFAULT_FIND_OPTIONS, findInLines, type FindOptions } from "@/ui/consoleFind";
import { tokenSpans, type SourceToken } from "@/ui/tokenSpans";
import { askHere, forgetAsked, tellFrom, undoAsked, useAsked, type ApiContext, type Asked } from "../claude";
import { diffLines } from "../diff";
import { apiRuns, useApi, webConfig } from "../project";
import { openProfiles } from "../open";
import { useRuns } from "../runs";
import { answers } from "../send";
import { hostLabel, isLocal, SIGNED_OUT } from "../setup";
import { showEdits, undoEdits } from "../undo";
import styles from "./Parts.module.css";

export { styles as parts };

export const methodClass = (method: string): string | undefined =>
  ({ GET: styles.get, HEAD: styles.get, POST: styles.post, PUT: styles.put, PATCH: styles.put, DELETE: styles.delete })[
    method
  ];

export function Method({ method, className }: { method: string; className?: string }) {
  const shown = method === "*" ? "GET" : method;
  return <span className={clsx(styles.method, methodClass(shown), className)}>{shown}</span>;
}

/** Whether something answers at `address`: an API started in a terminal runs as well. */
function useAnswers(address: string | null, ask: boolean): boolean {
  const [answered, setAnswered] = useState<string | null>(null);
  const newest = useRuns((s) => s.runs[0]?.done);
  useEffect(() => {
    if (!ask || !address) return;
    let live = true;
    const look = () => void answers(address).then((yes) => live && setAnswered(yes ? address : null));
    look();
    const timer = setInterval(look, 5_000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [address, ask, newest]);
  return ask && answered === address && address !== null;
}

/** Whether the API runs: its run configuration does, or something answers where it would. */
export function useApiRunning(): "on" | "off" | "unknown" {
  useWebRunConfigs((s) => s.configs);
  const setup = useApi((s) => s.setup);
  void setup;
  useDebugRunSessions((s) => s.sessions);
  const started = apiRuns();
  const address = useApi((s) => s.address);
  const answered = useAnswers(address, !!webConfig() && !started && isLocal(address));
  return !webConfig() ? "unknown" : started || answered ? "on" : "off";
}

export function Host({ trouble }: { trouble?: "notRunning" | "certificate" | null }) {
  const address = useApi((s) => s.address);
  const running = useApiRunning();
  const off = trouble === "notRunning" || (running === "off" && isLocal(address));
  return (
    <span className={styles.host} title={address ?? undefined}>
      <span className={clsx(styles.dot, trouble === "certificate" ? styles.dotWarn : !off && styles.dotOn)} />
      <span className={styles.ellipsis}>{off ? tx("not running") : hostLabel(address) || tx("no address")}</span>
    </span>
  );
}

const EDIT = "\u0000edit";

/** Who a request is sent as. Empty until a sign-in profile exists; then it offers to make one. */
export function ProfilePicker({
  value,
  onChange,
}: {
  value: string | null;
  onChange: (profile: string | null) => void;
}) {
  const profiles = useApi((s) => s.profiles);
  const fallback = useApi((s) => s.setup?.defaultProfile ?? null);
  const shown = value ?? fallback ?? profiles[0]?.name ?? SIGNED_OUT;
  const options = [
    ...profiles.map((p) => ({
      value: p.name,
      label: p.name,
      verbatim: true,
      icon: "api-person",
      detail: p.signedIn ? tx("signed in") : undefined,
    })),
    { value: SIGNED_OUT, label: "Signed out", icon: "api-person" },
    { value: EDIT, label: profiles.length ? "Edit Profiles…" : "Add a Sign-In Profile…", icon: "settings" },
  ];
  return (
    <Select
      variant="ghost"
      aria-label="Signed in as"
      value={shown}
      options={options}
      onChange={(v) => (v === EDIT ? openProfiles() : onChange(v === fallback ? null : v))}
    />
  );
}

export function Section({
  icon,
  tone,
  title,
  note,
  actions,
  children,
  open: initial = true,
  flush,
}: {
  icon?: string;
  tone?: "ok" | "bad" | "warn";
  title: ReactNode;
  note?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  /** Open when it first shows; a click on its line opens and closes it. */
  open?: boolean;
  flush?: boolean;
}) {
  // Until someone clicks, it follows what is in it: rows and checks arrive after the answer.
  const [chosen, setOpen] = useState<boolean | null>(null);
  const open = chosen ?? initial;
  const expandable = !!children;
  const line = (
    <>
      <Icon
        name={icon ?? (open && expandable ? "chevron-down" : "chevron-right")}
        size={16}
        className={tone && styles[tone]}
      />
      <span className={styles.sectionTitle}>{title}</span>
      {note && <span className={clsx(styles.sectionNote, styles.ellipsis)}>{note}</span>}
    </>
  );
  return (
    <section className={styles.section}>
      <div className={styles.sectionHead}>
        {expandable ? (
          <button type="button" className={styles.sectionToggle} aria-expanded={open} onClick={() => setOpen(!open)}>
            {line}
          </button>
        ) : (
          line
        )}
        {!expandable && <span className={styles.spacer} />}
        {actions}
      </div>
      {expandable && open && <div className={flush ? styles.flush : styles.sectionBody}>{children}</div>}
    </section>
  );
}

export function Banner({
  tone,
  icon,
  children,
  actions,
}: {
  tone?: "info" | "warn" | "bad";
  icon?: string;
  children: ReactNode;
  actions?: ReactNode;
}) {
  const look = tone && { info: styles.bannerInfo, warn: styles.bannerWarn, bad: styles.bannerBad }[tone];
  return (
    <div className={clsx(styles.banner, look)} role={tone === "bad" ? "alert" : "status"}>
      <div className={styles.bannerLine}>
        {icon && <Icon name={icon} size={16} />}
        <div>{children}</div>
      </div>
      {actions && <div className={styles.bannerActions}>{actions}</div>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Code

/** The tokens of `text`; null until its grammar is loaded, so it shows plain first. */
export function useTokens(text: string, language: string | null): readonly SourceToken[] | null {
  const [tokens, setTokens] = useState<{ text: string; list: readonly SourceToken[] } | null>(null);
  useEffect(() => {
    if (!language || text.length > 400_000) return;
    let live = true;
    void highlightTokens(text, language).then((list) => {
      if (live) setTokens({ text, list });
    });
    return () => {
      live = false;
    };
  }, [text, language]);
  return tokens?.text === text ? tokens.list : null;
}

const SHOWN = 60_000;

/** A body as coloured text, found in with ⌘F. */
export function CodeText({
  text,
  language = "JSON",
  finding,
  onFind,
  label,
  before,
}: {
  text: string;
  language?: string | null;
  finding?: boolean;
  onFind?: (open: boolean) => void;
  label?: string;
  /** An earlier text: what is new since, and what is gone, is marked. */
  before?: string | null;
}) {
  const [all, setAll] = useState(false);
  const shown = all || text.length <= SHOWN ? text : text.slice(0, text.lastIndexOf("\n", SHOWN));
  const diff = useMemo(
    () => (before != null && before !== shown && !finding ? diffLines(before, shown) : null),
    [before, shown, finding],
  );
  const written = useMemo(() => (diff ? diff.map((l) => l.text).join("\n") : shown), [diff, shown]);
  const tokens = useTokens(written, language);
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<FindOptions>(DEFAULT_FIND_OPTIONS);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const lines = useMemo(() => (finding ? shown.split("\n").map((t, id) => ({ id, text: t })) : []), [finding, shown]);
  const found = useMemo(
    () => (finding && query ? findInLines(lines, query, options) : { matches: [], overflow: false, invalid: false }),
    [finding, lines, query, options],
  );
  const current = found.matches.length ? Math.min(active, found.matches.length - 1) : -1;
  useEffect(() => {
    if (finding) input.current?.select();
  }, [finding]);
  useEffect(() => {
    root.current?.querySelector("[data-find-current]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [current, found]);
  const step = (by: number) => setActive((current + by + found.matches.length) % Math.max(1, found.matches.length));
  const onKeyDown = (e: KeyboardEvent) => {
    if (onFind && e.key.toLowerCase() === "f" && hasPrimaryModifier(e) && !e.altKey && !e.shiftKey) {
      e.preventDefault();
      e.stopPropagation();
      onFind(true);
    }
  };
  let body: ReactNode = diff
    ? diff.reduce<{ at: number; out: ReactNode[] }>(
        ({ at, out }, l) => {
          const to = at + l.text.length;
          out.push(
            <div
              key={at}
              className={clsx(
                styles.diffLine,
                l.kind === "added" && styles.diffAdded,
                l.kind === "removed" && styles.diffRemoved,
              )}
            >
              <span className={styles.diffSign}>{l.kind === "added" ? "+" : l.kind === "removed" ? "−" : " "}</span>
              {tokenSpans(written, at, to, tokens, `${at}-`)}
            </div>,
          );
          return { at: to + 1, out };
        },
        { at: 0, out: [] },
      ).out
    : tokenSpans(shown, 0, shown.length, tokens);
  if (found.matches.length) {
    let offset = 0;
    const starts = lines.map((l) => {
      const at = offset;
      offset += l.text.length + 1;
      return at;
    });
    const out: ReactNode[] = [];
    let at = 0;
    found.matches.forEach((m, i) => {
      const [from, to] = [starts[m.line]! + m.start, starts[m.line]! + m.end];
      out.push(...tokenSpans(shown, at, from, tokens, `a${i}-`));
      out.push(
        <mark
          key={`m${from}`}
          className={clsx(styles.match, i === current && styles.matchCurrent)}
          data-find-current={i === current ? "" : undefined}
        >
          {shown.slice(from, to)}
        </mark>,
      );
      at = to;
    });
    out.push(...tokenSpans(shown, at, shown.length, tokens, "z-"));
    body = out;
  }
  return (
    <div ref={root} onKeyDown={onKeyDown}>
      {finding && (
        <div className={styles.find}>
          <ConsoleFindBar
            query={query}
            onChange={(q) => {
              setQuery(q);
              setActive(0);
            }}
            options={options}
            onOptionsChange={setOptions}
            count={found.matches.length}
            active={current}
            overflow={found.overflow}
            invalid={found.invalid}
            inputRef={input}
            onNext={() => step(1)}
            onPrevious={() => step(-1)}
            onClose={() => onFind?.(false)}
            label="Find in response"
          />
        </div>
      )}
      <div className={styles.codeScroll}>
        {/* Focusable, so Select All and Copy take the body alone. */}
        <pre className={styles.code} tabIndex={0} aria-label={label}>
          {body}
        </pre>
        {shown.length < text.length && (
          <Button size="small" onClick={() => setAll(true)}>
            Show All
          </Button>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Claude, in place

export interface ClaudeAction {
  label: string;
  /** Asked here (a question), or queued in the chat (a change). */
  to: "here" | "chat";
  /** Sent to Claude as written, in every language of the IDE. */
  prompt: string;
  /** Uses an answer given here, e.g. fills the form; the line to show for it, or null when it is no use. */
  take?: (answer: string) => string | null;
}

const NO_ACTIONS: readonly ClaudeAction[] = [];

/** State that starts again when `key` changes: a choice made for one request isn't one for the next. */
export function useStateFor<T>(key: unknown, initial: T): [T, (value: T) => void] {
  const [held, setHeld] = useState({ key, value: initial });
  return [held.key === key ? held.value : initial, (value) => setHeld({ key, value })];
}

/** What Claude is asked about at one place, from its button or a right-click. */
export interface Asking {
  /** Names the place, so its answers stay there. */
  place: string;
  /** "step 5": in "Ask Claude about step 5…". */
  about: string;
  /** What goes with the question, in a line. */
  hint?: string;
  context: () => ApiContext | Promise<ApiContext>;
  actions?: readonly ClaudeAction[];
}

const askAt = ({ place, context }: Asking, question: string) => void askHere(place, context(), question);
const act = ({ place, context }: Asking, { label, to, prompt, take }: ClaudeAction) =>
  void (to === "here"
    ? askHere(place, context(), prompt, { shown: tx(label), take })
    : tellFrom(place, context(), prompt, tx(label)));
/** One of the offered things, from a button of its own. */
export const runAsked = (asking: Asking, at: number) => act(asking, asking.actions![at]!);
const goesWhere = (a: ClaudeAction) => (a.to === "here" ? tx("answers here") : tx("goes to chat"));

function AskField({
  asking,
  onClose,
  onLeave,
}: {
  asking: Asking;
  onClose: () => void;
  onLeave?: (up: boolean) => void;
}) {
  const [text, setText] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => input.current?.focus({ preventScroll: true }), []);
  const send = () => {
    if (!text.trim()) return;
    onClose();
    askAt(asking, text.trim());
  };
  return (
    <>
      <div className={styles.askRow}>
        <Icon name="agent-claude" size={16} />
        <Input
          ref={input}
          variant="bare"
          className={styles.askInput}
          value={text}
          placeholder={tx`Ask Claude about ${asking.about}…`}
          aria-label={tx("Ask Claude")}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (isImeKey(e.nativeEvent)) return;
            if (e.key === "Enter") {
              e.preventDefault();
              e.stopPropagation();
              send();
            } else if (onLeave && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
              e.preventDefault();
              e.stopPropagation();
              onLeave(e.key === "ArrowUp");
            }
          }}
        />
        <IconButton icon="send" size="small" title="Send" disabled={!text.trim()} onClick={send} />
      </div>
      {asking.hint && <div className={styles.askAbout}>{asking.hint}</div>}
    </>
  );
}

/** A right-click menu that starts with asking Claude about what was clicked. */
export function showAskMenu(at: Parameters<typeof showContextMenu>[0], asking: Asking | null, items: MenuItem[]): void {
  if (!asking || !maybeAgentsService()) return showContextMenu(at, items);
  const own = (asking.actions ?? NO_ACTIONS).map((a): MenuItem => ({
    id: `claude:${a.label}`,
    label: a.label,
    icon: "agent-claude",
    shortcut: goesWhere(a),
    run: () => act(asking, a),
  }));
  showContextMenu(at, [...own, { kind: "separator" }, ...items], {
    header: (menu) => (
      <div className={styles.askHeader}>
        <AskField asking={asking} onClose={menu.close} onLeave={(up) => menu.focusItems(up ? "last" : "first")} />
      </div>
    ),
  });
}

/** The Claude button: ask about this, or one of the things people ask for here. */
export function AskClaude({
  size = "small",
  children,
  ...asking
}: Asking & {
  size?: "small" | "normal";
  /** A button of its own instead of the icon. */
  children?: string;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  if (!maybeAgentsService()) return null;
  const close = () => setAnchor(null);
  const open = (e: { currentTarget: HTMLElement }) => setAnchor(anchor ? null : e.currentTarget);
  return (
    <>
      {children ? (
        <Button icon="agent-claude" size={size} aria-haspopup="dialog" aria-expanded={!!anchor} onClick={open}>
          {children}
        </Button>
      ) : (
        <IconButton
          icon="agent-claude"
          size={size}
          title="Ask Claude"
          aria-haspopup="dialog"
          aria-expanded={!!anchor}
          onClick={open}
        />
      )}
      <Popup open={!!anchor} anchor={anchor} onClose={close} aria-label={tx("Ask Claude")}>
        <div className={styles.ask}>
          <AskField asking={asking} onClose={close} />
          {(asking.actions ?? NO_ACTIONS).map((a) => (
            <button
              key={a.label}
              type="button"
              className={styles.askItem}
              onClick={() => {
                close();
                act(asking, a);
              }}
            >
              <span>{tx(a.label)}</span>
              <span className={styles.askWhere}>{goesWhere(a)}</span>
            </button>
          ))}
        </div>
      </Popup>
    </>
  );
}

/** Where a change stands in the chat, then the chat's answer with what it changed. */
function InChat({ place, asked: { id, answer, sent, undone } }: { place: string; asked: Asked }) {
  const chat = sent?.chat ?? "";
  const done = sent?.state === "done";
  const open = () => sent && void executeAction("agents.openTask", sent.taskId);
  const where =
    sent?.state === "queued"
      ? sent.ahead
        ? tx`Queued in ${chat}, ${sent.ahead} ahead`
        : tx`Queued in ${chat}`
      : sent?.state === "working"
        ? chat
          ? tx`Working on it in ${chat}`
          : tx("Working on it in the chat")
        : sent?.state === "gone"
          ? tx("Taken out of the chat's queue.")
          : done && sent.reply
            ? null
            : tx("Moved to the chat.");
  return (
    <span className={styles.inChat}>
      {!done && answer && <Reply text={answer} />}
      {where && <span className={styles.muted}>{where}</span>}
      {done && sent.reply && <Reply text={sent.reply} />}
      {done && (
        <span className={styles.askRow}>
          {sent.edits.length > 0 && !undone && (
            <>
              <Button size="small" onClick={() => void showEdits(sent.edits)}>
                Show Diff
              </Button>
              <Button size="small" onClick={() => void undoAsked(place, id, undoEdits)}>
                Undo
              </Button>
            </>
          )}
          {undone && (
            <span className={styles.muted}>
              <T>Undone</T>
            </span>
          )}
          <Button size="small" variant="ghost" onClick={open}>
            Open Chat
          </Button>
        </span>
      )}
    </span>
  );
}

/** `code` and **bold**, without the marks. */
function Marked({ text }: { text: string }) {
  return text.split(/(`[^`]+`|\*\*[^*]+\*\*)/).map((b, i) =>
    i % 2 === 0 ? (
      b
    ) : b[0] === "`" ? (
      // oxlint-disable-next-line react/no-array-index-key -- the text doesn't change
      <code key={i} className={styles.mono}>
        {b.slice(1, -1)}
      </code>
    ) : (
      // oxlint-disable-next-line react/no-array-index-key -- the text doesn't change
      <b key={i}>{b.slice(2, -2)}</b>
    ),
  );
}

/** An answer with its lists, `code` and **bold** as they were meant. */
function Reply({ text }: { text: string }) {
  return (
    <span className={styles.reply}>
      {text.split("\n").map((line, i) => {
        const item = /^\s*(?:[-*•]|(\d+)[.)])\s+(.*)$/.exec(line);
        const title = /^#+\s+(.*)$/.exec(line);
        return (
          // oxlint-disable-next-line react/no-array-index-key -- the text doesn't change
          <span key={i} className={item ? styles.replyItem : styles.replyLine}>
            {item && <span aria-hidden>{item[1] ? `${item[1]}.` : "•"}</span>}
            <span>{title ? <b>{title[1]}</b> : <Marked text={item ? item[2]! : line} />}</span>
          </span>
        );
      })}
    </span>
  );
}

/** What was asked at `place`, with its answers. */
export function Answers({
  place,
  context,
  fix,
}: {
  place: string;
  context?: () => ApiContext | Promise<ApiContext>;
  fix?: ClaudeAction;
}) {
  const list = useAsked((s) => s.byPlace[place]);
  const box = useRef<HTMLDivElement>(null);
  const count = list?.length ?? 0;
  const seen = useRef(count);
  useEffect(() => {
    if (count > seen.current) box.current?.lastElementChild?.scrollIntoView?.({ block: "nearest" });
    seen.current = count;
  }, [count]);
  if (!list?.length) return null;
  return (
    <div ref={box} className={styles.answer} role="log" aria-label={tx("Claude's answers")}>
      {list.map((a, i) => (
        <div key={a.id}>
          <div className={styles.question}>
            <span>{a.question}</span>
            {i === 0 && (
              <>
                <span className={styles.spacer} />
                <IconButton icon="close" size="small" title="Close" onClick={() => forgetAsked(place)} />
              </>
            )}
          </div>
          <div className={styles.answerText}>
            {a.state === "asking" || a.sent?.state === "working" ? (
              <Spinner size={16} />
            ) : (
              <Icon name="agent-claude" size={16} />
            )}
            {a.state === "asking" ? (
              <span className={styles.muted}>{tx("Asked beside the chat…")}</span>
            ) : a.state === "answered" ? (
              <span className={styles.inChat}>
                <Reply text={a.answer ?? ""} />
                {fix && context && i === count - 1 && (
                  <span className={styles.askRow}>
                    <Button size="small" onClick={() => act({ place, about: "", context }, fix)}>
                      {fix.label}
                    </Button>
                  </span>
                )}
              </span>
            ) : (
              <InChat place={place} asked={a} />
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
