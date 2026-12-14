/** Status bar widgets of the browser tab on screen: where it is, whose cookies, what Claude may open. */
import { useEffect, useState } from "react";
import { create } from "zustand";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import { isLinkedCheckout, useProject } from "@/platform/project";
import { BarButton, Icon } from "@/ui";
import { hostLabel, PAGE_SIZES } from "./model";
import { browserNative } from "./native";
import { useBrowser } from "./store";

/** The browser tab the editor shows, if it shows one. */
export const useActiveBrowser = create<{ key: string | null }>(() => ({ key: null }));

function useActiveTab() {
  const key = useActiveBrowser((s) => s.key);
  return useBrowser((s) => (key ? s.tabs[key] : undefined));
}

/** `{project} › {checkout} › Browser › {host}`, and the page size when one is chosen. */
export function BrowserLocationStatus() {
  const tx = useTx();
  const tab = useActiveTab();
  const project = useProject((s) => s.project?.displayName ?? s.project?.name ?? "");
  // A worktree names itself between the project and the browser; the main checkout needs no name.
  const checkout = useProject((s) => (isLinkedCheckout(s.project) ? (s.project?.root.split("/").pop() ?? "") : ""));
  if (!tab) return null;
  const host = hostLabel(tab.url);
  const size = PAGE_SIZES[tab.size];
  return (
    <span>
      {[project, checkout, tx("Browser"), host].filter(Boolean).join(" › ")}
      {size ? ` · ${size.width} × ${size.height}` : ""}
    </span>
  );
}

/** Whose the tabs are (this workspace's) and how many are pinned. */
export function BrowserTabsStatus() {
  const tx = useTx();
  const tab = useActiveTab();
  const pinned = useBrowser((s) => s.order.filter((key) => s.tabs[key]?.pinned).length);
  if (!tab) return null;
  const pins =
    pinned === 0
      ? tx("none pinned")
      : pinned === 1
        ? tx("1 pinned, kept across restarts")
        : tx`${pinned} pinned, kept across restarts`;
  return (
    <span title={tx("Each workspace (the main checkout or a worktree) keeps its own browser tabs")}>
      {tx("Tabs: this workspace")} · {pins}
    </span>
  );
}

export function BrowserProfileStatus() {
  const tx = useTx();
  const tab = useActiveTab();
  if (!tab) return null;
  return (
    <BarButton
      tooltip={tx("Site data of this project's browser, shared by all its workspaces")}
      onClick={() => void executeAction("browser.showSiteData")}
    >
      <Icon name="cookie" size={14} />
      {tx("Sign-ins and allowed sites: whole project")}
    </BarButton>
  );
}

/** What Claude may open without asking: the project's localhost, and the sites the user allowed. */
export function BrowserAccessStatus() {
  const tx = useTx();
  const tab = useActiveTab();
  const claude = useBrowser((s) => !!Object.values(s.tabs).some((t) => t.agent));
  const shown = !!tab || claude;
  const [sites, setSites] = useState<string[] | null>(null);
  useEffect(() => {
    if (!shown) return;
    let live = true;
    void browserNative
      .allowedSites()
      .then((list) => live && setSites(list))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [shown, tab?.url]);
  if (!shown || sites === null) return null;
  const label =
    sites.length === 0
      ? tx("Browser: localhost only")
      : tx(sites.length === 1 ? "Browser: localhost and 1 site" : "Browser: localhost and {count} sites").replace(
          "{count}",
          String(sites.length),
        );
  return (
    <BarButton
      tooltip={
        sites.length ? sites.join(", ") : tx("Claude opens the project's own localhost; other sites ask you first")
      }
      onClick={() => void executeAction("browser.showSiteData")}
    >
      {label}
    </BarButton>
  );
}
