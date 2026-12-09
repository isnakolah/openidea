/**
 * Settings › Version Control › Azure DevOps: how the IDE signs in to the organization of
 * the project's remote: `AZURE_DEVOPS_EXT_PAT`, the PAT `az devops login` stored, a personal
 * access token saved here (in the OS credential store), then the `az login` token.
 */
import { useEffect, useId, useState } from "react";
import type { AdoAuthSource, AdoAuthStatus } from "@/platform/ipc";
import { call, commands } from "@/platform/ipc";
import { tx } from "@/platform/i18n";
import { Button, Input, Spinner, T } from "@/ui";
import { connect, currentOrg, detect, useAdoConnection } from "../data/connection";
import styles from "./Settings.module.css";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

function azText(status: AdoAuthStatus): string {
  switch (status.az.kind) {
    case "signedIn":
      return tx("Signed in with the Azure CLI (az).");
    case "missing":
      return tx("The Azure CLI (az) is not installed.");
    case "notSignedIn":
      return tx`The Azure CLI (az) can't sign in: ${status.az.message}`;
  }
}

/** Which credential the connection uses, as the settings page says it. */
export function authSourceText(source: AdoAuthSource): string {
  switch (source) {
    case "envPat":
      return tx("Signed in with AZURE_DEVOPS_EXT_PAT.");
    case "cliPat":
      return tx("Signed in with the az devops PAT.");
    case "keychainPat":
      return tx("Signed in with the personal access token saved here.");
    case "azCli":
      return tx("Signed in with the Azure CLI (az).");
  }
}

export function AzureDevOpsSettingsPage() {
  const remoteOrg = useAdoConnection((s) => s.remotes[0]?.repo.org ?? null);
  const connection = useAdoConnection((s) => (s.availability?.kind === "ready" ? s.availability.connection : null));
  /** What the user typed; until then the organization of the project's remote. */
  const [typedOrg, setTypedOrg] = useState<string | null>(null);
  const [pat, setPat] = useState("");
  /** The status and the organization it is for. */
  const [checked, setChecked] = useState<{ org: string; status: AdoAuthStatus } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const heading = useId();
  const orgId = useId();
  const patId = useId();

  const org = typedOrg ?? remoteOrg ?? "";
  const target = org.trim();
  const status = checked?.org === target ? checked.status : null;
  const checking = !!target && !status;

  useEffect(() => {
    if (!currentOrg()) void detect();
  }, []);

  useEffect(() => {
    if (!target) return;
    let live = true;
    call(commands.adoAuthStatus(target))
      .then((s) => live && setChecked({ org: target, status: s }))
      .catch((e: unknown) => live && setError(message(e)));
    return () => {
      live = false;
    };
  }, [target]);

  const refresh = async () => {
    setChecked({ org: target, status: await call(commands.adoAuthStatus(target)) });
    if (useAdoConnection.getState().remotes.length) void connect();
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    setSaved(null);
    try {
      const me = await call(commands.adoSetPat(target, pat));
      setPat("");
      setSaved(me.displayName);
      await refresh();
    } catch (e) {
      setError(message(e));
    } finally {
      setSaving(false);
    }
  };

  const clear = async () => {
    setError(null);
    setSaved(null);
    try {
      await call(commands.adoClearPat(target));
      await refresh();
    } catch (e) {
      setError(message(e));
    }
  };

  return (
    <div className={styles.page}>
      <section className={styles.section} aria-labelledby={heading}>
        <h2 id={heading} className={styles.heading}>
          <T>Sign-in</T>
        </h2>
        <p className={styles.hint}>
          <T>
            Azure DevOps is read with AZURE_DEVOPS_EXT_PAT first, then with the PAT that `az devops login` stored, then
            with the personal access token saved here, then with the Azure CLI's sign-in (`az login`).
          </T>
        </p>
        <div className={styles.row}>
          <label htmlFor={orgId} className={styles.label}>
            <T>Organization</T>:
          </label>
          <Input
            id={orgId}
            className={styles.field}
            value={org}
            placeholder="Organization name"
            onChange={(e) => setTypedOrg(e.target.value)}
          />
        </div>
        {target && (
          <div className={styles.status} role="status">
            {checking ? (
              <>
                <Spinner size={12} /> <T>Checking…</T>
              </>
            ) : status ? (
              <ul className={styles.facts}>
                {connection && connection.org.toLowerCase() === target.toLowerCase() && (
                  <li>{authSourceText(connection.auth)}</li>
                )}
                {status.cliPat && (
                  <li>
                    <T>`az devops login` stored a personal access token.</T>
                  </li>
                )}
                <li>{azText(status)}</li>
                <li>
                  <T>{status.patSaved ? "A personal access token is saved." : "No personal access token is saved."}</T>
                </li>
                {status.envPat && (
                  <li>
                    <T>AZURE_DEVOPS_EXT_PAT is set.</T>
                  </li>
                )}
              </ul>
            ) : null}
          </div>
        )}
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
            placeholder="Code (Read & Write) scope"
            onChange={(e) => setPat(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && target && pat.trim() && !saving) void save();
            }}
          />
          <Button
            size="small"
            variant="primary"
            disabled={!target || !pat.trim() || saving}
            onClick={() => void save()}
          >
            <T>{saving ? "Checking…" : "Save"}</T>
          </Button>
          {status?.patSaved && (
            <Button size="small" disabled={saving} onClick={() => void clear()}>
              <T>Remove</T>
            </Button>
          )}
        </div>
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
