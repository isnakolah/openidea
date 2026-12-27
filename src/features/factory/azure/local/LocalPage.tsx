/**
 * Your machine vs an environment: what the project runs here (its .NET projects, launch profiles and
 * Aspire AppHost, and which local addresses answer) beside the environment's container apps, App
 * Configuration and resources, as rows of what differs; and a request of the environment rebuilt to
 * send again to the app here, without anything that carries a credential.
 */
import clsx from "clsx";
import { useMemo, useState } from "react";
import { executeAction, getAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { AzLocalProbe, AzLocalSetup, AzReplayRequest } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import {
  Button,
  copyText,
  Dialog,
  Icon,
  Input,
  SearchField,
  Select,
  Spinner,
  Toggle,
  tooltipAttrs,
  type SelectOption,
} from "@/ui";
import { clock } from "../../shared/format";
import { azure } from "../api";
import { InLink } from "../parts/InLink";
import { Mark } from "../parts/Mark";
import { count, latency } from "../pages/numbers";
import { ReadState } from "../pages/ReadState";
import { Card, TopRow, useEnvLabel } from "../pages/ResourceFrame";
import { useAzureRead, type PageReading } from "../pages/useAzureRead";
import { envOverview, go, useAzure, type LocalRoute } from "../store";
import { msOf } from "../timeline";
import { PAGE_ROWS, showMore, usePageValue } from "../incident/pageState";
import { local } from "./api";
import {
  groupRows,
  isDifference,
  localVsRemote,
  projectOf,
  roleOf,
  settingsEnvironments,
  type DiffGroup,
  type DiffRow,
  type DiffState,
} from "./diff";
import { rebuildRequest, toCurl, toHttpFile } from "./replay";
import sections from "../pages/sections.module.css";
import styles from "./LocalPage.module.css";

const NONE: readonly never[] = [];

interface LocalUrl {
  url: string;
  /** The role of the project that serves it. */
  role: string;
}

/** The local addresses of the web projects, `http` first: what can answer here. */
function localUrls(setup: AzLocalSetup | null): LocalUrl[] {
  const out: LocalUrl[] = [];
  for (const p of setup?.projects ?? [])
    if (p.web && !p.aspireHost)
      for (const profile of p.profiles)
        for (const url of [...profile.urls].sort(
          (a, b) => Number(b.startsWith("http:")) - Number(a.startsWith("http:")),
        ))
          if (!out.some((u) => u.url === url)) out.push({ url, role: p.role });
  return out.slice(0, 24);
}

/** The settings file of an environment, a file name in every language. */
const settingsFile = (environment: string): string => `appsettings.${environment}.json`;

const isLocalUrl = (url: string): boolean => {
  try {
    const host = new URL(url).hostname.replace(/^\[|\]$/g, "").toLowerCase();
    return host === "localhost" || host === "127.0.0.1" || host === "::1";
  } catch {
    return false;
  }
};

export function LocalPage({ route }: { route: LocalRoute }) {
  const tx = useTx();
  const env = route.env;
  const label = useEnvLabel(env);
  const setup = useAzureRead("local:setup", local.setup);
  const urls = localUrls(setup.value);
  const addresses = urls.map((u) => u.url);
  const probes = useAzureRead(
    addresses.length ? `local:probe:${addresses.join(" ")}` : null,
    () => local.probe(addresses),
    30_000,
  );
  const replay = useAzureRead(route.operationId ? `local:${env}:replay:${route.operationId}` : null, () =>
    local.replayRequest(env, route.operationId!),
  );
  return (
    <section className={styles.page} aria-label={tx`Your machine vs ${label}`}>
      <TopRow env={env} here={tx("Your machine")} onEnv={(next) => go({ page: "local", env: next })} />
      <header className={sections.head}>
        <div className={sections.headText}>
          <h1 className={sections.title}>{tx`Your machine vs ${label}`}</h1>
          <span className={sections.sub}>
            {tx("What runs here beside what runs there. Secret values are never read on either side.")}
          </span>
        </div>
        <Button size="small" icon="refresh" disabled={setup.busy} onClick={setup.retry}>
          Read Again
        </Button>
      </header>
      <ReadState reading={setup} retry={setup.retry}>
        {(value) => (
          <>
            <Machine setup={value} probes={probes.value} />
            <Differences
              env={env}
              envLabel={label}
              setup={value}
              requestRole={replay.value ? roleOf(replay.value.role) : null}
            />
          </>
        )}
      </ReadState>
      <Replay
        env={env}
        envLabel={label}
        operationId={route.operationId ?? null}
        replay={replay}
        urls={urls}
        probes={probes.value}
      />
    </section>
  );
}

// What runs here

function Machine({ setup, probes }: { setup: AzLocalSetup; probes: readonly AzLocalProbe[] | null }) {
  const tx = useTx();
  const [all, setAll] = useState(false);
  const answers = (url: string) => probes?.find((p) => p.url === url)?.answers;
  const projects = [...setup.projects].sort((a, b) => Number(b.web) - Number(a.web) || a.name.localeCompare(b.name));
  const shown = all ? projects : projects.slice(0, 12);
  const aspire = setup.aspire;
  const resources = aspire?.resources ?? [];
  return (
    <Card
      title={tx("On your machine")}
      sub={
        aspire
          ? tx`Aspire AppHost ${aspire.project} · ${resources.length} resources`
          : tx`${projects.length} .NET projects`
      }
      foot={
        setup.truncated
          ? tx("The project is large: only the first 100 projects and 2,000 settings a file were read.")
          : undefined
      }
    >
      {projects.length === 0 && (
        <p className={sections.empty}>
          {tx("No .NET project in this project: there is nothing local to compare yet.")}
        </p>
      )}
      {resources.length > 0 && (
        <ul className={styles.chips} aria-label={tx("Resources of the AppHost")}>
          {resources.slice(0, 16).map((r) => (
            <li key={r.name} className={styles.chip} {...tooltipAttrs(r.detail ?? r.kind, undefined, true)}>
              <span className={styles.chipName}>{r.name}</span>
              <span className={styles.chipKind}>{r.kind}</span>
            </li>
          ))}
          {resources.length > 16 && <li className={styles.chip}>{tx`+${resources.length - 16} more`}</li>}
        </ul>
      )}
      <ul className={styles.projects}>
        {shown.map((p) => {
          const urls = p.profiles.flatMap((f) => f.urls);
          return (
            <li key={p.path} className={styles.project}>
              <span className={styles.projectName} {...tooltipAttrs(p.path, undefined, true)}>
                {p.name}
              </span>
              <span className={styles.role}>{p.aspireHost ? tx("AppHost") : p.role}</span>
              <span className={styles.urls}>
                {urls.length === 0 && (
                  <span className={styles.muted}>{p.web ? tx("No launch profile") : tx("Not a web app")}</span>
                )}
                {[...new Set(urls)].slice(0, 3).map((u) => {
                  const up = answers(u);
                  return (
                    <span key={u} className={styles.url}>
                      <Mark
                        state={up === undefined ? "notYet" : up ? "healthy" : "notYet"}
                        iconOnly
                        size={12}
                        label={up === undefined ? tx("Not checked yet") : up ? tx("Answers") : tx("Not running")}
                      />
                      <span className={styles.mono}>{u}</span>
                    </span>
                  );
                })}
              </span>
            </li>
          );
        })}
      </ul>
      {projects.length > shown.length && (
        <Button size="small" variant="ghost" onClick={() => setAll(true)}>
          {showMore(projects.length - shown.length)}
        </Button>
      )}
    </Card>
  );
}

// What differs

const STATE_WORDS: Readonly<Record<DiffState, string>> = {
  different: "Different",
  onlyHere: "Only here",
  onlyThere: "Only there",
  unknown: "Not compared",
  same: "Same",
};

const STATE_MARKS = {
  different: "failing",
  onlyHere: "watch",
  onlyThere: "watch",
  unknown: "notYet",
  same: "healthy",
} as const;

function Differences({
  env,
  envLabel: label,
  setup,
  requestRole,
}: {
  env: string;
  envLabel: string;
  setup: AzLocalSetup;
  requestRole: string | null;
}) {
  const tx = useTx();
  const overview = useAzure((s) => envOverview(s, env));
  const apps = overview?.apps ?? NONE;
  const resources = overview?.resources ?? NONE;
  const roles = useMemo(() => {
    const here = setup.projects.filter((p) => p.web && !p.aspireHost).map((p) => p.role);
    const there = apps.map((a) => roleOf(a.name));
    const both = here.filter((r) => there.includes(r));
    return { all: [...new Set([...both, ...here, ...there])], both };
  }, [setup, apps]);
  const [pickedRole, setRole] = usePageValue<string | null>(`local:${env}:role`, null);
  const role =
    pickedRole && roles.all.includes(pickedRole)
      ? pickedRole
      : requestRole && roles.all.includes(requestRole)
        ? requestRole
        : (roles.both[0] ?? roles.all[0] ?? null);
  const project = projectOf(setup, role);
  const environments = settingsEnvironments(project);
  const [pickedEnv, setEnvironment] = usePageValue<string | null>(`local:${env}:environment`, null);
  const environment =
    pickedEnv && environments.includes(pickedEnv)
      ? pickedEnv
      : (environments.find((e) => e.toLowerCase() === "development") ?? environments[0] ?? null);
  const [find, setFind] = usePageValue(`local:${env}:find`, "");
  const [all, setAll] = usePageValue(`local:${env}:all`, false);
  const app = role ? apps.find((a) => roleOf(a.name) === role) : undefined;
  const detail = useAzureRead(app ? `local:${env}:app:${app.name}` : null, () => azure.app(env, app!.name));
  const config = useAzureRead(`local:${env}:config`, () => azure.configKeys([env]));
  const rows = localVsRemote(
    setup,
    {
      envLabel: label,
      env,
      apps,
      details: app && detail.value ? { [app.name]: detail.value } : {},
      config: config.value,
      resources,
    },
    { role, environment, profile: null },
    tx,
  );
  const view = groupRows(rows, find, all);
  const differences = view.counts.different + view.counts.onlyHere + view.counts.onlyThere;
  const roleOptions: SelectOption[] = roles.all.map((r) => ({ value: r, label: r, verbatim: true }));
  const envOptions: SelectOption[] = environments.map((e) => ({ value: e, label: settingsFile(e), verbatim: true }));
  return (
    <Card
      title={tx("What differs")}
      sub={
        differences === 0
          ? tx`Nothing differs that can be compared · ${view.counts.unknown} not compared`
          : tx`${differences} differences · ${view.counts.unknown} not compared`
      }
    >
      <div className={styles.controls}>
        {roleOptions.length > 0 && (
          <label className={styles.control}>
            <span>{tx("Settings of")}</span>
            <Select
              value={role}
              options={roleOptions}
              aria-label={tx("App whose settings are compared")}
              onChange={setRole}
            />
          </label>
        )}
        {envOptions.length > 0 && (
          <label className={styles.control}>
            <span>{tx("Over appsettings.json")}</span>
            <Select
              value={environment}
              options={envOptions}
              aria-label={tx("Local settings file")}
              onChange={setEnvironment}
            />
          </label>
        )}
        <Toggle checked={all} onChange={setAll} label={tx("Show the same too")} />
        {rows.length > 20 && (
          <SearchField
            className={styles.find}
            value={find}
            onChange={setFind}
            placeholder={tx("Filter what differs")}
            aria-label={tx("Filter what differs")}
          />
        )}
        {(detail.busy || config.busy) && <Spinner size={12} />}
      </div>
      {config.error && <p className={sections.stale}>{tx`App Configuration could not be read: ${config.error}`}</p>}
      {detail.error && <p className={sections.stale}>{tx`The container app could not be read: ${detail.error}`}</p>}
      {!overview && <p className={sections.empty}>{tx`${label} is not read yet.`}</p>}
      {view.groups.length === 0 ? (
        <p className={sections.empty}>
          {find
            ? tx("No row matches the filter.")
            : tx`No difference to show. ${view.hidden} rows are the same or not compared.`}
        </p>
      ) : (
        <div className={styles.groups}>
          {view.groups.map((g, i) => (
            <Group
              key={g.key}
              group={g}
              env={env}
              envLabel={label}
              open={i < 3 && g.rows.some((r) => isDifference(r.state))}
            />
          ))}
        </div>
      )}
      {!all && view.hidden > 0 && view.groups.length > 0 && (
        <p className={sections.foot}>{tx`${view.hidden} rows that are the same or not compared are hidden.`}</p>
      )}
    </Card>
  );
}

function countsText(group: DiffGroup, tx: ReturnType<typeof useTx>): string {
  const c = group.counts;
  const said: string[] = [];
  if (c.different) said.push(tx`${c.different} different`);
  if (c.onlyThere) said.push(tx`${c.onlyThere} only there`);
  if (c.onlyHere) said.push(tx`${c.onlyHere} only here`);
  if (c.unknown) said.push(tx`${c.unknown} not compared`);
  if (c.same) said.push(tx`${c.same} same`);
  return said.join(" · ");
}

function Group({
  group,
  env,
  envLabel: label,
  open: initially,
}: {
  group: DiffGroup;
  env: string;
  envLabel: string;
  open: boolean;
}) {
  const tx = useTx();
  const [open, setOpen] = usePageValue(`local:${env}:group:${group.key}`, initially);
  const [shown, setShown] = useState(PAGE_ROWS);
  return (
    <section className={styles.group} aria-label={group.title}>
      <button type="button" className={styles.groupHead} aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name={open ? "chevron-down" : "chevron-right"} size={12} />
        <span className={styles.groupTitle}>{group.title}</span>
        <span className={styles.groupCounts}>{countsText(group, tx)}</span>
      </button>
      {open && (
        <div className={sections.tableScroll}>
          <table className={clsx(sections.table, styles.diffTable)}>
            <thead>
              <tr>
                <th>{tx("What")}</th>
                <th>{tx("Your machine")}</th>
                <th>{label}</th>
                <th>{tx("What it means")}</th>
              </tr>
            </thead>
            <tbody>
              {group.rows.slice(0, shown).map((r) => (
                <DiffLine key={r.key} row={r} env={env} />
              ))}
            </tbody>
          </table>
          {group.rows.length > shown && (
            <Button size="small" variant="ghost" onClick={() => setShown(shown + PAGE_ROWS)}>
              {showMore(Math.min(PAGE_ROWS, group.rows.length - shown))}
            </Button>
          )}
        </div>
      )}
    </section>
  );
}

function Cell({ text }: { text: string | null }) {
  const tx = useTx();
  if (text === null) return <span className={styles.muted}>{tx("Not there")}</span>;
  return (
    <span className={styles.cell} {...tooltipAttrs(text, undefined, true)}>
      {text}
    </span>
  );
}

function DiffLine({ row, env }: { row: DiffRow; env: string }) {
  const tx = useTx();
  return (
    <tr>
      <th scope="row">
        <span className={styles.what}>
          <Mark state={STATE_MARKS[row.state]} iconOnly size={12} label={tx(STATE_WORDS[row.state])} />
          {row.section === "settings" && row.there !== null ? (
            <InLink to={{ page: "config", env, name: row.what }}>{row.what}</InLink>
          ) : (
            <span className={styles.cell} {...tooltipAttrs(row.what, undefined, true)}>
              {row.what}
            </span>
          )}
        </span>
      </th>
      <td>
        <Cell text={row.here} />
      </td>
      <td>
        <Cell text={row.there} />
      </td>
      <td className={styles.meaning}>{row.note}</td>
    </tr>
  );
}

// Replay a request here

function Replay({
  env,
  envLabel: label,
  operationId,
  replay,
  urls,
  probes,
}: {
  env: string;
  envLabel: string;
  operationId: string | null;
  replay: PageReading<AzReplayRequest>;
  urls: readonly LocalUrl[];
  probes: readonly AzLocalProbe[] | null;
}) {
  const tx = useTx();
  const [typed, setTyped] = useState("");
  const failures = useAzureRead(operationId ? null : `local:${env}:failures`, () => azure.failures(env, 24 * 60));
  const look = (id: string) => go({ page: "local", env, operationId: id.trim() });
  return (
    <Card
      title={tx("Replay a request here")}
      sub={tx`A request ${label} recorded, sent again to the app on your machine`}
      foot={tx(
        "Authorization, cookies, API keys and anything named like a secret are never copied: the app here answers your local sign-in.",
      )}
    >
      {operationId ? (
        <ReadState reading={replay} retry={replay.retry}>
          {(request) => <Rebuilt request={request} env={env} envLabel={label} urls={urls} probes={probes} />}
        </ReadState>
      ) : (
        <>
          <ReadState
            reading={failures}
            retry={failures.retry}
            isEmpty={(list) => list.length === 0}
            empty={tx`No failed request in ${label} in the last 24 hours. Look one up by its operation id.`}
          >
            {(list) => (
              <div className={sections.rows}>
                {[...list]
                  .sort((a, b) => b.count - a.count)
                  .slice(0, 10)
                  .map((f) => (
                    <button
                      key={`${f.operationName}:${f.resultCode}:${f.role}`}
                      type="button"
                      className={sections.row}
                      onClick={() => look(f.sampleOperationId)}
                    >
                      <span className={sections.rowText}>
                        <span className={sections.rowTitle}>{f.operationName}</span>
                        <span className={sections.rowDetail}>{[f.resultCode, f.role].join(" · ")}</span>
                      </span>
                      <span className={sections.rowEnd}>
                        {tx`${count(f.count)} times · last ${clock(msOf(f.lastAt) ?? 0)}`}
                      </span>
                    </button>
                  ))}
              </div>
            )}
          </ReadState>
          <div className={styles.controls}>
            <Input
              className={styles.find}
              value={typed}
              placeholder={tx("Operation id")}
              aria-label={tx("Operation id")}
              onChange={(e) => setTyped(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && typed.trim()) look(typed);
              }}
            />
            <Button size="small" disabled={!typed.trim()} onClick={() => look(typed)}>
              Look Up
            </Button>
          </div>
        </>
      )}
    </Card>
  );
}

