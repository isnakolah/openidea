/**
 * Azure › Settings: `.openidea/azure.toml` as a form. On the first run it walks through signing in
 * with `az`, picking the subscription, giving the resource groups to environments in promotion
 * order (as their names suggest, prod marked), and the rest; then it shows the file it will write
 * and saves it. Once there is a file, the same form shows it filled in, with a way to open it.
 */
import clsx from "clsx";
import { useMemo, useState } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { AzResourceGroup, AzStatus, AzureConfig } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { Button, Checkbox, IconButton, Input, SegmentedControl, Select, type SelectOption } from "@/ui";
import { maybeEditorService } from "@/workbench/contributions";
import { azure, readError } from "../api";
import { Mark } from "../parts/Mark";
import { go, refreshStatus, saveAzureConfig, tabTitle, useAzure } from "../store";
import { Card, Nothing, ReadState, useRead, type Read } from "./ResourceFrame";
import {
  configOf,
  configProblems,
  discoveredDraft,
  draftOf,
  emptyDraft,
  moveEnv,
  newEnvId,
  removeEnv,
  sameConfig,
  suggestEnvs,
  tomlPreview,
  type EnvDraft,
  type SettingsDraft,
} from "./settingsModel";
import styles from "./SettingsPage.module.css";

const FILE = ".openidea/azure.toml";
const HOURS = [1, 2, 4, 8];
/** Samples in empty fields; names, not words. */
const ENV_EXAMPLE = "dev";
const REGISTRY_EXAMPLE = "acrshared";
const REFRESH = [15, 30, 60, 120];
/** A filter box shows above this many resource groups. */
const FILTER_FROM = 12;

/** Runs `az login` in a terminal tab that stays open, in the tenant of the config when it has one. */
function signIn(tenant: string | null) {
  void executeAction("terminal.runCommand", {
    program: "az",
    args: tenant ? ["login", "--tenant", tenant] : ["login"],
    name: "az login",
    cwd: useProject.getState().project?.root,
    keepOpen: true,
  });
}

export function SettingsPage() {
  const tx = useTx();
  const status = useAzure((s) => s.status);
  const config = useAzure((s) => s.config ?? null);
  const subscriptions = status?.kind === "signedIn" ? status.subscriptions : null;
  const fallback = subscriptions?.find((s) => s.isDefault) ?? subscriptions?.[0];
  const [chosen, setChosen] = useState<string | null>(null);
  const subscription = chosen ?? config?.subscription ?? fallback?.id ?? "";
  const groups = useRead(subscription ? () => azure.resourceGroups(subscription) : null, `groups:${subscription}`);

  // What the form starts from: the file, or what the groups' names suggest.
  const base = useMemo(() => {
    if (config && (chosen === null || chosen === config.subscription)) return draftOf(config);
    const tenant = subscriptions?.find((s) => s.id === subscription)?.tenantId ?? config?.tenant ?? null;
    const start = emptyDraft(subscription, tenant);
    const kept = config
      ? {
          ...start,
          registries: config.registries.join(", "),
          hours: config.pim.defaultHours,
          reason: config.pim.reason,
          refreshSeconds: config.refreshSeconds,
        }
      : start;
    return groups.value ? suggestEnvs(kept, groups.value) : kept;
  }, [config, chosen, subscription, groups.value, subscriptions]);
  const [edited, setEdited] = useState<SettingsDraft | null>(null);
  const draft = edited ?? base;
  const change = (next: (d: SettingsDraft) => SettingsDraft) => setEdited(next(draft));

  const order = useMemo(() => groups.value?.map((g) => g.name) ?? [], [groups.value]);
  const made = useMemo(() => configOf(draft, order), [draft, order]);
  const problems = configProblems(made);
  const unchanged = sameConfig(config, made);

  const pickSubscription = (id: string) => {
    setChosen(id);
    setEdited(null);
  };

  // Find Environments: every subscription named like the project, with its groups given out.
  const [found, setFound] = useState<{ busy: boolean; note: string | null }>({ busy: false, note: null });
  const find = async () => {
    setFound({ busy: true, note: null });
    try {
      const d = await azure.discover();
      if (!d.config) {
        setFound({ busy: false, note: tx("No subscription you can read is named like this project.") });
        return;
      }
      setChosen(d.config.subscription);
      setEdited(discoveredDraft(draft, d.config));
      const names = d.subscriptions.map((s) => s.name).join(", ");
      setFound({ busy: false, note: tx`${d.config.environments.length} environments found in ${names}.` });
    } catch (e) {
      setFound({ busy: false, note: readError(e) });
    }
  };
  const subscriptionName = (id: string | null) =>
    (id && subscriptions?.find((s) => s.id.toLowerCase() === id.toLowerCase())?.name) || id || "";

  return (
    <section className={styles.page} aria-label={tabTitle("settings")}>
      <header className={styles.head}>
        <h1 className={styles.title}>{config ? tabTitle("settings") : tx("Set up Azure for this project")}</h1>
        <p className={styles.lead}>
          {config
            ? tx(
                "These settings are .openidea/azure.toml of this project. Save writes the file; it can be edited by hand too.",
              )
            : tx("Nothing is written until you save. The settings are kept in .openidea/azure.toml, in the project.")}
        </p>
      </header>
      <div className={styles.columns}>
        <div className={styles.column}>
          <Connection status={status} tenant={config?.tenant ?? null} first={!config} />
          <Subscription
            first={!config}
            value={subscription}
            subscriptions={subscriptions ?? []}
            onChange={pickSubscription}
          />
          <Environments
            first={!config}
            draft={draft}
            groups={groups}
            onChange={change}
            finding={found}
            onFind={() => void find()}
            subscriptionName={subscriptionName}
          />
        </div>
        <div className={styles.column}>
          <Rest draft={draft} onChange={change} />
          <Save
            config={config}
            made={made}
            problems={problems}
            unchanged={unchanged}
            onSaved={() => {
              setEdited(null);
              setChosen(null);
            }}
          />
        </div>
      </div>
    </section>
  );
}

