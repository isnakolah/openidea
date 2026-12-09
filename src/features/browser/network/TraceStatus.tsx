/**
 * The status bar's trace of the request selected in the Network tool window: its trace id and
 * which of the services that handled it (BFF, API) a Run session serves now.
 */
import { useEffect, useReducer } from "react";
import { executeAction } from "@/platform/actions";
import { writeClipboardText } from "@/platform/clipboard";
import { useTx, type tx as Tx } from "@/platform/i18n";
import { BarButton, showContextMenu } from "@/ui";
import { notifications, runOutput, useNetworkRequestLinker } from "@/workbench/contributions";
import { useBrowser } from "../store";
import { requestKey, useNetworkLinks } from "./links";
import { useNetworkUi, usePage } from "./state";

/** `BFF`, `BFF and API`, `BFF, API and Worker`. */
function names(list: readonly string[], tx: typeof Tx): string {
  if (list.length < 2) return list.join("");
  const rest = list.slice(0, -1).join(", ");
  const last = list[list.length - 1];
  return tx`${rest} and ${last}`;
}

/** `BFF and API running`, `BFF running, API not running`, `BFF and API not running`. */
export function runningLabel(labels: readonly string[], running: readonly boolean[], tx: typeof Tx): string {
  const on = labels.filter((_, i) => running[i]);
  const off = labels.filter((_, i) => !running[i]);
  const up = names(on, tx);
  const down = names(off, tx);
  if (!off.length) return tx`${up} running`;
  if (!on.length) return tx`${down} not running`;
  return tx`${up} running, ${down} not running`;
}

/** Re-renders when a Run session starts, stops or changes state. */
function useRunSessionsVersion() {
  const [version, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => runOutput()?.onSessionsChange?.(bump), []);
  return version;
}

export function NetworkTraceStatus() {
  const tx = useTx();
  const page = usePage("network");
  const id = useNetworkUi((s) => (page ? (s.selected[page] ?? null) : null));
  const entry = useBrowser((s) => (page && id !== null ? s.tabs[page]?.network.find((e) => e.id === id) : undefined));
  const link = useNetworkLinks((s) => (entry ? s.handlers[requestKey(entry)] : undefined));
  const linker = useNetworkRequestLinker((s) => s.linker);
  useRunSessionsVersion();
  if (!page || !entry?.traceId) return null;
  const traceId = entry.traceId;
  const short = traceId.slice(0, 8);
  const hops = link?.hops ?? [];
  const running = hops.length && linker?.hopsRunning ? linker.hopsRunning(hops) : null;
  const label = [
    tx`trace ${short}`,
    running
      ? runningLabel(
          hops.map((h) => h.label),
          running,
          tx,
        )
      : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const copy = async () => {
    await writeClipboardText(traceId);
    notifications().notify({ level: "info", title: tx("Copied the trace id"), key: "browser.network.copied" });
  };
  return (
    <BarButton
      mono
      tooltip={tx`Show the server log for trace ${traceId}`}
      onClick={() => void executeAction("browser.network.showServerLog", { tab: page, id: entry.id })}
      onContextMenu={(e) => {
        e.preventDefault();
        showContextMenu(e, [
          {
            label: tx("Show Server Log for This Trace"),
            run: () => void executeAction("browser.network.showServerLog", { tab: page, id: entry.id }),
          },
          { label: tx("Copy Trace ID"), icon: "copy", run: () => void copy() },
        ]);
      }}
    >
      {label}
    </BarButton>
  );
}
