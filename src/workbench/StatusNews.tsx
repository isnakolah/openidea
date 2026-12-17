/**
 * News in the status bar (see `newsModel.ts`): the item, its severity dots, ✕ and the count
 * that brings it back, the peek above it on hover or focus, and Fix with Claude. It never takes
 * focus and never covers code; balloons stay for windows without a status bar.
 */
import clsx from "clsx";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { diagnosticsFor, subscribeDiagnostics } from "@/editor/lsp/diagnostics";
import { editorsFor } from "@/editor/api";
import { executeAction } from "@/platform/actions";
import { tx, useTx, VerbatimTextContext } from "@/platform/i18n";
import { call, commands } from "@/platform/ipc";
import { Icon, IconButton, Popup, Spinner } from "@/ui";
import { editorService, toolWindowService, type EnqueueProgress } from "./contributions";
import { NOTIFICATIONS_TOOL_WINDOW, useShownText } from "./Notifications";
import { balloonTimeout, dismissBalloon, useNotifications, type IdeNotification } from "./notificationStore";
import {
  baseName,
  currentItem,
  FIXED_LINGER_MS,
  hideNews,
  isHidden,
  newsItems,
  placeLabel,
  problemKey,
  resolveNews,
  setNewsPhase,
  showNews,
  stepKey,
  stillReported,
  useStatusNews,
  type NewsItem,
  type NewsPhase,
} from "./newsModel";
import styles from "./StatusNews.module.css";

/** Scrolling this far over the item steps to the next one. */
const WHEEL_STEP = 40;
/** The peek stays this long after the pointer leaves, so it can be reached. */
const PEEK_GRACE_MS = 200;
/** After Claude's turn ends with the problem still reported, the item is an error again. */
const FIX_SETTLE_MS = 4000;

type Tone = "error" | "warning" | "info" | "fixing" | "fixed";

function toneOf(item: NewsItem, phase: NewsPhase | undefined): Tone {
  if (phase === "fixing") return "fixing";
  if (phase === "fixed") return "fixed";
  return item.level;
}

function subscribeWindowFocus(onChange: () => void) {
  window.addEventListener("focus", onChange);
  window.addEventListener("blur", onChange);
  return () => {
    window.removeEventListener("focus", onChange);
    window.removeEventListener("blur", onChange);
  };
}

function useWindowActive(): boolean {
  return useSyncExternalStore(
    subscribeWindowFocus,
    () => document.hasFocus(),
    () => true,
  );
}

/** The items of the notifications shown as news, and what the status item needs of them. */
export function useNewsItems(): NewsItem[] {
  const notifications = useNotifications((s) => s.items);
  const resolved = useStatusNews((s) => s.resolved);
  return useMemo(() => newsItems(notifications, resolved), [notifications, resolved]);
}

/**
 * Fade-out as balloons had it: an item that fades (finished, info) goes after its timeout of
 * active window time, while the pointer is not on it; failures stay until handled.
 */
