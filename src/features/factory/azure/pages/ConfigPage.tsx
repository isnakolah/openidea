/**
 * Config and secrets of an environment: the App Configuration keys side by side across the
 * environments (what differs, what is missing), the chosen key's history in this environment with
 * Restore and Set (both ask first), and the Key Vault secrets as properties only. A secret-looking
 * value is masked and a Key Vault reference shows its secret's name: no secret value is ever read.
 */
import clsx from "clsx";
import { useMemo, useState, type CSSProperties } from "react";
import { tx, useTx } from "@/platform/i18n";
import type { AzConfigCell, AzConfigKeyRow, AzConfigRevision, AzSecretMeta } from "@/platform/ipc";
import { Button, Dialog, IconButton, Input, tooltipAttrs } from "@/ui";
import { askLeadAbout } from "../../board/leadAsk";
import { clockOrDay, day, useNow, when } from "../../shared/format";
import { azure } from "../api";
import { askFirst } from "../parts/Confirm";
import { Mark, azStateWord } from "../parts/Mark";
import { configRestore, configSet, type ConfigTarget } from "../plans";
import { envLabel as labelOf, envOverview, go, useAzure, type ResourceRoute } from "../store";
import { count, timeOf } from "./numbers";
import {
  Card,
  Nothing,
  PageHead,
  Pill,
  ReadState,
  TopRow,
  useEnvLabel,
  useIsProd,
  useRead,
  type Read,
} from "./ResourceFrame";
import {
  armParts,
  daysLeft,
  emptyColumns,
  flagName,
  keyDiff,
  looksSecret,
  resourcesOf,
  secretState,
  shownValue,
  type KeyDiff,
  type ShownValue,
} from "./resourceModel";
import styles from "./ConfigPage.module.css";

type Filter = "all" | "differs" | "missing";

const FILTERS: readonly { value: Filter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "differs", label: "Differs" },
  { value: "missing", label: "Missing" },
];

interface Picked {
  key: string;
  label: string | null;
}

const rowId = (row: Pick<AzConfigKeyRow, "key" | "label">) => `${row.key}\u0000${row.label ?? ""}`;

export function ConfigPage({ route }: { route: ResourceRoute }) {
  const tx = useTx();
  const { env } = route;
  const label = useEnvLabel(env);
  const config = useAzure((s) => s.config);
  const names = useMemo(() => config?.environments.map((e) => e.name) ?? [], [config]);
  const keys = useRead(names.length ? () => azure.configKeys(names) : null, `config:${names.join(",")}`);
  const secrets = useRead(() => azure.secrets(env), `secrets:${env}`);
  const [picked, setPicked] = useState<Picked | null>(route.name ? { key: route.name, label: null } : null);
  const rows = keys.value?.keys ?? null;
  const selected = picked
    ? (rows?.find((r) => r.key === picked.key && (picked.label === null || r.label === picked.label)) ?? null)
    : null;
  const store = useAzure((s) => resourcesOf(envOverview(s, env), "appConfiguration")[0]);
  const vaults = useMemo(() => [...new Set((secrets.value ?? []).map((s) => s.vault))], [secrets.value]);
  const now = useNow(60_000);

  const empty = rows ? emptyColumns(rows) : new Set<string>();
  const diffs = rows ? rows.map((r) => keyDiff(r.cells, empty)) : [];
  const differ = diffs.filter((d) => d === "differs").length;
  const missing = diffs.filter((d) => d === "missing").length;
  const watching = (secrets.value ?? []).filter((s) => secretState(s, now) !== "healthy").length;
  const line = [
    rows && (rows.length === 1 ? tx("One key") : tx`${count(rows.length)} keys`),
    rows && differ > 0 && tx`${differ} differ`,
    rows && missing > 0 && tx`${missing} missing somewhere`,
    secrets.value && (secrets.value.length === 1 ? tx("One secret") : tx`${count(secrets.value.length)} secrets`),
    watching > 0 && tx`${watching} to watch`,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <section className={styles.page} aria-label={tx`Config and secrets in ${label}`}>
      <TopRow
        env={env}
        here={tx("Config and secrets")}
        onEnv={(next) => go({ page: "config", env: next, name: picked?.key })}
      />
      <PageHead
        title={tx("Config and secrets")}
        name={[store?.name, ...vaults].filter(Boolean).join(" · ") || null}
        line={line}
      />
      <div className={styles.columns}>
        <AppConfiguration
          read={keys}
          env={env}
          envNames={names}
          selected={selected}
          onPick={(row) => setPicked({ key: row.key, label: row.label })}
        />
        <aside className={styles.aside} aria-label={selected ? tx`${selected.key} in ${label}` : tx("The chosen key")}>
          {selected ? (
            <KeyDetail
              key={rowId(selected)}
              env={env}
              row={selected}
              storeId={store?.id ?? null}
              storeName={store?.name ?? null}
            />
          ) : (
            <Card title={tx("Key")}>
              <Nothing>
                {rows && picked
                  ? tx`${picked.key} is not in App Configuration.`
                  : tx("Choose a key to see its value here and its history.")}
              </Nothing>
            </Card>
          )}
        </aside>
      </div>
      <KeyVault read={secrets} now={now} />
    </section>
  );
}

