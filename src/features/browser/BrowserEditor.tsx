/**
 * The browser pane: one row (history, the tabs, Claude, the page menu) over the selected tab's
 * page, a native web view laid over a placeholder kept in step with layout, zoom and visibility.
 * Every tab keeps its own view once shown; only the selected one shows. Console and requests show
 * in the Console and Network tool windows. While an IDE popup covers the pane the page shows as a
 * still frame.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { executeAction } from "@/platform/actions";
import { setContext } from "@/platform/context";
import { useTx } from "@/platform/i18n";
import { useProject } from "@/platform/project";
import { clampZoom } from "@/platform/zoom";
import { Button, EmptyState, Icon, Input } from "@/ui";
import { usePaneShown, useWebRunConfigs, type EditorInput } from "@/workbench/contributions";
import { displayUrl, hostLabel, pageRect, PAGE_SIZES } from "./model";
import { browserNative, type Frame } from "./native";
import { JsonDocument, jsonDocumentOf } from "./json/JsonDocument";
import { useCovered } from "./stillFrame";
import { ensureView, openTab, updateTab, useBrowser, type BrowserTab } from "./store";
import { TabRow } from "./TabRow";
import styles from "./Browser.module.css";

export const keyOf = (input: EditorInput) => (input.data as { key?: string } | undefined)?.key ?? input.key;

export function sizeLabel(size: (typeof PAGE_SIZES)[number], pane: { width: number; height: number } | null) {
  const s = size ?? pane;
  return s ? `${Math.round(s.width)} × ${Math.round(s.height)}` : "";
}

/** Keeps the native view over `placeholder`: position, size, zoom and whether it shows. */
function useNativeFrame(view: number | null, placeholder: HTMLElement | null, visible: boolean) {
  const zoom = useProject((s) => clampZoom(s.settings?.appearance?.zoom) / 100);
  useLayoutEffect(() => {
    if (view === null || !placeholder) return;
    let frame = 0;
    let last = "";
    const sync = () => {
      frame = 0;
      const r = placeholder.getBoundingClientRect();
      const shown = visible && r.width > 0 && r.height > 0 && placeholder.isConnected;
      const key = `${r.left},${r.top},${r.width},${r.height},${zoom},${shown}`;
      if (key === last) return;
      last = key;
      void browserNative
        .setFrame(view, { x: r.left, y: r.top, width: r.width, height: r.height, zoom }, shown)
        .catch(() => {});
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(sync);
    };
    sync();
    const resize = new ResizeObserver(schedule);
    resize.observe(placeholder);
    resize.observe(document.documentElement);
    window.addEventListener("resize", schedule);
    // Splitters and tool windows move the pane without resizing it.
    const moves = setInterval(schedule, 250);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      resize.disconnect();
      window.removeEventListener("resize", schedule);
      clearInterval(moves);
      // Hidden where it was: a tab behind the selected one keeps its size, so Claude can go on in it.
      const r = placeholder.getBoundingClientRect();
      void browserNative
        .setFrame(view, { x: r.left, y: r.top, width: r.width, height: r.height, zoom }, false)
        .catch(() => {});
    };
  }, [view, placeholder, visible, zoom]);
}

/** Gives the views of tabs never shown the page's size: Claude reads and clicks in them behind the selected tab. */
function useBackgroundSize(placeholder: HTMLElement | null, selected: string | null) {
  const zoom = useProject((s) => clampZoom(s.settings?.appearance?.zoom) / 100);
  const views = useBrowser((s) =>
    s.order
      .filter((key) => key !== selected && s.tabs[key]?.view != null)
      .map((key) => s.tabs[key]!.view)
      .join(","),
  );
  const sized = useRef(new Set<number>());
  useEffect(() => {
    if (!placeholder || !views) return;
    const r = placeholder.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return;
    const frame: Frame = { x: r.left, y: r.top, width: r.width, height: r.height, zoom };
    for (const view of views.split(",").map(Number)) {
      if (sized.current.has(view)) continue;
      sized.current.add(view);
      void browserNative.setFrame(view, frame, false).catch(() => {});
    }
  }, [placeholder, views, zoom]);
}

