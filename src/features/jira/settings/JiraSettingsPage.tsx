/**
 * Settings › Version Control › Jira: the Jira Server / Data Center site the project's tickets are
 * read from (by default `[jira] base_url` of `.openidea/workflow.toml`) and the personal access
 * token for it, kept in the OS credential store. A token already kept in a keychain item (such as
 * `openidea-jira-pat`) can be imported once; afterwards only the IDE's copy is read.
 */
import { useEffect, useId, useState } from "react";
import type { JiraAuthStatus } from "@/bindings";
import { call, commands } from "@/platform/ipc";
import { tx } from "@/platform/i18n";
import { Button, Input, Spinner, T } from "@/ui";
import { forgetAccountTicketSite } from "@/workbench/contributions";
import styles from "./Settings.module.css";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

function sourceText(status: JiraAuthStatus): string | null {
  switch (status.baseUrlSource) {
    case "workflow":
      return tx("From .openidea/workflow.toml.");
    case "saved":
      return tx("The site a token is saved for.");
    default:
      return null;
  }
}

export function JiraSettingsPage() {
  /** What the user typed; until then the site the IDE found. */
  const [typed, setTyped] = useState<string | null>(null);
  const [status, setStatus] = useState<JiraAuthStatus | null>(null);
  const [pat, setPat] = useState("");
  const [busy, setBusy] = useState<"save" | "import" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const heading = useId();
  const urlId = useId();
  const patId = useId();

  const site = (typed ?? status?.baseUrl ?? "").trim();

  const refresh = async (baseUrl: string | null) => {
    try {
      setStatus(await call(commands.jiraAuthStatus(baseUrl)));
    } catch (e) {
      setError(message(e));
    }
  };

  useEffect(() => {
    let live = true;
    call(commands.jiraAuthStatus(null))
      .then((s) => live && setStatus(s))
      .catch((e: unknown) => live && setError(message(e)));
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (typed === null) return;
    const timer = setTimeout(() => void refresh(typed.trim() || null), 300);
    return () => clearTimeout(timer);
  }, [typed]);

  const run = async (kind: "save" | "import") => {
    setBusy(kind);
    setError(null);
    setSaved(null);
    try {
      const me =
        kind === "save"
          ? await call(commands.jiraSetPat(site, pat))
          : await call(commands.jiraImportKeychainPat(site, status?.keychainItem ?? null));
      forgetAccountTicketSite();
      setPat("");
      setSaved(me.displayName);
      await refresh(site);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(null);
    }
  };

  const clear = async () => {
    setError(null);
    setSaved(null);
    try {
      await call(commands.jiraClearPat(site));
      forgetAccountTicketSite();
      await refresh(site);
    } catch (e) {
      setError(message(e));
    }
  };

  const keychainItem = status?.keychainItem ?? "openidea-jira-pat";

  return (
    <div className={styles.page}>
      <section className={styles.section} aria-labelledby={heading}>
        <h2 id={heading} className={styles.heading}>
          <T>Sign-in</T>
        </h2>
        <p className={styles.hint}>
          <T>
            Tickets are read from Jira Server or Data Center with a personal access token, saved in the system
            credential store.
          </T>
        </p>
        <div className={styles.row}>
          <label htmlFor={urlId} className={styles.label}>
            <T>Jira address</T>:
          </label>
          <Input
            id={urlId}
            className={styles.field}
            value={typed ?? status?.baseUrl ?? ""}
            placeholder="https://jira.example.org"
            spellCheck={false}
            onChange={(e) => setTyped(e.target.value)}
          />
        </div>
        <div className={styles.status} role="status">
          {!status ? (
            <>
              <Spinner size={12} /> <T>Checking…</T>
            </>
          ) : (
            <ul className={styles.facts}>
              {typed === null && sourceText(status) && <li>{sourceText(status)}</li>}
              <li>
                <T>{status.patSaved ? "A personal access token is saved." : "No personal access token is saved."}</T>
              </li>
              {status.envPat && (
                <li>
                  <T>JIRA_PAT is set.</T>
                </li>
              )}
            </ul>
          )}
        </div>
        <div className={styles.row}>
          <label htmlFor={patId} className={styles.label}>
            <T>Personal access token</T>:
          </label>
          <Input
            id={patId}
            className={styles.field}
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={pat}
            onChange={(e) => setPat(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && site && pat.trim() && !busy) void run("save");
            }}
          />
          <Button
            size="small"
            variant="primary"
            disabled={!site || !pat.trim() || !!busy}
            onClick={() => void run("save")}
          >
            <T>{busy === "save" ? "Checking…" : "Save"}</T>
          </Button>
          {status?.patSaved && (
            <Button size="small" disabled={!!busy} onClick={() => void clear()}>
              <T>Remove</T>
            </Button>
          )}
        </div>
        <div className={styles.row}>
          <span className={styles.label} />
          <Button size="small" disabled={!site || !!busy} onClick={() => void run("import")}>
            {busy === "import" ? tx("Checking…") : tx`Import from Keychain item ${keychainItem}`}
          </Button>
        </div>
        <p className={styles.hint}>
          {tx`Copies the token kept in the keychain item ${keychainItem} once; afterwards only the IDE's copy is read.`}
        </p>
        {saved && <p className={styles.hint}>{tx`Saved. Signs in as ${saved}.`}</p>}
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
      </section>
    </div>
  );
}
