/**
 * News in the status bar (see `newsModel.ts`): the item, its Undo, which of how many it is, Fix with
 * Claude, ✕ and the count that brings it back. Nothing opens over the editor: clicking goes to the code,
 * or to the Notifications window and its other actions. It never takes focus; balloons stay for windows without a
 * status bar.
 */
import clsx from "clsx";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { diagnosticsFor, subscribeDiagnostics } from "@/editor/lsp/diagnostics";
import { executeAction } from "@/platform/actions";
import { tx, useTx, VerbatimTextContext } from "@/platform/i18n";
import { Icon, IconButton, Spinner, tooltipAttrs } from "@/ui";
import { editorService, toolWindowService, type EnqueueProgress } from "./contributions";
import { NOTIFICATIONS_TOOL_WINDOW, useShownText } from "./Notifications";
import { balloonTimeout, dismissBalloon, useNotifications, type IdeNotification } from "./notificationStore";
import {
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

/** Opens what the item is about: its file at the line, else the Notifications window with its actions. */
export function openNews(item: NewsItem) {
  const p = item.problem;
  if (p) {
    void editorService().openFile(p.path, { selection: { line: p.line, col: p.col ?? 0 } });
    return;
  }
  // Logged news moves to the window's history; news that is not logged would be gone, so it stays.
  if (item.notification.logged) dismissBalloon(item.id);
  toolWindowService().show(NOTIFICATIONS_TOOL_WINDOW, true);
}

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
  const { current, lastIndex, back, hiddenAfter, phase } = useStatusNews();
  // Fading pauses while the pointer or the keyboard is on the item, so it can be read and answered.
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  // An item that leaves from under the pointer or the keyboard reports neither leaving it.
  const element = useCallback((el: HTMLElement | null) => {
    if (el) return;
    setHovered(false);
    setFocused(false);
  }, []);
  /** Where the keyboard was before it came to the item. */
  const from = useRef<HTMLElement | null>(null);
  const wheel = useRef(0);
  const shownNotifications = useMemo(() => notifications.filter((n) => n.balloon), [notifications]);

  useFadeTimers(shownNotifications, hovered || focused);
  useProblemResolution(items);

  const item = currentItem(items, { current, back, lastIndex });
  const index = item ? items.indexOf(item) : 0;
  useEffect(() => {
    if (!item) return;
    if (item.key !== current) useStatusNews.setState({ current: item.key, back: null, lastIndex: index });
    else if (index !== lastIndex) useStatusNews.setState({ lastIndex: index });
  }, [item, current, index, lastIndex]);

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
  const text = [heading, message !== heading && message].filter(Boolean).join(" · ");
  const label = [heading, message, place].filter(Boolean).join(" · ");
  const undo = item.problem ? undefined : shown.actions.find((a) => a.undo);

  return (
    <VerbatimTextContext.Provider value={!!item.notification.verbatim}>
      <div
        ref={element}
        className={clsx(styles.news, styles[`tone-${tone}`])}
        // A failure is announced at once, as its balloon was; the rest politely.
        role={tone === "error" ? "alert" : "status"}
        data-status-news=""
        onPointerEnter={() => setHovered(true)}
        onPointerLeave={() => setHovered(false)}
        onFocus={(e) => {
          const before = e.relatedTarget;
          if (!e.currentTarget.contains(before)) from.current = before instanceof HTMLElement ? before : null;
          setFocused(e.target.matches(":focus-visible"));
        }}
        onBlur={() => setFocused(false)}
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
          {...tooltipAttrs(item.problem ? txt("Open in the editor") : txt("Show in Notifications"), undefined, true)}
          aria-keyshortcuts="Enter"
          onClick={() => openNews(item)}
        >
          <ToneIcon tone={tone} />
          <span className={styles.text} data-tooltip-clipped={bodyNode ? undefined : text}>
            <span className={styles.heading}>{heading}</span>
            {message && message !== heading && <span className={styles.message}>{message}</span>}
            {!message && bodyNode && <span className={styles.message}>{bodyNode}</span>}
          </span>
          {place && (
            <span className={styles.place}>
              <Icon name="file" size={11} />
              <span className={styles.placeName}>{place}</span>
            </span>
          )}
        </button>
        {undo && (
          <button
            type="button"
            className={styles.undo}
            onClick={(e) => {
              // The button leaves with its item: the keyboard goes back to where it was.
              if (e.currentTarget === document.activeElement) {
                e.currentTarget.blur();
                if (from.current?.isConnected) from.current.focus({ preventScroll: true });
              }
              dismissBalloon(item.id);
              undo.run();
            }}
          >
            {undo.label}
          </button>
        )}
        {items.length > 1 && (
          <button
            type="button"
            className={styles.step}
            aria-label={txt`${index + 1} of ${count}. Show the next`}
            {...tooltipAttrs(txt("Next Notification"), undefined, true)}
            onClick={() => go(1)}
          >
            {txt`${index + 1} of ${count}`}
          </button>
        )}
        {item.problem && tone !== "fixing" && tone !== "fixed" && (
          <IconButton
            icon="agent-claude"
            size="small"
            iconSize={12}
            title={txt("Fix with Claude")}
            className={styles.fix}
            onClick={() => void fixWithClaude(item)}
          />
        )}
        <IconButton
          icon="close"
          size="small"
          iconSize={12}
          title={txt("Hide until something new")}
          className={styles.hide}
          onClick={() => hideNews(Math.max(...items.map((i) => i.id)))}
        />
      </div>
    </VerbatimTextContext.Provider>
  );
}

/** Next / previous / open / fix / hide, as actions (`workbench.news.*`). */
export function newsCommand(command: "next" | "previous" | "open" | "fix" | "hide"): boolean {
  const notifications = useNotifications.getState().items;
  const state = useStatusNews.getState();
  const { resolved, hiddenAfter } = state;
  const items = newsItems(notifications, resolved);
  const item = currentItem(items, state);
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