/** A filter box shows above this many keys. */
const KEY_FILTER_FROM = 15;

function AppConfiguration({
  read,
  env,
  envNames,
  selected,
  onPick,
}: {
  read: Read<{ envs: string[]; keys: AzConfigKeyRow[] }>;
  env: string;
  envNames: readonly string[];
  selected: AzConfigKeyRow | null;
  onPick: (row: AzConfigKeyRow) => void;
}) {
  const tx = useTx();
  const config = useAzure((s) => s.config);
  const [filter, setFilter] = useState<Filter>("all");
  const [text, setText] = useState("");
  const rows = read.value?.keys ?? [];
  const envs = read.value?.envs ?? envNames;
  const counted: Record<Filter, number> = { all: rows.length, differs: 0, missing: 0 };
  const diffOf = new Map<AzConfigKeyRow, KeyDiff>();
  const empty = emptyColumns(rows);
  for (const row of rows) {
    const diff = keyDiff(row.cells, empty);
    diffOf.set(row, diff);
    if (diff !== "same") counted[diff]++;
  }
  const typed = text.trim();
  const needle = typed.toLowerCase();
  const shown = rows.filter(
    (r) =>
      (filter === "all" || diffOf.get(r) === filter) &&
      (!needle || r.key.toLowerCase().includes(needle) || (r.label ?? "").toLowerCase().includes(needle)),
  );
  const at = envs.indexOf(env);
  const headOf = (name: string) => {
    const found = config?.environments.find((e) => e.name === name);
    return found ? labelOf(found) : name;
  };
  return (
    <Card
      title={tx("App Configuration")}
      sub={tx("the same keys, side by side")}
      className={styles.keysCard}
      actions={
        <>
          {rows.length > KEY_FILTER_FROM && (
            <Input
              value={text}
              placeholder={tx("Filter keys")}
              aria-label={tx("Filter keys")}
              onChange={(e) => setText(e.target.value)}
            />
          )}
          <div role="group" aria-label={tx("Show keys")} className={styles.chips}>
            {FILTERS.map((f) => (
              <button
                key={f.value}
                type="button"
                className={styles.chip}
                aria-pressed={filter === f.value}
                onClick={() => setFilter(f.value)}
              >
                {tx(f.label)} <b>{counted[f.value]}</b>
              </button>
            ))}
          </div>
          <IconButton icon="refresh" size="small" title="Refresh" disabled={read.busy} onClick={read.reload} />
        </>
      }
    >
      <ReadState read={read} reading={tx("Reading App Configuration…")}>
        {() =>
          rows.length === 0 ? (
            <Nothing>{tx("App Configuration has no keys in these environments.")}</Nothing>
          ) : shown.length === 0 ? (
            <Nothing>
              {needle
                ? tx`No key matches ${typed}.`
                : filter === "differs"
                  ? tx("No key differs.")
                  : tx("No key is missing anywhere.")}
            </Nothing>
          ) : (
            <div className={styles.scroll}>
              <div
                role="table"
                aria-label={tx("App Configuration keys")}
                className={styles.table}
                style={
                  {
                    "--columns": `minmax(0, 1.4fr) minmax(0, 0.5fr) repeat(${envs.length}, minmax(0, 1fr)) 72px`,
                  } as CSSProperties
                }
              >
                <div role="row" className={clsx(styles.row, styles.headRow)}>
                  <span role="columnheader">{tx("Key")}</span>
                  <span role="columnheader">{tx("Label")}</span>
                  {envs.map((name) => {
                    const none = empty.has(name);
                    return (
                      <span
                        role="columnheader"
                        key={name}
                        className={clsx(name === env && styles.here)}
                        {...(none ? tooltipAttrs(tx`${headOf(name)} has no keys in App Configuration.`) : {})}
                      >
                        {headOf(name)}
                        {none && <span className={styles.headNote}> · {tx("no keys")}</span>}
                      </span>
                    );
                  })}
                  <span role="columnheader">{tx("Changed")}</span>
                </div>
                {shown.map((row) => {
                  const diff = diffOf.get(row)!;
                  const mine = at >= 0 ? row.cells[at] : undefined;
                  const changed = timeOf(mine?.lastModified);
                  const on = selected === row;
                  const flag = flagName(row.key);
                  return (
                    <div role="row" key={rowId(row)} className={styles.row} data-selected={on || undefined}>
                      <span role="cell" className={styles.keyCell}>
                        {diff === "missing" ? (
                          <Mark state="watch" iconOnly tip={tx("Missing in some environments")} />
                        ) : (
                          <span className={styles.markSpace} aria-hidden="true" />
                        )}
                        <button
                          type="button"
                          className={styles.keyButton}
                          aria-pressed={on}
                          onClick={() => onPick(row)}
                          {...tooltipAttrs(row.key, undefined, true)}
                        >
                          {flag ?? row.key}
                        </button>
                        {flag && <Pill tone="quiet">{tx("flag")}</Pill>}
                      </span>
                      <span role="cell" className={styles.muted}>
                        {row.label ?? ""}
                      </span>
                      {row.cells.map((c) => (
                        <span
                          role="cell"
                          key={c.env}
                          className={clsx(styles.cell, diff === "differs" && styles.differs)}
                        >
                          {empty.has(c.env) ? <span className={styles.none}>–</span> : <Value cell={c} />}
                        </span>
                      ))}
                      <span role="cell" className={styles.muted}>
                        {changed !== null ? clockOrDay(changed) : ""}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )
        }
      </ReadState>
    </Card>
  );
}

/** One value as the page may show it. */
function Value({ cell }: { cell: AzConfigCell | AzConfigRevision }) {
  const tx = useTx();
  const shown: ShownValue = shownValue(cell);
  const locked = "locked" in cell && cell.locked;
  return (
    <span className={styles.value}>
      <ValueText shown={shown} />
      {locked && <Pill tone="quiet">{tx("locked")}</Pill>}
    </span>
  );
}

function ValueText({ shown }: { shown: ShownValue }) {
  const tx = useTx();
  switch (shown.kind) {
    case "missing":
      return <span className={styles.missing}>{tx("missing")}</span>;
    case "masked":
      return (
        <span
          className={styles.masked}
          {...tooltipAttrs(tx("Masked: the key looks secret, so its value is not shown"))}
        >
          ••••••
        </span>
      );
    case "vault":
      return (
        <span className={styles.vault} {...tooltipAttrs(shown.uri, undefined, true)}>
          {tx`Key Vault · ${shown.secret}`}
        </span>
      );
    case "flag":
      return (
        <span className={shown.on ? styles.flagOn : styles.flagOff} {...tooltipAttrs(shown.text, undefined, true)}>
          {shown.on ? tx("On") : tx("Off")}
        </span>
      );
    case "value":
      return shown.text === "" ? (
        <span className={styles.missing}>{tx("empty")}</span>
      ) : (
        <span className={styles.text} {...tooltipAttrs(shown.text, undefined, true)}>
          {shown.text}
        </span>
      );
  }
}

function KeyDetail({
  env,
  row,
  storeId,
  storeName,
}: {
  env: string;
  row: AzConfigKeyRow;
  storeId: string | null;
  storeName: string | null;
}) {
  const tx = useTx();
  const label = useEnvLabel(env);
  const prod = useIsProd(env);
  const envs = useAzure((s) => s.config?.environments ?? null);
  const cell = row.cells.find((c) => c.env === env);
  const history = useRead(() => azure.configHistory(env, row.key, row.label), `history:${env}:${rowId(row)}`);
  const [setting, setSetting] = useState(false);
  const target: ConfigTarget | null = storeName
    ? {
        store: storeName,
        key: row.key,
        label: row.label,
        subscription: storeId ? armParts(storeId).subscription : null,
      }
    : null;
  const locked = !!cell?.locked;
  const changed = timeOf(cell?.lastModified);
  const why = !target
    ? tx`${label} has no App Configuration store.`
    : locked
      ? tx("The key is locked. Unlock it first.")
      : undefined;
  const askLead = () => {
    const lines = row.cells.map((c) => {
      const found = envs?.find((e) => e.name === c.env);
      const name = found ? labelOf(found) : c.env;
      const shown = shownValue(c);
      const flag = shown.kind === "flag" && (shown.on ? tx("on") : tx("off"));
      const said =
        shown.kind === "missing"
          ? tx("missing")
          : shown.kind === "masked"
            ? tx("masked, its value is not read")
            : shown.kind === "vault"
              ? tx`a Key Vault reference to ${shown.uri}`
              : shown.kind === "flag"
                ? tx`feature flag ${flag}: ${shown.text}`
                : JSON.stringify(shown.text);
      return `${name}: ${said}`;
    });
    askLeadAbout({
      label: tx`${row.key} in ${label}`,
      text: [
        row.label ? tx`App Configuration key ${row.key}, label ${row.label}.` : tx`App Configuration key ${row.key}.`,
        ...lines,
      ].join("\n"),
    });
  };
  return (
    <Card
      title={tx("Key")}
      sub={<span className={styles.mono}>{row.label ? `${row.key} · ${row.label}` : row.key}</span>}
    >
      <div className={styles.detail}>
        <div className={styles.now}>
          <span className={styles.nowLabel}>{tx`In ${label}`}</span>
          {cell ? <Value cell={cell} /> : <span className={styles.missing}>{tx("missing")}</span>}
          <span className={styles.muted}>
            {[cell?.contentType, changed !== null ? tx`changed ${when(changed)}` : null].filter(Boolean).join(" · ")}
          </span>
        </div>
        <div className={styles.buttons}>
          <Button
            size="small"
            disabled={!!why || !!cell?.keyVaultRef}
            title={
              why ?? (cell?.keyVaultRef ? tx("A Key Vault reference: change the secret in Key Vault.") : undefined)
            }
            onClick={() => setSetting(true)}
          >
            Set…
          </Button>
          <Button size="small" variant="ghost" onClick={askLead}>
            Ask the Lead about this key
          </Button>
        </div>
        <span className={styles.histHead}>{tx`History in ${label}`}</span>
        <ReadState read={history} reading={tx("Reading the history…")}>
          {(revisions) =>
            revisions.length === 0 ? (
              <Nothing>{tx("App Configuration kept no history of this key.")}</Nothing>
            ) : (
              <ol className={styles.history}>
                {revisions.map((rev, i) => {
                  const at = timeOf(rev.at);
                  const atText = at !== null ? when(at) : rev.at;
                  return (
                    <li key={rev.at} className={styles.histRow}>
                      <span className={styles.histWhen}>{atText}</span>
                      <Value cell={rev} />
                      {i === 0 ? (
                        <span className={styles.muted}>{tx("now")}</span>
                      ) : (
                        <Button
                          size="small"
                          variant="ghost"
                          disabled={!!why}
                          title={why}
                          onClick={() =>
                            target && void askFirst(configRestore({ ...target, at: rev.at, atText }), { prod })
                          }
                        >
                          Restore…
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ol>
            )
          }
        </ReadState>
      </div>
      {setting && target && (
        <SetDialog target={target} cell={cell ?? null} prod={prod} envLabel={label} onClose={() => setSetting(false)} />
      )}
    </Card>
  );
}

/** The new value of a key; a secret-looking one is typed unseen and shown as dots in the command. */
function SetDialog({
  target,
  cell,
  prod,
  envLabel,
  onClose,
}: {
  target: ConfigTarget;
  cell: AzConfigCell | null;
  prod: boolean;
  envLabel: string;
  onClose: () => void;
}) {
  const tx = useTx();
  const secret = !!cell?.masked || looksSecret(target.key, cell?.contentType);
  const [value, setValue] = useState(cell && !secret && cell.present ? (cell.value ?? "") : "");
  const previous =
    !cell || !cell.present ? { value: null } : secret ? { value: "", secret: true } : { value: cell.value ?? "" };
  const go = () => {
    onClose();
    void askFirst(configSet({ ...target, value, secret, previous }), { prod });
  };
  return (
    <Dialog
      open
      title={tx`Set ${target.key} in ${envLabel}`}
      width={480}
      onClose={onClose}
      primaryEnter
      buttons={[
        { label: "Cancel", role: "cancel" },
        { label: "Continue…", role: "default", onClick: go },
      ]}
    >
      <div className={styles.dialog}>
        <label className={styles.field}>
          <span>{tx("New value")}</span>
          <Input
            mono
            autoFocus
            type={secret ? "password" : "text"}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        </label>
        <p className={styles.dialogText}>
          {secret
            ? tx("The key looks secret: the value is not shown, and the command shows dots in its place.")
            : tx("The next step shows the az command, and how to take it back.")}
        </p>
      </div>
    </Dialog>
  );
}

function expiryText(secret: AzSecretMeta, now: number): string {
  const left = daysLeft(secret.expires, now);
  const at = timeOf(secret.expires);
  if (left === null || at === null) return tx("never");
  if (left < 0) return tx`${day(at)}, expired`;
  if (left === 0) return tx`${day(at)}, today`;
  return left === 1 ? tx`${day(at)}, in one day` : tx`${day(at)}, in ${left} days`;
}

function KeyVault({ read, now }: { read: Read<AzSecretMeta[]>; now: number }) {
  const tx = useTx();
  return (
    <Card
      title={tx("Key Vault")}
      sub={tx("secrets and certificates, their properties only")}
      foot={tx("Values are never shown, copied or sent to an agent · read only here")}
    >
      <ReadState read={read} reading={tx("Reading Key Vault…")}>
        {(secrets) =>
          secrets.length === 0 ? (
            <Nothing>{tx("No secrets, or no Key Vault in this environment.")}</Nothing>
          ) : (
            <div className={styles.scroll}>
              <div role="table" aria-label={tx("Key Vault secrets")} className={styles.vaultTable}>
                <div role="row" className={clsx(styles.vaultRow, styles.headRow)}>
                  <span role="columnheader">{tx("State")}</span>
                  <span role="columnheader">{tx("Name")}</span>
                  <span role="columnheader">{tx("Vault")}</span>
                  <span role="columnheader">{tx("Kind")}</span>
                  <span role="columnheader">{tx("Expires")}</span>
                  <span role="columnheader">{tx("Changed")}</span>
                </div>
                {secrets.map((s) => {
                  const state = secretState(s, now);
                  const updated = timeOf(s.updated);
                  return (
                    <div role="row" key={`${s.vault}/${s.name}`} className={styles.vaultRow}>
                      <span role="cell">
                        <Mark state={state} iconOnly tip={s.enabled ? azStateWord(state) : tx("Disabled")} />
                      </span>
                      <span role="cell" className={styles.mono}>
                        {s.name}
                      </span>
                      <span role="cell" className={styles.muted}>
                        {s.vault}
                      </span>
                      <span role="cell" className={styles.muted}>
                        {s.managed ? tx("Certificate") : (s.contentType ?? tx("Secret"))}
                      </span>
                      <span role="cell" className={clsx(state !== "healthy" && state !== "notYet" && styles.soon)}>
                        {expiryText(s, now)}
                      </span>
                      <span role="cell" className={styles.muted}>
                        {updated !== null ? clockOrDay(updated) : ""}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )
        }
      </ReadState>
    </Card>
  );
}