function useFadeTimers(notifications: readonly IdeNotification[], paused: boolean) {
  const active = useWindowActive();
  const remaining = useRef(new Map<number, number>());
  const ids = notifications.map((n) => n.id).join(",");
  useEffect(() => {
    if (paused || !active) return;
    const started = Date.now();
    const timers = notifications.flatMap((n) => {
      const ms = balloonTimeout(n);
      if (ms === null) return [];
      const left = remaining.current.get(n.id) ?? ms;
      return [{ id: n.id, left, timer: setTimeout(() => dismissBalloon(n.id), left) }];
    });
    return () => {
      const spent = Date.now() - started;
      for (const t of timers) {
        clearTimeout(t.timer);
        remaining.current.set(t.id, Math.max(1, t.left - spent));
      }
    };
    // `ids` stands for the list: a re-render with the same notifications keeps the clocks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids, paused, active]);
}

/**
 * An item reporting a problem leaves once the problem is gone from its file's diagnostics (a
 * build's errors drop out when the file is edited; the language server's follow the text). Only
 * a problem the diagnostics were seen to report can be seen to go.
 */
function useProblemResolution(items: readonly NewsItem[]) {
  const seen = useRef(new Set<string>());
  const problems = items.filter((i) => i.problem);
  const watched = problems.map((i) => i.key).join(",");
  useEffect(() => {
    const byPath = new Map<string, NewsItem[]>();
    for (const i of problems) {
      const list = byPath.get(i.problem!.path) ?? [];
      list.push(i);
      byPath.set(i.problem!.path, list);
    }
    const check = (path: string) => {
      const diagnostics = diagnosticsFor(path);
      for (const i of byPath.get(path) ?? []) {
        if (stillReported(i.problem!, diagnostics)) seen.current.add(i.key);
        else if (seen.current.has(i.key)) problemGone(i);
      }
    };
    const offs = [...byPath.keys()].map((path) => {
      check(path);
      return subscribeDiagnostics(path, () => check(path));
    });
    return () => offs.forEach((off) => off());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watched]);
}

const fixedTimers = new Map<string, ReturnType<typeof setTimeout>>();

/** Its problem is gone: "Fixed" for a moment when Claude was on it, then the item leaves. */
function problemGone(item: NewsItem) {
  const done = () => {
    fixedTimers.delete(item.key);
    resolveNews(item.key);
    const n = useNotifications.getState().items.find((x) => x.id === item.id);
    const { resolved } = useStatusNews.getState();
    // Every problem it reported is gone: the notification is no longer news (it stays logged).
    if (n?.problems?.every((_, i) => resolved.has(problemKey(n.id, i)))) dismissBalloon(n.id);
  };
  if (useStatusNews.getState().phase.get(item.key) !== "fixing") return done();
  setNewsPhase(item.key, "fixed");
  if (!fixedTimers.has(item.key)) fixedTimers.set(item.key, setTimeout(done, FIXED_LINGER_MS));
}

/** Hands the problem to the chat you're in; the item shows Claude working on it. */
export async function fixWithClaude(item: NewsItem): Promise<boolean> {
  const p = item.problem;
  if (!p) return false;
  setNewsPhase(item.key, "fixing");
  let settle: ReturnType<typeof setTimeout> | undefined;
  const onProgress = (progress: EnqueueProgress) => {
    if (progress.state === "gone") setNewsPhase(item.key, null);
    if (progress.state !== "done") return;
    clearTimeout(settle);
    settle = setTimeout(() => {
      if (useStatusNews.getState().phase.get(item.key) === "fixing") setNewsPhase(item.key, null);
    }, FIX_SETTLE_MS);
  };
  const sent = await executeAction("agents.enqueue", {
    text: tx("Fix this error."),
    context: [
      {
        label: placeLabel(p),
        path: p.path,
        startLine: p.line + 1,
        endLine: p.line + 1,
        body: `${item.notification.title}: ${p.message}`,
      },
    ],
    preferSessionForPath: p.path,
    origin: "askBox",
    onProgress,
  }).catch(() => false);
  if (!sent) setNewsPhase(item.key, null);
  return sent;
}

/** Opens what the item is about: its file at the line, or its notification's first action. */
export function openNews(item: NewsItem) {
  const p = item.problem;
  if (p) {
    void editorService().openFile(p.path, { selection: { line: p.line, col: p.col ?? 0 } });
    return;
  }
  const run = item.notification.actions?.[0]?.run;
  dismissBalloon(item.id);
  if (run) run();
  else toolWindowService().show(NOTIFICATIONS_TOOL_WINDOW, true);
}

/** Three lines around the problem: the open editor's text (unsaved edits included), else the file's. */
function linesAround(text: string, line: number): { n: number; text: string }[] {
  const all = text.split("\n");
  const out: { n: number; text: string }[] = [];
  for (let i = Math.max(0, line - 1); i <= Math.min(all.length - 1, line + 1); i++)
    out.push({ n: i, text: all[i] ?? "" });
  return out;
}

/** The lines around a problem: from its open editor when there is one, else read from disk. */
function usePeekLines(problem: NewsProblemLike | undefined, open: boolean) {
  const path = problem?.path;
  const line = problem?.line;
  const [file, setFile] = useState<{ path: string; text: string | null } | null>(null);
  const openText = open && path !== undefined ? editorsFor(path)[0]?.view.state.doc.toString() : undefined;
  const inEditor = openText !== undefined;
  useEffect(() => {
    if (!open || path === undefined || inEditor) return;
    let cancelled = false;
    void call(commands.fsReadText(path))
      .then((text) => !cancelled && setFile({ path, text: text ?? null }))
      .catch(() => !cancelled && setFile({ path, text: null }));
    return () => {
      cancelled = true;
    };
  }, [open, path, inEditor]);
  if (!open || path === undefined || line === undefined) return null;
  const text = openText ?? (file?.path === path ? file.text : null);
  return text == null ? null : linesAround(text, line);
}

type NewsProblemLike = { path: string; line: number };

function ToneIcon({ tone }: { tone: Tone }) {
  // The item is the live region: the spinner inside it is decoration, not a second status.
  if (tone === "fixing")
    return (
      <span className={styles.toneIcon} aria-hidden="true">
        <Spinner size={14} />
      </span>
    );
  const name = tone === "fixed" ? "check" : tone;
  return <Icon name={name} size={14} className={clsx(styles.toneIcon, styles[`icon-${tone}`])} />;
}

/** The status bar's news item. */
export function StatusNews() {
  const txt = useTx();
  const shownText = useShownText();
  const items = useNewsItems();
  const notifications = useNotifications((s) => s.items);
  const { current, lastIndex, hiddenAfter, phase } = useStatusNews();
  const [peek, setPeek] = useState(false);
  const peekTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const wheel = useRef(0);
  const anchor = useRef<HTMLDivElement>(null);
  const shownNotifications = useMemo(() => notifications.filter((n) => n.balloon), [notifications]);

  useFadeTimers(shownNotifications, peek);
  useProblemResolution(items);

  const item = currentItem(items, current, lastIndex);
  const index = item ? items.indexOf(item) : 0;
  useEffect(() => {
    if (item && (item.key !== current || index !== lastIndex))
      useStatusNews.setState({ current: item.key, lastIndex: index });
  }, [item, current, index, lastIndex]);
  useEffect(() => () => clearTimeout(peekTimer.current), []);

  const hidden = isHidden(items, hiddenAfter);
  const count = items.length;
  if (!item) return null;
  if (hidden) {
    const errors = items.filter((i) => i.level === "error").length;
    return (
      <button
        type="button"
        className={clsx(styles.count, errors > 0 && styles.countError)}
        aria-label={count === 1 ? txt("1 notification. Show it") : txt`${count} notifications. Show them`}
        onClick={() => showNews(item.key)}
      >
        <Icon name={errors > 0 ? "error" : "info"} size={12} />
        <span>{count}</span>
      </button>
    );
  }

  const tone = toneOf(item, phase.get(item.key));
  const shown = shownText(item.notification);
  const heading = tone === "fixing" ? txt("Claude is fixing") : tone === "fixed" ? txt("Fixed") : shown.title;
  const message = item.problem
    ? item.problem.message
    : typeof item.notification.body === "string"
      ? item.notification.verbatim
        ? item.notification.body
        : txt(item.notification.body)
      : "";
  const bodyNode = !item.problem && typeof item.notification.body !== "string" ? item.notification.body : null;
  const place = item.problem ? placeLabel(item.problem) : null;
  const go = (delta: number) => showNews(stepKey(items, item.key, delta));
  const openPeek = () => {
    clearTimeout(peekTimer.current);
    setPeek(true);
  };
  const closePeek = () => {
    clearTimeout(peekTimer.current);
    peekTimer.current = setTimeout(() => setPeek(false), PEEK_GRACE_MS);
  };
  const label = [heading, message, place].filter(Boolean).join(" · ");

  return (
    <VerbatimTextContext.Provider value={!!item.notification.verbatim}>
      <div
        ref={anchor}
        className={clsx(styles.news, styles[`tone-${tone}`])}
        // A failure is announced at once, as its balloon was; the rest politely.
        role={tone === "error" ? "alert" : "status"}
        data-status-news=""
        onPointerEnter={openPeek}
        onPointerLeave={closePeek}
        onFocus={openPeek}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) closePeek();
        }}
        onWheel={(e) => {
          if (items.length < 2) return;
          wheel.current += e.deltaY;
          if (Math.abs(wheel.current) < WHEEL_STEP) return;
          go(wheel.current > 0 ? 1 : -1);
          wheel.current = 0;
        }}
      >
        <button
          type="button"
          className={styles.main}
          aria-label={txt`Open: ${label}`}
          aria-keyshortcuts="Enter"
          onClick={() => openNews(item)}
        >
          <ToneIcon tone={tone} />
          <span className={styles.heading}>{heading}</span>
          {message && message !== heading && <span className={styles.message}>{message}</span>}
          {!message && bodyNode && <span className={styles.message}>{bodyNode}</span>}
          {place && (
            <span className={styles.place}>
              <Icon name="file" size={11} />
              {place}
            </span>
          )}
        </button>
        {items.length > 1 && (
          <span className={styles.dots} role="group" aria-label={txt`${count} waiting`}>
            {items.map((i, at) => {
              const t = toneOf(i, phase.get(i.key));
              const title = shownText(i.notification).title;
              const where = i.problem ? `, ${placeLabel(i.problem)}` : "";
              return (
                <button
                  key={i.key}
                  type="button"
                  className={clsx(styles.dot, styles[`dot-${t}`], i === item && styles.dotCurrent)}
                  aria-label={`${txt`${at + 1} of ${count}`}: ${title}${where}`}
                  aria-current={i === item ? "true" : undefined}
                  onClick={() => showNews(i.key)}
                />
              );
            })}
          </span>
        )}
        <IconButton
          icon="close"
          size="small"
          iconSize={12}
          title={txt("Hide until something new")}
          className={styles.hide}
          onClick={() => {
            setPeek(false);
            hideNews(Math.max(...items.map((i) => i.id)));
          }}
        />
      </div>
      {peek && (
        <Peek
          anchor={anchor}
          item={item}
          tone={tone}
          heading={heading}
          message={message}
          actions={shown.actions}
          onEnter={openPeek}
          onLeave={closePeek}
        />
      )}
    </VerbatimTextContext.Provider>
  );
}