function Rebuilt({
  request,
  env,
  envLabel: label,
  urls,
  probes,
}: {
  request: AzReplayRequest;
  env: string;
  envLabel: string;
  urls: readonly LocalUrl[];
  probes: readonly AzLocalProbe[] | null;
}) {
  const tx = useTx();
  const role = roleOf(request.role);
  const answers = (url: string) => !!probes?.find((p) => p.url === url)?.answers;
  // The app of the request's role first, then whatever answers.
  const preferred = [...urls].sort(
    (a, b) => Number(b.role === role) - Number(a.role === role) || Number(answers(b.url)) - Number(answers(a.url)),
  );
  const [base, setBase] = usePageValue(`local:base:${role}`, preferred[0]?.url ?? "http://localhost:5000");
  const [asking, setAsking] = useState(false);
  const rebuilt = rebuildRequest(request, base);
  const curl = toCurl(rebuilt);
  const local = isLocalUrl(base);
  const http = getAction("http.newRequest") !== undefined;
  const at = msOf(request.timestamp);
  const when = at !== null ? clock(at) : "?";
  const code = request.resultCode ?? "";
  const took = latency(request.durationMs ?? 0);
  const left = rebuilt.left.join(", ");
  const options: SelectOption[] = preferred.map((u) => ({
    value: u.url,
    label: u.url,
    verbatim: true,
    detail: `${u.role} · ${answers(u.url) ? tx("Answers") : tx("Not running")}`,
    verbatimDetail: true,
  }));
  const known = urls.some((u) => u.url === base);
  return (
    <div className={styles.replay}>
      <p className={styles.recorded}>
        {tx`${label} at ${when}: ${request.name} answered ${code} in ${took}`}
        {" · "}
        <InLink to={{ page: "trace", env, operationId: request.operationId }}>{tx("The trace")}</InLink>
      </p>
      <div className={styles.controls}>
        <label className={styles.control}>
          <span>{tx("Send to")}</span>
          {options.length > 0 && (
            <Select
              value={known ? base : null}
              options={options}
              aria-label={tx("Local app")}
              onChange={setBase}
              placeholder={tx("Pick a local app")}
            />
          )}
        </label>
        <Input
          className={styles.find}
          value={base}
          aria-label={tx("Address of the app on your machine")}
          onChange={(e) => setBase(e.target.value)}
        />
      </div>
      {!local && (
        <p className={sections.stale}>
          {tx("Only an address on this machine can be sent to: localhost or 127.0.0.1.")}
        </p>
      )}
      <pre className={styles.request}>
        {[`${rebuilt.method} ${rebuilt.url}`, ...rebuilt.headers.map((h) => `${h.name}: ${h.value}`)].join("\n")}
      </pre>
      {rebuilt.left.length > 0 && <p className={sections.foot}>{tx`Left out, as they carry credentials: ${left}`}</p>}
      <div className={styles.controls}>
        {http && (
          <Button
            size="small"
            variant="primary"
            icon="file-http"
            disabled={!local}
            onClick={() =>
              void executeAction("http.newRequest", {
                text: toHttpFile(rebuilt, tx`Replay of ${request.operationId} from ${label}`),
              })
            }
          >
            Open in HTTP Client
          </Button>
        )}
        <Button
          size="small"
          icon="terminal"
          variant={http ? "secondary" : "primary"}
          disabled={!local}
          onClick={() => setAsking(true)}
        >
          Send with curl…
        </Button>
        <Button size="small" variant="ghost" icon="copy" onClick={() => void copyText(curl.display)}>
          Copy as curl
        </Button>
      </div>
      {asking && (
        <Dialog
          open
          title={tx("Send this request to your machine?")}
          width={600}
          onClose={() => setAsking(false)}
          buttons={[
            { label: "Cancel", role: "cancel" },
            {
              label: "Run in Terminal",
              role: "default",
              onClick: () => {
                setAsking(false);
                void executeAction("terminal.runCommand", {
                  program: curl.program,
                  args: curl.args,
                  name: tx("Replay"),
                  cwd: useProject.getState().project?.root,
                  keepOpen: true,
                });
              },
            },
          ]}
        >
          <p className={styles.recorded}>{tx("It runs in a terminal tab with this command; nothing goes to Azure:")}</p>
          <pre className={styles.request}>{curl.display}</pre>
        </Dialog>
      )}
    </div>
  );
}