/** The page as a picture while it is hidden for an overlay. */
function useStill(view: number | null, covered: boolean) {
  const [still, setStill] = useState<{ view: number; src: string } | null>(null);
  useEffect(() => {
    if (!covered || view === null) return;
    let live = true;
    void browserNative
      .snapshot(view, false)
      .then((data) => live && setStill({ view, src: `data:image/jpeg;base64,${data}` }))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [covered, view]);
  return covered && still?.view === view ? still.src : null;
}

function PaneAskBar({ tab }: { tab: BrowserTab }) {
  const tx = useTx();
  const [reason, setReason] = useState<string | null>(null);
  const ask = tab.ask;
  if (!ask) return null;
  return (
    <div className={styles.ask} role="region" aria-label={tx`Open ${ask.site} in the browser?`}>
      <Icon name="warning" size={14} />
      <span className={styles.askTitle}>{tx`Open ${ask.site} in the browser?`}</span>
      {ask.reason && <span className={styles.askReason}>{ask.reason}</span>}
      {reason === null ? (
        <span className={styles.askButtons}>
          <Button size="small" variant="primary" onClick={() => ask.answer("once")}>
            {tx("Allow once")}
          </Button>
          <Button size="small" onClick={() => ask.answer("always")}>
            {tx`Always allow ${ask.site} in this project`}
          </Button>
          <Button size="small" variant="ghost" onClick={() => setReason("")}>
            {tx("Don't allow, tell Claude why…")}
          </Button>
        </span>
      ) : (
        <Input
          autoFocus
          className={styles.askInput}
          aria-label={tx("Why not? Claude reads this")}
          placeholder={tx("Why not? Claude reads this")}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") ask.answer("decline", reason.trim() || undefined);
            if (e.key === "Escape") {
              e.stopPropagation();
              setReason(null);
            }
          }}
        />
      )}
    </div>
  );
}

function StartPage({ tab }: { tab: string }) {
  const tx = useTx();
  const configs = useWebRunConfigs((s) => s.configs);
  const recent = useBrowser((s) => s.recent);
  return (
    <div className={styles.start}>
      {configs.length > 0 && (
        <section className={styles.startSection} aria-label={tx("Run configurations")}>
          <h3 className={styles.startHeading}>{tx("Run configurations")}</h3>
          {configs.map((c) => (
            <div key={c.id} className={styles.startRow}>
              <Icon name="web" size={16} />
              <span className={styles.startName}>{c.name}</span>
              <span className={styles.startUrl}>{c.url}</span>
              {c.running ? (
                <Button size="small" onClick={() => void executeAction("browser.openUrl", { url: c.url, tab })}>
                  {tx("Open")}
                </Button>
              ) : (
                <Button size="small" onClick={() => void executeAction("run.runAndOpen", c.id)}>
                  {tx("Run and open")}
                </Button>
              )}
            </div>
          ))}
        </section>
      )}
      {recent.length > 0 && (
        <section className={styles.startSection} aria-label={tx("Recent")}>
          <h3 className={styles.startHeading}>{tx("Recent")}</h3>
          {recent.map((r) => (
            <button
              key={r.url}
              type="button"
              className={styles.startRow}
              onClick={() => void executeAction("browser.openUrl", { url: r.url, tab })}
            >
              <Icon name="clock" size={16} />
              <span className={styles.startName}>{r.title}</span>
              <span className={styles.startUrl}>{displayUrl(r.url)}</span>
            </button>
          ))}
        </section>
      )}
      {!configs.length && !recent.length && (
        <EmptyState title={tx("Type an address, or run a configuration with an application URL")} />
      )}
    </div>
  );
}

