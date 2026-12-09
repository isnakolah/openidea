/**
 * A JSON document the built-in browser loaded, shown in the JSON viewer instead of the page's raw
 * text: its kept text, the native view's status and headers, and the routes that served it.
 */
import { useEffect, useState } from "react";
import { useTx } from "@/platform/i18n";
import { maybeEditorService, useNetworkRequestLinker } from "@/workbench/contributions";
import type { NetworkEntry } from "../model";
import { browserNative } from "../native";
import { askHandler, requestKey, useNetworkLinks } from "../network/links";
import type { BrowserTab } from "../store";
import { JsonView } from "./JsonView";
import { isJsonContentType } from "./model";
import { openJsonInEditor } from "./openInEditor";
import styles from "./JsonView.module.css";

/** The document entry of the page shown now, when it is a JSON document whose text was kept. */
export function jsonDocumentOf(tab: BrowserTab | undefined): NetworkEntry | null {
  if (!tab?.url || tab.loading) return null;
  for (let i = tab.network.length - 1; i >= 0; i--) {
    const e = tab.network[i]!;
    if (e.via !== "document") continue;
    return e.url === tab.url && e.hasBody && isJsonContentType(e.contentType) ? e : null;
  }
  return null;
}

export function JsonDocument({ tab, entry }: { tab: BrowserTab; entry: NetworkEntry }) {
  const tx = useTx();
  // The text read for which request: a new document shows nothing until its own text is read.
  const [read, setRead] = useState<{ id: number; text: string } | null>(null);
  const text = read?.id === entry.id ? read.text : null;
  const linker = useNetworkRequestLinker((s) => s.linker);
  const link = useNetworkLinks((s) => s.handlers[requestKey(entry)]);
  useEffect(() => {
    let live = true;
    const id = entry.id;
    if (tab.view !== null)
      void browserNative
        .networkBody(tab.view, id)
        .then((b) => live && setRead({ id, text: b.response ?? "" }))
        .catch(() => live && setRead({ id, text: "" }));
    return () => {
      live = false;
    };
  }, [tab.view, entry.id]);
  useEffect(() => {
    if (linker) askHandler(linker, entry);
  }, [linker, entry]);
  if (text === null) return <div className={styles.document} aria-busy="true" aria-label={tx("Reading…")} />;
  return (
    <div className={styles.document}>
      <JsonView
        text={text}
        url={entry.url}
        status={entry.status}
        contentType={entry.contentType}
        size={entry.size}
        headers={entry.responseHeaders.length ? entry.responseHeaders : null}
        headersUnavailableReason={
          entry.responseHeaders.length ? null : tx("The page's headers are available on macOS only")
        }
        servedBy={link?.hops ?? null}
        onOpenInEditor={(pretty) => void openJsonInEditor(pretty)}
        onOpenSource={(at) =>
          void maybeEditorService()?.openFile(at.path, { selection: { line: at.line, col: 0 }, focus: true })
        }
        onNavigate={(url) => tab.view !== null && void browserNative.navigate(tab.view, url, false)}
      />
    </div>
  );
}
