/**
 * A browser tab: one toolbar row, the page (a native web view laid over a placeholder kept in
 * step with layout, zoom and visibility). Its console and requests show in the Console and Network
 * tool windows. While an IDE popup covers the pane the page shows as a still frame.
 */
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import clsx from "clsx";
import { executeAction } from "@/platform/actions";
import { setContext } from "@/platform/context";
import { useTx } from "@/platform/i18n";
import { shortcutLabel } from "@/platform/keymap";
import { useProject } from "@/platform/project";
import { clampZoom } from "@/platform/zoom";
import { Button, EmptyState, Icon, IconButton, Input, Toolbar, showContextMenu } from "@/ui";
import { usePaneShown, useWebRunConfigs, type EditorInput } from "@/workbench/contributions";
import { addressToUrl, displayUrl, hostLabel, pageRect, PAGE_SIZES, securityBadge } from "./model";
import { browserNative } from "./native";
import { JsonDocument, jsonDocumentOf } from "./json/JsonDocument";
import { useCovered } from "./stillFrame";
import { ensureView, updateTab, useBrowser, type BrowserTab } from "./store";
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
      void browserNative.setFrame(view, { x: 0, y: 0, width: 0, height: 0, zoom }, false).catch(() => {});
    };
  }, [view, placeholder, visible, zoom]);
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

function Address({ tab }: { tab: BrowserTab }) {
  const tx = useTx();
  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const badge = securityBadge(tab.url);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const url = addressToUrl(draft ?? "");
    if (!url) {
      setInvalid(true);
      return;
    }
    setDraft(null);
    setInvalid(false);
    void executeAction("browser.openUrl", { url, reuse: true, focus: true, source: "user", tab: tab.key });
  };
  return (
    <form className={clsx(styles.address, invalid && styles.addressInvalid)} onSubmit={submit} role="search">
      {badge === "secure" && (
        <Icon name="lock" size={14} className={styles.badgeIcon} aria-label={tx("Secure connection")} />
      )}
      {badge === "insecure" && (
        <Icon name="unlock" size={14} className={styles.badgeIcon} aria-label={tx("Not secure")} />
      )}
      <Input
        data-browser-address
        variant="bare"
        className={styles.addressInput}
        aria-label={tx("Address")}
        placeholder={tx("Address")}
        value={draft ?? displayUrl(tab.url)}
        invalid={invalid}
        autoSelect
        onChange={(e) => {
          setDraft(e.target.value);
          setInvalid(false);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape" && draft !== null) {
            e.preventDefault();
            e.stopPropagation();
            setDraft(null);
            setInvalid(false);
          }
        }}
        onBlur={() => setDraft(null)}
      />
      {badge === "devCert" && (
        <span className={styles.devCert} title={tx("The local development certificate")}>
          {tx("dev cert")}
        </span>
      )}
    </form>
  );
}

/** While Claude drives the tab: who, and what it is doing, left of the address. */
function ClaudeStatus({ tab }: { tab: BrowserTab }) {
  const tx = useTx();
  if (!tab.agent || tab.tookOver) return null;
  const doing = tab.agent.doing;
  return (
    <span className={styles.claudeStatus} role="status" aria-label={doing ? tx`Claude · ${doing}` : undefined}>
      <Icon name="agent-claude" size={14} />
      {doing ? (
        <span className={styles.claudeText} aria-hidden="true">
          <b className={styles.claudeName}>Claude</b>
          <span className={styles.claudeDoing}>{doing}</span>
        </span>
      ) : (
        <span className={styles.claudeText}>{tx("Claude is using the browser")}</span>
      )}
    </span>
  );
}

/** Take over while Claude drives; Hand back once the user has taken over. Right of the address. */
function ClaudeControl({ tab }: { tab: BrowserTab }) {
  const tx = useTx();
  if (tab.tookOver)
    return (
      <Button size="small" variant="primary" onClick={() => void executeAction("browser.handBack", { tab: tab.key })}>
        {tx("Hand back to Claude")}
        <kbd className={styles.kbdOnPrimary}>{shortcutLabel("browser.handBack")}</kbd>
      </Button>
    );
  if (!tab.agent) return null;
  return (
    <Button
      size="small"
      className={styles.takeOver}
      title={tx("Stop Claude using the browser so you can click and type in the page")}
      onClick={() => void executeAction("browser.takeOver", { tab: tab.key })}
    >
      {tx("Take over")}
      <kbd className={styles.kbd}>{shortcutLabel("browser.takeOver")}</kbd>
    </Button>
  );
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

function StartPage() {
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
                <Button size="small" onClick={() => void executeAction("browser.openUrl", { url: c.url, reuse: true })}>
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
              onClick={() => void executeAction("browser.openUrl", { url: r.url, reuse: true })}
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

export function BrowserEditor({ input }: { input: EditorInput }) {
  const tx = useTx();
  const key = keyOf(input);
  const tab = useBrowser((s) => s.tabs[key]);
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
  const still = useStill(view, covered && hasPage && !jsonDoc);

  useEffect(() => {
    void ensureView(key).catch(() => {});
  }, [key]);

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
  const driving = !!tab.agent && !tab.tookOver;

  return (
    <div
      ref={setPane}
      className={styles.pane}
      onFocus={() => setDomFocus(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDomFocus(false);
      }}
    >
      <Toolbar aria-label={tx("Browser")} className={clsx(styles.toolbar, driving && styles.driving)}>
        <IconButton
          icon="arrow-left"
          title={tx("Back")}
          disabled={!tab.canGoBack || view === null}
          onClick={() => view !== null && void browserNative.history(view, "back")}
        />
        <IconButton
          icon="arrow-right"
          title={tx("Forward")}
          disabled={!tab.canGoForward || view === null}
          onClick={() => view !== null && void browserNative.history(view, "forward")}
        />
        {tab.loading ? (
          <IconButton
            icon="close"
            title={tx("Stop Loading")}
            onClick={() => view !== null && void browserNative.history(view, "stop")}
          />
        ) : (
          <IconButton
            icon="refresh"
            title={tx("Reload")}
            disabled={view === null || !hasPage}
            onClick={() => view !== null && void browserNative.history(view, "reload")}
          />
        )}
        <ClaudeStatus tab={tab} />
        <Address tab={tab} />
        <ClaudeControl tab={tab} />
        <Button
          size="small"
          className={styles.size}
          aria-label={tx("Page size")}
          title={tx("Page size")}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            showContextMenu(
              { clientX: r.left, clientY: r.bottom },
              PAGE_SIZES.map((s, i) => ({
                label: s ? `${s.width} × ${s.height}` : tx("Fill the pane"),
                verbatim: !!s,
                checked: i === tab.size,
                run: () => updateTab(key, { size: i }),
              })),
            );
          }}
        >
          {sizeLabel(size, paneSize)}
          <Icon name="chevron-down" size={12} />
        </Button>
        <IconButton icon="toolwindow-browser-console" action="browser.showConsole" actionArg={{ tab: key }} />
        <IconButton icon="toolwindow-browser-network" action="browser.showNetwork" actionArg={{ tab: key }} />
        <IconButton
          icon="web-inspector"
          action="browser.openInspector"
          actionArg={{ tab: key }}
          disabled={view === null || !hasPage}
        />
        <IconButton
          icon="browser-safari"
          title={tx("Open in Safari")}
          disabled={!hasPage}
          onClick={() => void browserNative.openInSafari(tab.url)}
        />
      </Toolbar>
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
          <StartPage />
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
