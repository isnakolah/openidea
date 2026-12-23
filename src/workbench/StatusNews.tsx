/**
 * News in the status bar (see `newsModel.ts`): one line where the path of the file is without it. What happened, its
 * place, Undo or one action, which of how many it is, and ✕. Nothing opens over the editor: clicking the words goes
 * to the code, or to the Notifications window with the whole text and the other actions. It never takes focus;
 * balloons stay for windows without a status bar.
 */
import clsx from "clsx";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type MouseEvent,
} from "react";
import { diagnosticsFor, subscribeDiagnostics } from "@/editor/lsp/diagnostics";
import { executeAction } from "@/platform/actions";
import { tx, useTx, VerbatimTextContext } from "@/platform/i18n";
import { Icon, IconButton, Spinner, tooltipAttrs } from "@/ui";
import { calm, mo, MotionGroup } from "@/ui/motion";
import { EASE, TIME } from "@/ui/motion/names";
import { handBusy } from "@/ui/motion/quiet";
import { editorService, toolWindowService, type EnqueueProgress } from "./contributions";
import { NOTIFICATIONS_TOOL_WINDOW, useShownText } from "./Notifications";
import { balloonTimeout, dismissBalloon, useNotifications, type IdeNotification } from "./notificationStore";
import {
  currentItem,
  FIXED_LINGER_MS,
  hideNews,
  isHidden,
  MAX_PROBLEM_ITEMS,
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

type Tone = "error" | "warning" | "info" | "ok" | "fixing" | "fixed";

function toneOf(item: NewsItem, phase: NewsPhase | undefined): Tone {
  if (phase === "fixing") return "fixing";
  if (phase === "fixed") return "fixed";
  const { tone, actions } = item.notification;
  return !item.problem && (tone === "ok" || actions?.some((a) => a.undo)) ? "ok" : item.level;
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
 * What only informs leaves after its time in the active window, while neither the pointer nor the
 * keyboard is on it; a warning or a failure stays until it is handled.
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

/** This item leaves; the others of its notification stay. */
function closeNews(item: NewsItem) {
  if (!item.problem) return dismissBalloon(item.id);
  resolveNews(item.key);
  const n = useNotifications.getState().items.find((x) => x.id === item.id);
  const { resolved } = useStatusNews.getState();
  // None of its problems is left: the notification is no longer news (it stays logged).
  if (n?.problems?.slice(0, MAX_PROBLEM_ITEMS).every((_, i) => resolved.has(problemKey(n.id, i)))) dismissBalloon(n.id);
}

/** Its problem is gone: "Fixed" for a moment when Claude was on it, then the item leaves. */
function problemGone(item: NewsItem) {
  const done = () => {
    fixedTimers.delete(item.key);
    closeNews(item);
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
  const name = tone === "fixed" || tone === "ok" ? "check" : tone;
  return <Icon name={name} size={14} className={clsx(styles.toneIcon, styles[`icon-${tone}`])} />;
}

/** A new item is drawn from its icon to its end; under reduced motion it only fades in. */
function unroll(el: HTMLElement) {
  if (typeof el.animate !== "function" || el.ownerDocument.hidden || handBusy()) return;
  const still = calm();
  const from = still ? {} : { clipPath: "inset(0 100% 0 0 round 6px)" };
  const to = still ? {} : { clipPath: "inset(0 0 0 0 round 6px)" };
  el.animate(
    [
      { ...from, opacity: 0 },
      { ...to, opacity: 1 },
    ],
    { duration: still ? TIME.fast : TIME.slow, easing: EASE },
  );
}

/** Unrolls an item that arrived. One that waited behind another, or says more of the same, only takes its place. */
function useArrival(
  notice: { readonly current: HTMLElement | null },
  items: readonly NewsItem[],
  shown: NewsItem | null,
) {
  const before = useRef<{ newest: number; id: number | null; key: string | undefined } | null>(null);
  useLayoutEffect(() => {
    const was = before.current;
    before.current = {
      newest: Math.max(was?.newest ?? 0, ...items.map((i) => i.id)),
      id: shown?.id ?? null,
      key: shown?.notification.key,
    };
    if (!was || !shown || !notice.current) return;
    const same = was.key !== undefined && was.key === shown.notification.key;
    if (was.id === null || (shown.id > was.newest && !same)) unroll(notice.current);
  }, [notice, items, shown]);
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
  /** Where the keyboard was before it came to the item. */
  const from = useRef<HTMLElement | null>(null);
  const notice = useRef<HTMLElement | null>(null);
  const element = useCallback((el: HTMLElement | null) => {
    const left = notice.current;
    notice.current = el;
    if (el) return;
    // An item that leaves from under the keyboard gives it back, and reports neither it nor the pointer leaving.
    if (left?.contains(document.activeElement) && from.current?.isConnected)
      from.current.focus({ preventScroll: true });
    setHovered(false);
    setFocused(false);
  }, []);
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

  const visible = isHidden(items, hiddenAfter) ? null : item;
  useArrival(notice, items, visible);

  if (!visible)
    return (
      <MotionGroup when={false} className={styles.holder}>
        {null}
      </MotionGroup>
    );

  const count = items.length;
  const tone = toneOf(visible, phase.get(visible.key));
  const shown = shownText(visible.notification);
  const title = tone === "fixing" ? txt("Claude is fixing") : tone === "fixed" ? txt("Fixed") : shown.title;
  const { body, verbatim } = visible.notification;
  const message = visible.problem
    ? visible.problem.message
    : typeof body === "string"
      ? verbatim
        ? body
        : txt(body)
      : (body ?? null);
  const words = message && message !== title ? message : null;
  const said = typeof words === "string" ? [title, words] : [title];
  const label = said.join(" · ");
  const place = visible.problem ? placeLabel(visible.problem) : null;
  const go = (delta: number) => showNews(stepKey(items, visible.key, delta));
  const own = shown.actions.slice(0, visible.notification.actions?.length ?? 0);
  const action = visible.problem ? undefined : (own.find((a) => a.undo) ?? own[0]);
  const run = (e: MouseEvent<HTMLButtonElement>, act: () => void) => {
    // The button leaves with its item: the keyboard goes back to where it was.
    if (e.currentTarget === document.activeElement) {
      e.currentTarget.blur();
      if (from.current?.isConnected) from.current.focus({ preventScroll: true });
    }
    dismissBalloon(visible.id);
    act();
  };

  return (
    <MotionGroup when className={styles.holder}>
      <VerbatimTextContext.Provider value={!!verbatim}>
        <div
          ref={element}
          {...mo("news", undefined, { out: "fade" })}
          className={styles.news}
          // A failure is announced at once, as its balloon was; the rest politely.
          role={tone === "error" ? "alert" : "status"}
          data-status-news=""
          data-tone={tone}
          onPointerEnter={() => setHovered(true)}
          onPointerLeave={() => setHovered(false)}
          onFocus={(e) => {
            const before = e.relatedTarget;
            if (!e.currentTarget.contains(before)) from.current = before instanceof HTMLElement ? before : null;
            setFocused(e.target.matches(":focus-visible"));
          }}
          onBlur={() => setFocused(false)}
          onWheel={(e) => {
            if (count < 2) return;
            wheel.current += e.deltaY;
            if (Math.abs(wheel.current) < WHEEL_STEP) return;
            go(wheel.current > 0 ? 1 : -1);
            wheel.current = 0;
          }}
        >
          {/* First: the status bar measures how far the words can give way. */}
          <button
            type="button"
            className={clsx(styles.main, words && styles.headed)}
            aria-label={txt`Open: ${label}`}
            {...tooltipAttrs(
              visible.problem ? txt("Open in the editor") : txt("Show in Notifications"),
              undefined,
              true,
            )}
            aria-keyshortcuts="Enter"
            onClick={() => openNews(visible)}
          >
            <ToneIcon tone={tone} />
            <span
              className={styles.text}
              data-tooltip-clipped={words && typeof words !== "string" ? undefined : said.join(": ")}
            >
              {words && <b className={styles.head}>{title}</b>}
              <span className={styles.words}>{words ?? title}</span>
            </span>
          </button>
          {place && (
            <button
              type="button"
              className={styles.place}
              aria-label={txt`Open ${place}`}
              {...tooltipAttrs(txt`Open ${place}`, undefined, true)}
              onClick={() => openNews(visible)}
            >
              {place}
            </button>
          )}
          {action && (
            <button type="button" className={clsx(styles.button, styles.action)} onClick={(e) => run(e, action.run)}>
              {action.label}
            </button>
          )}
          {visible.problem && tone !== "fixing" && tone !== "fixed" && (
            <button
              type="button"
              className={clsx(styles.button, styles.action)}
              onClick={(e) => {
                // This button goes away while Claude works: the keyboard stays on the item.
                if (e.currentTarget === document.activeElement) notice.current?.querySelector("button")?.focus();
                void fixWithClaude(visible);
              }}
            >
              {txt("Fix with Claude")}
            </button>
          )}
          {count > 1 && (
            <button
              type="button"
              className={clsx(styles.button, styles.step)}
              aria-label={txt`${index + 1} of ${count}. Show the next`}
              {...tooltipAttrs(txt("Show the next one. All of them are in Notifications"), undefined, true)}
              onClick={() => go(1)}
            >
              {txt`${index + 1} of ${count}`}
            </button>
          )}
          <IconButton
            icon="close"
            size="small"
            title={txt("Dismiss")}
            className={styles.dismiss}
            onClick={() => closeNews(visible)}
          />
        </div>
      </VerbatimTextContext.Provider>
    </MotionGroup>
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
