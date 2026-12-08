/** Site data: what each site keeps in this project's browser profile, cleared per site or all at once. */
import { useEffect, useState } from "react";
import { create } from "zustand";
import { useTx, tx as translate } from "@/platform/i18n";
import { useProject } from "@/platform/project";
import { Button, Dialog, EmptyState } from "@/ui";
import { confirm } from "@/workbench/messages";
import { notifications } from "@/workbench/contributions";
import { browserNative, type SiteDataRecord } from "./native";
import styles from "./Browser.module.css";

export const useSiteDataDialog = create<{ open: boolean }>(() => ({ open: false }));

const KIND_LABELS: Record<SiteDataRecord["kinds"][number], string> = {
  cookies: "Cookies",
  localStorage: "Local storage",
  sessionStorage: "Session storage",
  indexedDb: "IndexedDB databases",
  cache: "Cache",
  serviceWorkers: "Service workers",
  other: "Other data",
};

function kindsText(record: SiteDataRecord, tx: typeof translate): string {
  return record.kinds.map((k) => tx(KIND_LABELS[k])).join(" · ");
}

/** Asks first, then clears every site's data for the project. */
export async function clearAllSiteData(): Promise<boolean> {
  const ok = await confirm({
    title: translate("Clear All Site Data"),
    message: translate(
      "Cookies, storage and caches of every site in this project's browser are removed. You will be signed out of the project's apps. Other projects and Safari keep theirs.",
    ),
    ok: translate("Clear All"),
    icon: "warning",
  });
  if (!ok) return false;
  try {
    await browserNative.clearSiteData(null);
    return true;
  } catch (error) {
    notifications().notify({
      level: "error",
      title: translate("Couldn't clear the site data"),
      body: error instanceof Error ? error.message : String(error),
    });
    return false;
  }
}

/** The sites Claude may open in this project without asking, each removable. */
function AllowedSites() {
  const tx = useTx();
  const [sites, setSites] = useState<string[]>([]);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let live = true;
    void browserNative
      .allowedSites()
      .then((list) => live && setSites(list))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [revision]);
  if (!sites.length) return null;
  return (
    <section className={styles.siteSection} aria-label={tx("Claude may always open")}>
      <h3 className={styles.siteHeading}>{tx("Claude may always open")}</h3>
      <ul className={styles.siteList}>
        {sites.map((site) => (
          <li key={site} className={styles.siteRow}>
            <span className={styles.siteText}>
              <span className={styles.siteName}>{site}</span>
            </span>
            <Button
              size="small"
              onClick={() => void browserNative.forgetSite(site).then(() => setRevision((n) => n + 1))}
            >
              {tx("Remove")}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function SiteDataBody() {
  const tx = useTx();
  const [records, setRecords] = useState<SiteDataRecord[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cleared, setCleared] = useState<ReadonlySet<string>>(new Set());
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let live = true;
    browserNative
      .siteData()
      .then((list) => live && setRecords(list))
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
    };
  }, [revision]);
  const clear = async (name: string) => {
    try {
      await browserNative.clearSiteData([name]);
      setCleared((s) => new Set([...s, name]));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  if (error) return <EmptyState title={tx("Couldn't read the site data")}>{error}</EmptyState>;
  if (!records) return <div className={styles.siteLoading}>{tx("Loading…")}</div>;
  return (
    <div className={styles.siteData}>
      {records.length === 0 ? (
        <EmptyState title={tx("No site has kept anything in this project yet")} />
      ) : (
        <ul className={styles.siteList} aria-label={tx("Site data")}>
          {records.map((r) => (
            <li key={r.name} className={styles.siteRow}>
              <span className={styles.siteText}>
                <span className={styles.siteName}>{r.name}</span>
                <span className={styles.siteKinds}>{cleared.has(r.name) ? tx("No site data") : kindsText(r, tx)}</span>
              </span>
              {cleared.has(r.name) ? (
                <span className={styles.siteCleared}>{tx("Cleared")}</span>
              ) : (
                <Button size="small" onClick={() => void clear(r.name)}>
                  {tx("Clear")}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <AllowedSites />
      <div className={styles.siteNotes}>
        <p className={styles.siteNote}>
          {tx("Claude uses the same profile, so it's signed in when you are, and only in this project.")}
        </p>
        <p className={styles.siteNote}>{tx("Kept when the IDE restarts.")}</p>
      </div>
      <Button
        size="small"
        className={styles.siteClearAll}
        onClick={() =>
          void clearAllSiteData().then((done) => {
            if (done) {
              setCleared(new Set());
              setRevision((n) => n + 1);
            }
          })
        }
      >
        {tx("Clear all site data for this project…")}
      </Button>
    </div>
  );
}

export function SiteDataDialog() {
  const tx = useTx();
  const open = useSiteDataDialog((s) => s.open);
  const project = useProject((s) => s.project?.displayName ?? s.project?.name ?? "");
  if (!open) return null;
  return (
    <Dialog
      open
      title={project ? tx`Site Data · ${project}` : tx("Site Data")}
      onClose={() => useSiteDataDialog.setState({ open: false })}
      width={520}
      buttons={[{ label: tx("Close"), role: "cancel" }]}
    >
      <SiteDataBody />
    </Dialog>
  );
}