function Peek({
  anchor,
  item,
  tone,
  heading,
  message,
  actions,
  onEnter,
  onLeave,
}: {
  anchor: RefObject<HTMLDivElement | null>;
  item: NewsItem;
  tone: Tone;
  heading: string;
  message: string;
  actions: Array<{ label: string; run: () => void }>;
  onEnter: () => void;
  onLeave: () => void;
}) {
  const txt = useTx();
  const lines = usePeekLines(item.problem, true);
  const p = item.problem;
  let body: ReactNode;
  if (p) {
    body = (
      <>
        {lines && lines.length > 0 && (
          <div className={styles.code} aria-hidden="true">
            {lines.map((l) => (
              <div key={l.n} className={clsx(styles.codeLine, l.n === p.line && styles.codeLineHit)}>
                <span className={styles.lineNumber}>{l.n + 1}</span>
                <span className={clsx(styles.lineText, l.n === p.line && tone !== "fixed" && styles.squiggle)}>
                  {l.text || " "}
                </span>
              </div>
            ))}
          </div>
        )}
        <div className={clsx(styles.peekMessage, styles[`message-${tone}`])}>{p.message}</div>
        <div className={styles.peekActions}>
          {tone !== "fixing" && tone !== "fixed" && (
            <button type="button" className={styles.primary} onClick={() => void fixWithClaude(item)}>
              {txt("Fix with Claude")}
            </button>
          )}
          <button type="button" className={styles.secondary} onClick={() => openNews(item)}>
            {txt("Open")}
            <kbd className={styles.key}>↵</kbd>
          </button>
          <span className={styles.peekHint}>{txt("Scroll for the next")}</span>
        </div>
      </>
    );
  } else {
    body = (
      <>
        {message && <div className={styles.peekMessage}>{message}</div>}
        {typeof item.notification.body !== "string" && item.notification.body && (
          <div className={styles.peekMessage}>{item.notification.body}</div>
        )}
        {actions.length > 0 && (
          <div className={styles.peekActions}>
            {actions.map((a, i) => (
              <button
                key={a.label}
                type="button"
                className={i === 0 ? styles.primary : styles.secondary}
                onClick={() => {
                  dismissBalloon(item.id);
                  a.run();
                }}
              >
                {a.label}
              </button>
            ))}
          </div>
        )}
      </>
    );
  }
  return (
    <Popup
      open
      anchor={anchor}
      placement="top-start"
      offset={6}
      unstyled
      trapFocus={false}
      autoFocus={false}
      role="group"
      aria-label={heading}
      onClose={onLeave}
    >
      <div
        className={styles.peek}
        onPointerEnter={onEnter}
        onPointerLeave={onLeave}
        onFocus={onEnter}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onLeave();
        }}
      >
        <div className={styles.peekHead}>
          <ToneIcon tone={tone} />
          <span className={clsx(styles.heading, styles[`heading-${tone}`])}>{heading}</span>
          {p && <span className={styles.peekPath}>{`${baseName(p.path)}:${p.line + 1}`}</span>}
        </div>
        {body}
      </div>
    </Popup>
  );
}

/** Next / previous / open / fix / hide, as actions (`workbench.news.*`). */
export function newsCommand(command: "next" | "previous" | "open" | "fix" | "hide"): boolean {
  const notifications = useNotifications.getState().items;
  const { current, lastIndex, resolved, hiddenAfter } = useStatusNews.getState();
  const items = newsItems(notifications, resolved);
  const item = currentItem(items, current, lastIndex);
  if (!item) return false;
  switch (command) {
    case "next":
    case "previous":
      showNews(stepKey(items, isHidden(items, hiddenAfter) ? null : item.key, command === "next" ? 1 : -1));
      return true;
    case "open":
      openNews(item);
      return true;
    case "fix":
      if (!item.problem) return false;
      void fixWithClaude(item);
      return true;
    case "hide":
      hideNews(Math.max(...items.map((i) => i.id)));
      return true;
  }
}