/** Beside a card's title on the first run: where it is in setting up. */
const stepOf = (tx: ReturnType<typeof useTx>, n: number, first: boolean) => (first ? tx`Step ${n} of 4` : undefined);

function Connection({
  status,
  tenant,
  first,
}: {
  status: AzStatus | undefined;
  tenant: string | null;
  first: boolean;
}) {
  const tx = useTx();
  const title = tx("Sign in with the Azure CLI");
  return (
    <Card title={title} sub={stepOf(tx, 1, first)}>
      <div className={styles.fields}>
        {status?.kind === "signedIn" ? (
          <div className={styles.field}>
            <span className={styles.fieldLabel}>{tx("Signed in")}</span>
            <div className={styles.fieldControl}>
              <span className={styles.signedIn}>
                <Mark state="healthy" iconOnly />
                <span className={styles.mono}>{status.account.user}</span>
                <span className={styles.muted}>{tx`tenant ${status.account.tenantId}`}</span>
              </span>
              <span className={styles.help}>
                {tx("OpenIDEA asks the Azure CLI for tokens and never stores them. They renew by themselves.")}
              </span>
              <div className={styles.buttons}>
                <Button size="small" icon="terminal" onClick={() => signIn(tenant)}>
                  Sign In Again
                </Button>
                <Button size="small" variant="ghost" onClick={() => void refreshStatus()}>
                  Check Again
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <div className={styles.field}>
            <span className={styles.fieldLabel}>{tx("Not signed in")}</span>
            <div className={styles.fieldControl}>
              {status?.kind === "notSignedIn" && status.message && (
                <span className={styles.help}>{status.message}</span>
              )}
              {status?.kind === "missing" && (
                <span className={styles.help}>{tx("The Azure CLI is not installed")}</span>
              )}
              <div className={styles.buttons}>
                <Button size="small" variant="primary" icon="terminal" onClick={() => signIn(tenant)}>
                  Run az login in the Terminal
                </Button>
                <Button size="small" variant="ghost" onClick={() => void refreshStatus()}>
                  Check Again
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}

function Subscription({
  first,
  value,
  subscriptions,
  onChange,
}: {
  first: boolean;
  value: string;
  subscriptions: readonly { id: string; name: string; isDefault: boolean }[];
  onChange: (id: string) => void;
}) {
  const tx = useTx();
  const options: SelectOption[] = subscriptions.map((s) => ({
    value: s.id,
    label: s.name,
    verbatim: true,
    detail: s.id,
    verbatimDetail: true,
  }));
  if (value && !subscriptions.some((s) => s.id === value))
    options.push({ value, label: value, verbatim: true, detail: "not among your subscriptions" });
  return (
    <Card title={tx("Subscription")} sub={stepOf(tx, 2, first)}>
      <div className={styles.fields}>
        <div className={styles.field}>
          <span className={styles.fieldLabel}>{tx("The project runs in")}</span>
          <div className={styles.fieldControl}>
            {options.length === 0 ? (
              <span className={styles.help}>{tx("Sign in to see your subscriptions.")}</span>
            ) : (
              <Select
                value={value || null}
                options={options}
                onChange={onChange}
                searchable={options.length > 8}
                aria-label={tx("Subscription")}
                placeholder="Choose a subscription"
              />
            )}
            {subscriptions.length > 0 && (
              <span className={styles.help}>
                {subscriptions.length === 1
                  ? tx("One subscription found for you.")
                  : tx`${subscriptions.length} subscriptions found for you.`}
              </span>
            )}
          </div>
        </div>
      </div>
    </Card>
  );
}

function Environments({
  first,
  draft,
  groups,
  onChange,
  finding,
  onFind,
  subscriptionName,
}: {
  first: boolean;
  draft: SettingsDraft;
  groups: Read<AzResourceGroup[]>;
  onChange: (next: (d: SettingsDraft) => SettingsDraft) => void;
  finding: { busy: boolean; note: string | null };
  onFind: () => void;
  subscriptionName: (id: string | null) => string;
}) {
  const tx = useTx();
  const setEnv = (id: string, patch: Partial<EnvDraft>) =>
    onChange((d) => ({ ...d, envs: d.envs.map((e) => (e.id === id ? { ...e, ...patch } : e)) }));
  const add = () =>
    onChange((d) => ({
      ...d,
      envs: [
        ...d.envs,
        { id: newEnvId(d.envs), name: "", label: "", prod: false, subscription: null, otherGroups: [] },
      ],
    }));
  const suggested = groups.value?.some((g) => g.suggestedEnv) ?? false;
  return (
    <Card
      title={tx("Environments and resource groups")}
      sub={stepOf(tx, 3, first)}
      actions={
        <>
          {suggested && (
            <Button size="small" variant="ghost" onClick={() => onChange((d) => suggestEnvs(d, groups.value ?? []))}>
              Use the Suggested Environments
            </Button>
          )}
          <Button
            size="small"
            variant={draft.envs.length ? "ghost" : "primary"}
            icon="search"
            disabled={finding.busy}
            title={tx("Looks through every subscription you can read for ones named like this project")}
            onClick={onFind}
          >
            Find Environments
          </Button>
        </>
      }
    >
      <div className={styles.envs}>
        {(finding.busy || finding.note) && (
          <span className={styles.help} role="status">
            {finding.busy ? tx("Looking through your subscriptions…") : finding.note}
          </span>
        )}
        <span className={styles.subhead}>{tx("Environments, in the order changes reach them")}</span>
        {draft.envs.length === 0 ? (
          <span className={styles.help}>
            {tx("No environment yet. Add one, or give a resource group to a suggested one.")}
          </span>
        ) : (
          <ol className={styles.envList}>
            {draft.envs.map((env, i) => (
              <li key={env.id} className={styles.envRow}>
                <span className={styles.envIndex}>{i + 1}</span>
                <Input
                  mono
                  value={env.name}
                  aria-label={tx`Name of environment ${i + 1}`}
                  placeholder={ENV_EXAMPLE}
                  onChange={(e) => setEnv(env.id, { name: e.target.value })}
                />
                <Input
                  value={env.label}
                  aria-label={tx`Label of environment ${i + 1}`}
                  placeholder="Label"
                  onChange={(e) => setEnv(env.id, { label: e.target.value })}
                />
                <Checkbox checked={env.prod} onChange={(prod) => setEnv(env.id, { prod })} label={tx("Prod")} />
                <span className={styles.envButtons}>
                  <IconButton
                    icon="chevron-up"
                    size="small"
                    title="Move Earlier"
                    disabled={i === 0}
                    onClick={() => onChange((d) => ({ ...d, envs: moveEnv(d.envs, i, -1) }))}
                  />
                  <IconButton
                    icon="chevron-down"
                    size="small"
                    title="Move Later"
                    disabled={i === draft.envs.length - 1}
                    onClick={() => onChange((d) => ({ ...d, envs: moveEnv(d.envs, i, 1) }))}
                  />
                  <IconButton
                    icon="close"
                    size="small"
                    title="Remove"
                    onClick={() => onChange((d) => removeEnv(d, env.id))}
                  />
                </span>
                {env.otherGroups.length > 0 && (
                  <Elsewhere subscription={subscriptionName(env.subscription)} groups={env.otherGroups} />
                )}
              </li>
            ))}
          </ol>
        )}
        <div>
          <Button size="small" icon="plus" onClick={add}>
            Add Environment
          </Button>
        </div>
      </div>
      <span className={clsx(styles.subhead, styles.groupsHead)}>{tx("Resource groups of the subscription")}</span>
      <ReadState read={groups} reading={tx("Reading the resource groups…")}>
        {(list) => <Groups list={list} draft={draft} onChange={onChange} />}
      </ReadState>
    </Card>
  );
}

/** An environment's groups in a subscription of its own: a few names, then how many more. */
function Elsewhere({ subscription, groups }: { subscription: string; groups: readonly string[] }) {
  const tx = useTx();
  const names = groups.length > 3 ? `${groups.slice(0, 3).join(", ")} +${groups.length - 3}` : groups.join(", ");
  return (
    <span className={styles.envElsewhere} title={groups.join("\n")}>
      {tx`In ${subscription}: ${names}`}
    </span>
  );
}

function Groups({
  list,
  draft,
  onChange,
}: {
  list: readonly AzResourceGroup[];
  draft: SettingsDraft;
  onChange: (next: (d: SettingsDraft) => SettingsDraft) => void;
}) {
  const tx = useTx();
  const [filter, setFilter] = useState("");
  const known = new Set(list.map((g) => g.name));
  const elsewhere = Object.keys(draft.owners).filter((g) => !known.has(g));
  const needle = filter.trim().toLowerCase();
  const shown = needle ? list.filter((g) => g.name.toLowerCase().includes(needle)) : list;
  const rows = [
    ...shown.filter((g) => draft.owners[g.name] || g.suggestedEnv),
    ...shown.filter((g) => !draft.owners[g.name] && !g.suggestedEnv),
  ];
  const options: SelectOption[] = [
    { value: "", label: "Not used" },
    ...draft.envs.map((e) => ({ value: e.id, label: e.name || "(no name)", verbatim: !!e.name })),
  ];
  const own = (group: string, owner: string) =>
    onChange((d) => {
      const owners = { ...d.owners };
      if (owner) owners[group] = owner;
      else delete owners[group];
      return { ...d, owners };
    });
  if (!list.length && !elsewhere.length)
    return <Nothing>{tx("The subscription has no resource groups you can read.")}</Nothing>;
  return (
    <div role="table" aria-label={tx("Resource groups")} className={styles.groups}>
      {list.length > FILTER_FROM && (
        <Input
          value={filter}
          placeholder={tx("Filter resource groups")}
          aria-label={tx("Filter resource groups")}
          onChange={(e) => setFilter(e.target.value)}
        />
      )}
      <div role="row" className={clsx(styles.groupRow, styles.headRow)}>
        <span role="columnheader">{tx("Resource group")}</span>
        <span role="columnheader">{tx("Location")}</span>
        <span role="columnheader">{tx("Resources")}</span>
        <span role="columnheader">{tx("Environment")}</span>
      </div>
      {rows.map((g) => (
        <div role="row" key={g.name} className={styles.groupRow}>
          <span role="cell" className={styles.mono}>
            {g.name}
          </span>
          <span role="cell" className={styles.muted}>
            {g.location}
          </span>
          <span role="cell" className={styles.muted}>
            {g.resources}
          </span>
          <span role="cell" className={styles.groupEnv}>
            <Select
              value={draft.owners[g.name] ?? ""}
              options={options}
              onChange={(owner) => own(g.name, owner)}
              aria-label={tx`Environment of ${g.name}`}
            />
            {g.suggestedEnv && !draft.owners[g.name] && (
              <span className={styles.muted}>{tx`suggests ${g.suggestedEnv}`}</span>
            )}
          </span>
        </div>
      ))}
      {elsewhere.map((name) => (
        <div role="row" key={name} className={styles.groupRow}>
          <span role="cell" className={styles.mono}>
            {name}
          </span>
          <span role="cell" className={styles.muted}>
            {tx("not found in this subscription")}
          </span>
          <span role="cell" />
          <span role="cell" className={styles.groupEnv}>
            <Select
              value={draft.owners[name] ?? ""}
              options={options}
              onChange={(owner) => own(name, owner)}
              aria-label={tx`Environment of ${name}`}
            />
          </span>
        </div>
      ))}
    </div>
  );
}

/** Registries outside the groups, PIM and how often the view reads Azure. */
function Rest({
  draft,
  onChange,
}: {
  draft: SettingsDraft;
  onChange: (next: (d: SettingsDraft) => SettingsDraft) => void;
}) {
  const tx = useTx();
  const hours = HOURS.includes(draft.hours) ? HOURS : [...HOURS, draft.hours].sort((a, b) => a - b);
  const refresh = REFRESH.includes(draft.refreshSeconds)
    ? REFRESH
    : [...REFRESH, draft.refreshSeconds].sort((a, b) => a - b);
  return (
    <>
      <Card title={tx("Container registries")}>
        <div className={styles.fields}>
          <div className={styles.field}>
            <span className={styles.fieldLabel}>{tx("Also show")}</span>
            <span className={styles.fieldControl}>
              <Input
                mono
                aria-label={tx("Registries to also show")}
                value={draft.registries}
                placeholder={REGISTRY_EXAMPLE}
                onChange={(e) => {
                  const registries = e.target.value;
                  onChange((d) => ({ ...d, registries }));
                }}
              />
              <span className={styles.help}>
                {tx("Registries outside the environments' resource groups, by name, apart by commas.")}
              </span>
            </span>
          </div>
        </div>
      </Card>
      <Card title={tx("PIM")}>
        <div className={styles.fields}>
          <div className={styles.field}>
            <span className={styles.fieldLabel}>{tx("Activate for")}</span>
            <span className={styles.fieldControl}>
              <SegmentedControl
                aria-label={tx("Hours a role is activated for")}
                value={String(draft.hours)}
                options={hours.map((h) => ({ value: String(h), label: tx`${h} h` }))}
                onChange={(h) => onChange((d) => ({ ...d, hours: Number(h) }))}
              />
              <span className={styles.help}>{tx("Each role still has its own limit.")}</span>
            </span>
          </div>
          <div className={styles.field}>
            <span className={styles.fieldLabel}>{tx("Reason")}</span>
            <span className={styles.fieldControl}>
              <Input
                mono
                aria-label={tx("Reason given when a role is activated")}
                value={draft.reason}
                onChange={(e) => {
                  const reason = e.target.value;
                  onChange((d) => ({ ...d, reason }));
                }}
              />
              <span className={styles.help}>
                {tx("{ticket} becomes the task's ticket and {action} what the role is for.")}
              </span>
            </span>
          </div>
        </div>
      </Card>
      <Card title={tx("Live and refresh")}>
        <div className={styles.fields}>
          <div className={styles.field}>
            <span className={styles.fieldLabel}>{tx("While the view is open")}</span>
            <span className={styles.fieldControl}>
              <SegmentedControl
                aria-label={tx("Read Azure every")}
                value={String(draft.refreshSeconds)}
                options={refresh.map((s) => ({ value: String(s), label: tx`${s} s` }))}
                onChange={(s) => onChange((d) => ({ ...d, refreshSeconds: Number(s) }))}
              />
              <span className={styles.help}>{tx("Pause in the tab row stops it.")}</span>
            </span>
          </div>
        </div>
      </Card>
    </>
  );
}

/** The file as it will be written, what stops it from being saved, and Save. */
function Save({
  config,
  made,
  problems,
  unchanged,
  onSaved,
}: {
  config: AzureConfig | null;
  made: AzureConfig;
  problems: readonly string[];
  unchanged: boolean;
  onSaved: () => void;
}) {
  const tx = useTx();
  const root = useProject((s) => s.project?.root ?? null);
  const editor = maybeEditorService();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const text = useMemo(() => tomlPreview(made), [made]);
  const first = !config;
  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await saveAzureConfig(made);
      setSaved(true);
      onSaved();
      if (first) go({ tab: "system" });
    } catch (e) {
      setError(readError(e));
    } finally {
      setSaving(false);
    }
  };
  const open = () => {
    if (root) void editor?.openFile(`${root.replace(/[\\/]+$/, "")}/${FILE}`, { focus: true });
  };
  return (
    <Card
      title={FILE}
      sub={stepOf(tx, 4, first) ?? (unchanged ? tx("as saved") : tx("with your changes"))}
      actions={
        config &&
        editor &&
        root && (
          <Button size="small" variant="ghost" icon="file-toml" onClick={open}>
            Open azure.toml in the Editor
          </Button>
        )
      }
    >
      <pre className={styles.toml} aria-label={tx("The file Save writes")}>
        {text}
      </pre>
      <div className={styles.saveRow}>
        {problems.length > 0 ? (
          <ul className={styles.problems} aria-label={tx("What to fix before saving")}>
            {problems.map((p) => (
              <li key={p}>
                <Mark state="watch" iconOnly tip={null} />
                {p}
              </li>
            ))}
          </ul>
        ) : (
          <span className={styles.help} role="status">
            {error ?? (saved && unchanged ? tx("Saved.") : unchanged ? tx("No changes.") : tx("Ready to save."))}
          </span>
        )}
        {error && problems.length > 0 && <span className={styles.error}>{error}</span>}
        <Button variant="primary" disabled={saving || problems.length > 0 || unchanged} onClick={() => void save()}>
          {first ? "Save and Open the Azure View" : "Save"}
        </Button>
      </div>
    </Card>
  );
}