export function BrowserEditor(_props: { input: EditorInput }) {
  const tx = useTx();
  const key = useBrowser((s) => s.selected);
  const tab = useBrowser((s) => (s.selected ? s.tabs[s.selected] : undefined));
  const shown = usePaneShown();
  const [pane, setPane] = useState<HTMLDivElement | null>(null);
  const [placeholder, setPlaceholder] = useState<HTMLDivElement | null>(null);
  const [paneSize, setPaneSize] = useState<{ width: number; height: number } | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const covered = useCovered(pane);
  const view = tab?.view ?? null;
  const hasPage = !!tab?.url && tab.url !== "about:blank";
  const overlay = !!tab?.stopped || !!tab?.crashed || (!!tab?.error && !tab.loading);
  // A JSON document shows in the JSON viewer, with the native page hidden behind it.
  const jsonDoc = overlay ? null : jsonDocumentOf(tab);
  useNativeFrame(view, placeholder, shown && !covered && hasPage && !overlay && !tab?.unavailable && !jsonDoc);
  useBackgroundSize(placeholder, key);
  const still = useStill(view, covered && hasPage && !jsonDoc);

  // The Browser tab came back with the project before any browser tab did: it starts with one.
  useEffect(() => {
    if (key === null) openTab();
  }, [key]);

  // A tab's page opens when the tab is first shown (a restored tab is an address until then).
  useEffect(() => {
    if (key !== null && shown) void ensureView(key).catch(() => {});
  }, [key, shown]);

  // What changed in the tab on screen has been seen.
  const changed = !!tab?.changed;
  useEffect(() => {
    if (key !== null && shown && changed && document.hasFocus()) updateTab(key, { changed: false });
  }, [key, shown, changed]);

  useLayoutEffect(() => {
    const el = stage.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setPaneSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // `browserFocus`: the page or the pane's own controls have the keyboard (the pane's shortcuts apply).
  const [domFocus, setDomFocus] = useState(false);
  const focused = shown && (domFocus || !!tab?.focused);
  useEffect(() => {
    if (!focused) return;
    setContext("browserFocus", true);
    return () => setContext("browserFocus", false);
  }, [focused]);

  if (!tab) return null;
  const size = PAGE_SIZES[tab.size] ?? null;
  const rect = paneSize ? pageRect(paneSize, size) : null;
  return (
    <div
      ref={setPane}
      data-browser-pane
      className={styles.pane}
      onFocus={() => setDomFocus(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDomFocus(false);
      }}
    >
      <TabRow sizeLabel={sizeLabel(size, paneSize)} />
      <PaneAskBar tab={tab} />
      <div ref={stage} className={styles.stage}>
        {rect && (
          <div
            ref={setPlaceholder}
            className={styles.page}
            style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
          />
        )}
        {still && rect && (
          <figure
            className={styles.still}
            style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
          >
            <img src={still} alt={tx("Still frame of the page")} className={styles.stillImage} />
            <figcaption className={styles.stillLabel}>
              {tx("Still frame · live again when the popup closes")}
            </figcaption>
          </figure>
        )}
        {jsonDoc && <JsonDocument tab={tab} entry={jsonDoc} />}
        {tab.unavailable ? (
          <EmptyState title={tx("The built-in browser isn't available on this platform")}>{tab.unavailable}</EmptyState>
        ) : !hasPage && !tab.loading ? (
          <StartPage tab={tab.key} />
        ) : tab.stopped ? (
          <EmptyState
            title={tx("App stopped")}
            actions={
              <Button size="small" onClick={() => view !== null && void browserNative.history(view, "reload")}>
                {tx("Reload")}
              </Button>
            }
          >
            {hostLabel(tab.url)}
          </EmptyState>
        ) : tab.crashed ? (
          <EmptyState
            title={tx("The page stopped responding")}
            actions={
              <Button size="small" onClick={() => view !== null && void browserNative.history(view, "reload")}>
                {tx("Reload")}
              </Button>
            }
          />
        ) : tab.error && !tab.loading ? (
          <EmptyState
            title={tx`Can't open ${hostLabel(tab.url) || tab.url}`}
            actions={
              <Button size="small" onClick={() => view !== null && void browserNative.history(view, "reload")}>
                {tx("Try Again")}
              </Button>
            }
          >
            {tab.error}
          </EmptyState>
        ) : null}
      </div>
    </div>
  );
}
