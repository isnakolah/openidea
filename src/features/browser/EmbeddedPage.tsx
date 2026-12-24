/** A browser tab's page inside another view, at a device's size. The Browser tab leaves it alone meanwhile. */
import { useEffect, useLayoutEffect, useState } from "react";
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import { Button, EmptyState } from "@/ui";
import { usePaneShown, type EmbeddedPageProps } from "@/workbench/contributions";
import { hostLabel, WOKE } from "./model";
import { browserNative } from "./native";
import { useNativeFrame, useStill } from "./pageFrame";
import { useCovered } from "./stillFrame";
import { ensureView, useBrowser } from "./store";
import styles from "./Browser.module.css";

/** Around the page, in pixels. */
const MARGIN = 24;

export function EmbeddedPage({ page, size, className, onWidth }: EmbeddedPageProps) {
  const tx = useTx();
  const tab = useBrowser((s) => s.tabs[page]);
  const mine = useBrowser((s) => s.embedded === page);
  const shown = usePaneShown();
  const [pane, setPane] = useState<HTMLDivElement | null>(null);
  const [placeholder, setPlaceholder] = useState<HTMLDivElement | null>(null);
  const [room, setRoom] = useState<{ width: number; height: number } | null>(null);
  // The view is this pane's only once the Browser tab has let go of it: both would place it.
  const view = mine ? (tab?.view ?? null) : null;
  const covered = useCovered(pane, view);
  const down = !!tab && (tab.stopped || tab.crashed || (!!tab.error && !tab.loading));
  const showing = !!tab?.url && !down && !tab.unavailable;
  useNativeFrame(view, placeholder, shown && !covered && showing);
  const still = useStill(view, covered && showing);

  useLayoutEffect(() => {
    if (!shown) return;
    useBrowser.setState({ embedded: page });
    return () => useBrowser.setState((s) => (s.embedded === page ? { embedded: null } : s));
  }, [page, shown]);

  const missing = !!tab && tab.view === null && !tab.unavailable;
  useEffect(() => {
    if (mine && missing) void ensureView(page).catch(() => {});
  }, [page, mine, missing]);

  useLayoutEffect(() => {
    if (!pane) return;
    const measure = () => setRoom({ width: pane.clientWidth, height: pane.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(pane);
    return () => observer.disconnect();
  }, [pane]);

  const width = room ? Math.max(0, Math.min(size.width, room.width - 2 * MARGIN)) : null;
  useEffect(() => {
    if (width) onWidth?.(width);
  }, [width, onWidth]);

  if (!tab) return null;
  const height = room ? Math.max(0, Math.min(size.height, room.height - 2 * MARGIN)) : 0;
  const rect = room &&
    width !== null && {
      left: Math.round((room.width - width) / 2),
      top: Math.round((room.height - height) / 2),
      width,
      height,
    };
  const again = (label: string) => (
    <Button size="small" onClick={() => tab.view !== null && void browserNative.history(tab.view, "reload")}>
      {label}
    </Button>
  );
  return (
    <div ref={setPane} data-browser-pane className={clsx(styles.stage, styles.embedded)}>
      {rect && <div ref={setPlaceholder} className={clsx(styles.page, className)} style={rect} />}
      {still && rect && (
        <figure className={clsx(styles.still, className)} style={rect}>
          <img src={still} alt={tx("Still frame of the page")} className={styles.stillImage} />
          <figcaption className={styles.stillLabel}>{tx("Still frame · live again when the popup closes")}</figcaption>
        </figure>
      )}
      <p role="status" className={styles.woke} title={tab.woke && !down ? tx(WOKE) : undefined}>
        {tab.woke && !down && tx("Loaded again")}
      </p>
      {tab.unavailable ? (
        <EmptyState title={tx("The built-in browser isn't available on this platform")}>{tab.unavailable}</EmptyState>
      ) : tab.stopped ? (
        <EmptyState title={tx("App stopped")} actions={again(tx("Reload"))}>
          {hostLabel(tab.url)}
        </EmptyState>
      ) : tab.crashed ? (
        <EmptyState title={tx("The page stopped responding")} actions={again(tx("Reload"))} />
      ) : tab.error && !tab.loading ? (
        <EmptyState title={tx`Can't open ${hostLabel(tab.url) || tab.url}`} actions={again(tx("Try Again"))}>
          {tab.error}
        </EmptyState>
      ) : null}
    </div>
  );
}
