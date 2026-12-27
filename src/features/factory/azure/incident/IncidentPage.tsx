/**
 * Incident mode: what is broken, since when and who leads (the strip); everything that happened on
 * one clock (failed requests a minute, alerts, revisions, runs, configuration changes and what people
 * wrote); the actions with their owners, the holds, the log, and the write-up made from it all.
 * Without an id it lists the project's incidents and starts one by hand.
 */
import clsx from "clsx";
import { useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { tx as txNow, useTx } from "@/platform/i18n";
import { nextRequestId, type AzFailure, type Incident, type IncidentAction } from "@/platform/ipc";
import { useProjectWorkflow } from "@/platform/projectWorkflow";
import { Button, Dialog, Icon, Input, SearchField, Select, Spinner, tooltipAttrs, type SelectOption } from "@/ui";
import { editorService } from "@/workbench/contributions";
import { askLeadAbout } from "../../board/leadAsk";
import { RoleFace } from "../../shared/RoleFace";
import { clock, clockOrDay, duration, useNow } from "../../shared/format";
import { ado, azure, readError } from "../api";
import { showRun } from "../open";
import { InLink } from "../parts/InLink";
import { Mark, azStateWord, envState } from "../parts/Mark";
import { count, percent } from "../pages/numbers";
import { Card } from "../pages/ResourceFrame";
import { useAzureRead } from "../pages/useAzureRead";
import { envLabel, envOverview, go, useAzure, type IncidentRoute } from "../store";
import { msOf } from "../timeline";
import { incidents as api } from "./api";
import {
  barsOf,
  binMinutes,
  CALM_MS,
  compact,
  eventsByBar,
  impactOf,
  incidentSpan,
  isOwner,
  kindCounts,
  mergeTimeline,
  newEntryId,
  OWNERS,
  ownerName,
  PHASE_STATE,
  phaseOfIncident,
  queryMinutes,
  quietFor,
  renderWriteUp,
  seriesQuery,
  stampLocal,
  timelineRows,
  TIMELINE_KINDS,
  zoneOf,
  type Bar,
  type IncidentPhase,
  type Span,
  type TimelineEvent,
  type TimelineKind,
  type TimelineRow,
} from "./model";
import { PAGE_ROWS, showMore, usePageValue } from "./pageState";
import { startIncident } from "./start";
import { changeIncident, ensureIncidents, incidentById, useIncidents } from "./store";
import sections from "../pages/sections.module.css";
import styles from "./IncidentPage.module.css";

/** Stable empty lists for selectors: a new `[]` each time would read as a change. */
const NONE: readonly never[] = [];

const iso = (ms: number) => new Date(Math.floor(ms / 1000) * 1000).toISOString().replace(".000Z", "Z");

export function IncidentPage({ route }: { route: IncidentRoute }) {
  const tx = useTx();
  useEffect(() => ensureIncidents(), []);
  const incident = useIncidents((s) => incidentById(s, route.id));
  const read = useIncidents((s) => s.read);
  if (!route.id) return <IncidentList />;
  if (!incident)
    return (
      <section className={styles.page} aria-label={tx("Incident")}>
        {read ? (
          <p className={sections.empty}>
            {tx`No incident ${route.id} in this project.`}{" "}
            <InLink to={{ page: "incident", id: "" }}>{tx("All incidents")}</InLink>
          </p>
        ) : (
          <p className={sections.state} role="status">
            <Spinner size={12} /> {tx("Reading the incident…")}
          </p>
        )}
      </section>
    );
  return <IncidentView key={incident.id} incident={incident} />;
}

const PHASE_TAGS: Readonly<Record<IncidentPhase, string>> = {
  open: "Incident · open",
  watching: "Incident · watching",
  resolved: "Resolved",
};

/** What runs around the clock, read while the incident is open. */
function useClock(incident: Incident) {
  const open = !incident.resolvedAt;
  const every = open ? 60_000 : 0;
  const now = useNow(open ? 15_000 : 3_600_000);
  const span = incidentSpan(incident, now);
  const bin = binMinutes(span);
  const env = incident.env;
  const id = incident.id;
  const devops = useProjectWorkflow((s) => s.workflow?.azureDevops ?? null);
  const live = () => incidentSpan(incident, Date.now());
  const series = useAzureRead(
    `incident:${id}:series:${bin}:${incident.app ?? ""}:${incident.resolvedAt ?? ""}`,
    () =>
      azure.query(
        env,
        seriesQuery(live(), bin, incident.app ?? null),
        queryMinutes(live(), Date.now()),
        nextRequestId(),
      ),
    every,
  );
  const config = useAzureRead(`incident:${id}:config`, () => api.configChanges(env, iso(live().from)), every);
  const activity = useAzureRead(
    `incident:${id}:activity`,
    () => azure.activity(env, Math.min(72, Math.max(1, Math.ceil((Date.now() - live().from) / 3_600_000)))),
    every,
  );
  const runs = useAzureRead(
    devops ? `incident:${id}:runs:${devops.org}/${devops.project}` : null,
    () => ado.runs(devops!.org, devops!.project, 50),
    every,
  );
  const failures = useAzureRead(
    `incident:${id}:failures`,
    () => azure.failures(env, Math.max(5, Math.min(24 * 60, Math.ceil((Date.now() - live().from) / 60_000)))),
    every,
  );
  return { now, span, bin, series, config, activity, runs, failures, devops };
}

function IncidentView({ incident }: { incident: Incident }) {
  const tx = useTx();
  const c = useClock(incident);
  const alerts = useAzure((s) => s.alerts.value?.fired ?? null);
  const apps = useAzure((s) => envOverview(s, incident.env)?.apps ?? null);
  const label = useAzure((s) => {
    const found = s.config?.environments.find((e) => e.name === incident.env);
    return found ? envLabel(found) : incident.env;
  });
  const error = useIncidents((s) => s.error);
  const events = useMemo(
    () =>
      mergeTimeline(
        {
          incident,
          alerts,
          apps,
          runs: c.runs.value,
          activity: c.activity.value,
          config: c.config.value?.changes ?? null,
        },
        c.span,
      ),
    // The span moves with the clock; the sources are what change it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [incident, alerts, apps, c.runs.value, c.activity.value, c.config.value, Math.floor(c.span.to / 60_000)],
  );
  const bars = barsOf(c.series.value, c.span, c.bin, c.now);
  const started = msOf(incident.startedAt) ?? c.now;
  const impact = c.series.value ? impactOf(bars, started) : null;
  const phase = phaseOfIncident(incident, bars, c.now);
  const unread: string[] = [];
  if (c.series.error) unread.push(tx`Requests: ${c.series.error}`);
  if (c.config.error) unread.push(tx`App Configuration: ${c.config.error}`);
  if (c.activity.error) unread.push(tx`Activity log: ${c.activity.error}`);
  if (c.runs.error) unread.push(tx`Pipelines: ${c.runs.error}`);
  return (
    <section className={styles.page} aria-label={incident.title}>
      <Strip
        incident={incident}
        phase={phase}
        envLabel={label}
        now={c.now}
        bars={bars}
        impact={impact}
        failures={c.failures.value}
      />
      {error && <p className={sections.stale}>{tx`The incident could not be saved: ${error}`}</p>}
      <Card
        title={tx("What happened, on one clock")}
        sub={incident.app ? tx`5xx · ${label} · ${incident.app}` : tx`5xx · ${label} · every app`}
      >
        <Chart bars={bars} events={events} bin={c.bin} busy={c.series.busy && !c.series.value} />
        <Timeline incident={incident} events={events} span={c.span} />
        {!c.devops && (
          <p className={sections.foot}>
            {tx("Pipeline runs are not shown: the workflow names no Azure DevOps project.")}
          </p>
        )}
        {c.config.value && !c.config.value.hasStore && (
          <p
            className={sections.foot}
          >{tx`${label} has no App Configuration store: no configuration changes to show.`}</p>
        )}
        {c.config.value?.more && (
          <p className={sections.foot}>{tx("Only the newest 200 configuration changes are shown.")}</p>
        )}
        {unread.map((u) => (
          <p key={u} className={sections.stale}>
            {tx`Not read: ${u}`}
          </p>
        ))}
      </Card>
      <div className={styles.columns}>
        <Actions incident={incident} />
        <Holds incident={incident} />
      </div>
      <div className={styles.columns}>
        <Log incident={incident} />
        <WriteUp incident={incident} events={events} envLabel={label} impact={impact} />
      </div>
    </section>
  );
}

// The strip

function Strip({
  incident,
  phase,
  envLabel: label,
  now,
  bars,
  impact,
  failures,
}: {
  incident: Incident;
  phase: IncidentPhase;
  envLabel: string;
  now: number;
  bars: readonly Bar[];
  impact: ReturnType<typeof impactOf> | null;
  failures: readonly AzFailure[] | null;
}) {
  const tx = useTx();
  const [resolving, setResolving] = useState(false);
  const me = useAzure((s) => (s.status?.kind === "signedIn" ? s.status.account.user : null));
  const all = useAzure((s) => s.overview.value?.environments ?? NONE);
  const others = all.filter((e) => e.name !== incident.env);
  const started = msOf(incident.startedAt) ?? now;
  const end = msOf(incident.resolvedAt) ?? now;
  const at = clock(started);
  const by = incident.startedBy && incident.startedBy !== me ? incident.startedBy : null;
  const quiet = quietFor(bars, now);
  const top = [...(failures ?? [])].sort((a, b) => b.count - a.count)[0];
  const lasted = duration(end - started);
  const leads: SelectOption[] = OWNERS.map((o) => ({ value: o, label: ownerName(o, tx), verbatim: true }));
  let said: string;
  if (!impact) said = tx("Reading the requests…");
  else if (impact.requests === 0 && impact.failed === 0) said = tx("No requests recorded since it started");
  else if (impact.failed === 0) said = tx("No failed requests since it started");
  else {
    const failed = count(impact.failed);
    const share = percent(impact.during);
    const since = impact.since !== null ? clock(impact.since) : at;
    said = tx`${failed} failed requests since ${since} · ${share} of requests`;
  }
  return (
    <header className={clsx(styles.strip, styles[`strip-${phase}`])}>
      <div className={styles.stripMain}>
        <div className={styles.stripTitleRow}>
          <Mark state={PHASE_STATE[phase]} iconOnly size={16} />
          <span className={styles.tag}>{tx(PHASE_TAGS[phase])}</span>
          <h1 className={styles.title} {...tooltipAttrs(incident.title, undefined, true)}>
            {incident.title}
          </h1>
        </div>
        <p className={styles.stripLine}>
          {[incident.severity, label, incident.app].filter(Boolean).join(" · ")}
          {" · "}
          {by ? tx`Started at ${at} by ${by}` : tx`You started it at ${at}`}
        </p>
        <p className={styles.stripLine}>
          <b className={styles.impact}>{said}</b>
          {phase === "watching" && quiet !== null && (
            <>
              {" · "}
              {tx`No new failure for ${duration(quiet)}`}
            </>
          )}
          {top && (
            <>
              {" · "}
              <InLink to={{ page: "trace", env: incident.env, operationId: top.sampleOperationId }}>
                {tx("Follow a failing request")}
              </InLink>
            </>
          )}
        </p>
        {others.length > 0 && (
          <p className={styles.others}>
            {others.slice(0, 4).map((e) => {
              const state = envState(e);
              return (
                <span key={e.name} className={styles.other}>
                  <Mark state={state} iconOnly size={12} label={tx`${envLabel(e)}: ${azStateWord(state)}`} />
                  {envLabel(e)}
                </span>
              );
            })}
            {others.length > 4 && <span className={styles.other}>{tx`+${others.length - 4} more`}</span>}
          </p>
        )}
      </div>
      <div className={styles.stripSide}>
        <span className={styles.openFor}>
          {incident.resolvedAt ? tx`Was open for ${lasted}` : tx`Open for ${lasted}`}
        </span>
        <label className={styles.lead}>
          <span>{tx("Leads")}</span>
          <Select
            value={incident.lead}
            options={leads}
            variant="chip"
            aria-label={tx("Who leads")}
            onChange={(lead) => void changeIncident(incident.id, (i) => ({ ...i, lead })).catch(() => {})}
          />
        </label>
        {incident.resolvedAt ? (
          <Button
            size="small"
            onClick={() => void changeIncident(incident.id, (i) => ({ ...i, resolvedAt: null })).catch(() => {})}
          >
            Reopen
          </Button>
        ) : (
          <Button
            size="small"
            variant={phase === "watching" ? "primary" : "secondary"}
            onClick={() => setResolving(true)}
          >
            Resolve…
          </Button>
        )}
        <Button
          size="small"
          variant="ghost"
          onClick={() =>
            askLeadAbout({
              label: tx`Incident: ${incident.title}`,
              text: [
                incident.title,
                [incident.severity, label, incident.app].filter(Boolean).join(" · "),
                tx`Started at ${at}`,
                said,
              ].join("\n"),
            })
          }
        >
          Ask the Lead about this
        </Button>
      </div>
      {resolving && <Resolve incident={incident} phase={phase} quiet={quiet} onClose={() => setResolving(false)} />}
    </header>
  );
}

function Resolve({
  incident,
  phase,
  quiet,
  onClose,
}: {
  incident: Incident;
  phase: IncidentPhase;
  quiet: number | null;
  onClose: () => void;
}) {
  const tx = useTx();
  const open = (incident.actions ?? []).filter((a) => !a.doneAt);
  const holds = (incident.holds ?? []).filter((h) => !h.releasedAt);
  const calm = phase === "watching" && quiet !== null && quiet >= CALM_MS;
  const checks: { ok: boolean; text: string }[] = [
    {
      ok: calm,
      text: calm
        ? tx("No new failure for 10 minutes")
        : quiet !== null
          ? tx`No new failure for ${duration(quiet)} of 10 minutes`
          : tx("Requests still fail, or none were read"),
    },
    {
      ok: open.length === 0,
      text:
        open.length === 0 ? tx("Every action is done") : tx`${open.length} actions not done: the write-up lists them`,
    },
    {
      ok: holds.length === 0,
      text: holds.length === 0 ? tx("Nothing is held") : tx`${holds.length} holds are released when it is resolved`,
    },
  ];
  const ready = checks.every((k) => k.ok);
  const resolve = () => {
    const at = iso(Date.now());
    onClose();
    void changeIncident(incident.id, (i) => ({
      ...i,
      resolvedAt: at,
      holds: (i.holds ?? []).map((h) => (h.releasedAt ? h : { ...h, releasedAt: at })),
    })).catch(() => {});
  };
  return (
    <Dialog
      open
      title={tx("Resolve the incident?")}
      width={480}
      onClose={onClose}
      buttons={[
        { label: "Cancel", role: "cancel" },
        { label: ready ? "Resolve" : "Resolve Anyway", role: "default", onClick: resolve },
      ]}
    >
      <ul className={styles.checks}>
        {checks.map((k) => (
          <li key={k.text}>
            <Mark state={k.ok ? "healthy" : "notYet"} iconOnly size={12} />
            <span>{k.text}</span>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}

// The chart

function Chart({
  bars,
  events,
  bin,
  busy,
}: {
  bars: readonly Bar[];
  events: readonly TimelineEvent[];
  bin: number;
  busy: boolean;
}) {
  const tx = useTx();
  const [table, setTable] = usePageValue("incident:table", false);
  const [shown, setShown] = useState(PAGE_ROWS);
  const pins = useMemo(() => eventsByBar(events, bars), [events, bars]);
  const peak = Math.max(1, ...bars.map((b) => b.failed));
  const total = bars.reduce((n, b) => n + b.failed, 0);
  const label = tx`Failed requests, ${bin} min a bar: ${total} in all, at most ${peak} in one bar. The events are listed below.`;
  const every = Math.max(1, Math.ceil(bars.length / 5));
  return (
    <div className={styles.chartBox}>
      <div className={styles.chartTools}>
        <span className={sections.panelSub}>{tx`Failed requests (500 or more) · ${bin} min a bar`}</span>
        <span className={styles.grow} />
        {busy && <Spinner size={12} />}
        <Button size="small" variant="ghost" aria-pressed={table} onClick={() => setTable(!table)}>
          {table ? tx("Chart") : tx("Table")}
        </Button>
      </div>
      {table ? (
        <div className={sections.tableScroll}>
          <table className={sections.table}>
            <thead>
              <tr>
                <th>{tx("Time")}</th>
                <th className={sections.number}>{tx("5xx")}</th>
                <th className={sections.number}>{tx("Requests")}</th>
                <th className={sections.number}>{tx("Rate")}</th>
                <th>{tx("What happened")}</th>
              </tr>
            </thead>
            <tbody>
              {bars
                .map((b, i) => ({ b, i }))
                .reverse()
                .slice(0, shown)
                .map(({ b, i }) => {
                  const here = pins.get(i) ?? [];
                  return (
                    <tr key={b.t}>
                      <td>{b.partial ? tx`${clock(b.t)} so far` : clock(b.t)}</td>
                      <td className={sections.number}>{count(b.failed)}</td>
                      <td className={sections.number}>{count(b.requests)}</td>
                      <td className={sections.number}>{b.requests ? percent(b.failed / b.requests) : "–"}</td>
                      <td className={styles.cellText}>
                        {here
                          .slice(0, 3)
                          .map((e) => e.title)
                          .join("; ")}
                        {here.length > 3 ? tx` +${here.length - 3} more` : ""}
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
          {bars.length > shown && (
            <Button size="small" variant="ghost" onClick={() => setShown(shown + PAGE_ROWS)}>
              {showMore(Math.min(PAGE_ROWS, bars.length - shown))}
            </Button>
          )}
        </div>
      ) : (
        <div className={styles.chart} role="img" aria-label={label}>
          <div className={styles.yAxis} aria-hidden="true">
            <span>{compact(peak)}</span>
            <span>0</span>
          </div>
          <div className={styles.plot}>
            <div className={styles.pins} aria-hidden="true">
              {bars.map((b, i) => {
                const here = pins.get(i);
                if (!here) return <span key={b.t} className={styles.pinSlot} />;
                const tip = [
                  clock(b.t),
                  ...here.slice(0, 5).map((e) => e.title),
                  ...(here.length > 5 ? [txNow`+${here.length - 5} more`] : []),
                ].join("\n");
                const worst = here.some((e) => e.state === "failing") ? "failing" : "other";
                return (
                  <span key={b.t} className={styles.pinSlot} {...tooltipAttrs(tip, undefined, true)}>
                    <span className={clsx(styles.pin, worst === "failing" && styles.pinBad)}>
                      {here.length > 1 ? compact(here.length) : ""}
                    </span>
                  </span>
                );
              })}
            </div>
            <div className={styles.bars}>
              {bars.map((b) => (
                <span
                  key={b.t}
                  className={styles.barSlot}
                  {...tooltipAttrs(txNow`${clock(b.t)}: ${b.failed} of ${b.requests} requests failed`, undefined, true)}
                >
                  <span
                    className={clsx(styles.bar, b.partial && styles.barPartial)}
                    style={{ height: `${b.failed > 0 ? Math.max(4, (b.failed / peak) * 100) : 0}%` }}
                  />
                </span>
              ))}
            </div>
            <div className={styles.xAxis} aria-hidden="true">
              {bars.map((b, i) => (
                <span key={b.t} className={styles.xSlot}>
                  {i === bars.length - 1 ? tx("now") : i % every === 0 && bars.length - i > every / 2 ? clock(b.t) : ""}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// The timeline

const KIND_NAMES: Readonly<Record<TimelineKind, string>> = {
  alert: "Alerts",
  deploy: "Revisions",
  run: "Runs",
  config: "Configuration",
  change: "Activity log",
  note: "Notes",
  action: "Actions",
  hold: "Holds",
  incident: "Incident",
};

const kindName = (kind: TimelineKind) => txNow(KIND_NAMES[kind]);

function Timeline({ incident, events, span }: { incident: Incident; events: readonly TimelineEvent[]; span: Span }) {
  const tx = useTx();
  const [find, setFind] = usePageValue(`incident:${incident.id}:find`, "");
  const [off, setOff] = usePageValue<readonly TimelineKind[]>(`incident:${incident.id}:off`, []);
  const [shown, setShown] = useState(100);
  const counts = kindCounts(events);
  const needle = find.trim().toLowerCase();
  const picked = events.filter(
    (e) =>
      !off.includes(e.kind) &&
      (!needle || e.title.toLowerCase().includes(needle) || (e.detail ?? "").toLowerCase().includes(needle)),
  );
  // Newest first, as an incident is read.
  const rows = timelineRows(picked).reverse();
  const toggle = (kind: TimelineKind) => setOff(off.includes(kind) ? off.filter((k) => k !== kind) : [...off, kind]);
  return (
    <div className={styles.timeline}>
      <div className={styles.filters}>
        <div className={styles.kinds} role="group" aria-label={tx("Show events of")}>
          {TIMELINE_KINDS.filter((k) => counts.has(k)).map((k) => (
            <button
              key={k}
              type="button"
              className={styles.kind}
              aria-pressed={!off.includes(k)}
              onClick={() => toggle(k)}
            >
              {kindName(k)} <span className={styles.kindCount}>{compact(counts.get(k) ?? 0)}</span>
            </button>
          ))}
        </div>
        {events.length > 20 && (
          <SearchField
            className={styles.find}
            value={find}
            onChange={setFind}
            placeholder={tx("Filter the timeline")}
            aria-label={tx("Filter the timeline")}
          />
        )}
      </div>
      {rows.length === 0 ? (
        <p className={sections.empty}>
          {events.length ? tx("No event matches the filter.") : tx`Nothing recorded since ${clock(span.from)}.`}
        </p>
      ) : (
        <ol className={styles.events}>
          {rows.slice(0, shown).map((row) => (
            <TimelineItem key={row.kind === "one" ? row.event.key : row.key} row={row} />
          ))}
        </ol>
      )}
      {rows.length > shown && (
        <Button size="small" variant="ghost" onClick={() => setShown(shown + 100)}>
          {showMore(Math.min(100, rows.length - shown))}
        </Button>
      )}
    </div>
  );
}

function EventMark({ event }: { event: TimelineEvent }) {
  if ((event.kind === "note" || event.kind === "action" || event.kind === "hold") && isOwner(event.who))
    return <RoleFace role={event.who} size={16} />;
  return <Mark state={event.state} iconOnly size={12} label={kindName(event.kind)} />;
}

function EventLink({ event }: { event: TimelineEvent }) {
  const tx = useTx();
  if (event.run !== null)
    return (
      <InLink onOpen={() => void showRun(event.run!)} opens={tx("Opens the run in Pipelines")}>
        {tx("Run")}
      </InLink>
    );
  if (event.to) return <InLink to={event.to}>{tx("Open")}</InLink>;
  return null;
}

function TimelineItem({ row }: { row: TimelineRow }) {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(PAGE_ROWS);
  if (row.kind === "one") {
    const e = row.event;
    return (
      <li className={styles.event}>
        <time className={styles.when} dateTime={new Date(e.at).toISOString()}>
          {clockOrDay(e.at)}
        </time>
        <EventMark event={e} />
        <span className={styles.eventText}>
          <span className={styles.eventTitle} {...tooltipAttrs(e.title, undefined, true)}>
            {e.title}
          </span>
          {e.detail && (
            <span className={styles.eventDetail} {...tooltipAttrs(e.detail, undefined, true)}>
              {e.detail}
            </span>
          )}
        </span>
        <EventLink event={e} />
      </li>
    );
  }
  const n = row.events.length;
  const kind = kindName(row.of);
  const from = clock(row.from);
  const to = clock(row.to);
  return (
    <li className={styles.eventGroup}>
      <button type="button" className={styles.groupHead} aria-expanded={open} onClick={() => setOpen(!open)}>
        <time className={styles.when} dateTime={new Date(row.from).toISOString()}>
          {clockOrDay(row.from)}
        </time>
        <Icon name={open ? "chevron-down" : "chevron-right"} size={12} />
        <span className={styles.eventTitle}>{tx`${n} events: ${kind}, ${from} to ${to}`}</span>
      </button>
      {open && (
        <ol className={styles.events}>
          {row.events
            .slice()
            .reverse()
            .slice(0, shown)
            .map((e) => (
              <TimelineItem key={e.key} row={{ kind: "one", event: e }} />
            ))}
          {n > shown && (
            <li>
              <Button size="small" variant="ghost" onClick={() => setShown(shown + PAGE_ROWS)}>
                {showMore(Math.min(PAGE_ROWS, n - shown))}
              </Button>
            </li>
          )}
        </ol>
      )}
    </li>
  );
}

// Actions, holds and the log

const ownerOptions = (tx: typeof txNow): SelectOption[] =>
  OWNERS.map((o) => ({ value: o, label: ownerName(o, tx), verbatim: true }));

/** Enter in a one-line field adds what it holds. */
/** Holds `text` (deploys to `env`, or anything) in the incident, from now. */
function addHold(id: string, text: string, env: string | null) {
  const now = Date.now();
  void changeIncident(id, (i) => ({
    ...i,
    holds: [
      ...(i.holds ?? []),
      { id: newEntryId(now), what: text, env, by: "person", since: iso(now), releasedAt: null },
    ],
  })).catch(() => {});
}

const onEnter = (e: KeyboardEvent<HTMLInputElement>, run: () => void) => {
  if (e.key === "Enter" && !e.nativeEvent.isComposing) {
    e.preventDefault();
    run();
  }
};

function Actions({ incident }: { incident: Incident }) {
  const tx = useTx();
  const [title, setTitle] = useState("");
  const [owner, setOwner] = useState<string>("person");
  const [shown, setShown] = useState(PAGE_ROWS);
  const ordered = [...(incident.actions ?? [])].sort(
    (a, b) => Number(!!a.doneAt) - Number(!!b.doneAt) || a.createdAt.localeCompare(b.createdAt),
  );
  const open = (incident.actions ?? []).filter((a) => !a.doneAt).length;
  const done = (incident.actions?.length ?? 0) - open;
  const add = () => {
    const text = title.trim();
    if (!text) return;
    const now = Date.now();
    setTitle("");
    void changeIncident(incident.id, (i) => ({
      ...i,
      actions: [
        ...(i.actions ?? []),
        { id: newEntryId(now), title: text, detail: null, owner, createdAt: iso(now), doneAt: null },
      ],
    })).catch(() => {});
  };
  const patch = (id: string, change: Partial<IncidentAction>) =>
    void changeIncident(incident.id, (i) => ({
      ...i,
      actions: (i.actions ?? []).map((a) => (a.id === id ? { ...a, ...change } : a)),
    })).catch(() => {});
  return (
    <Card title={tx("Actions")} sub={tx`${open} open · ${done} done`}>
      {ordered.length === 0 && (
        <p className={sections.empty}>{tx("No action yet. Add what needs doing and who does it.")}</p>
      )}
      <ul className={styles.list}>
        {ordered.slice(0, shown).map((a) => {
          const name = a.title;
          const who = ownerName(a.owner, tx);
          return (
            <li key={a.id} className={clsx(styles.item, a.doneAt && styles.itemDone)}>
              <Mark state={a.doneAt ? "healthy" : a.owner === "person" ? "waits" : "notYet"} iconOnly size={12} />
              <span className={styles.itemText}>
                <span className={styles.itemTitle} {...tooltipAttrs(a.title, undefined, true)}>
                  {a.title}
                </span>
                <span className={styles.itemDetail}>
                  {a.doneAt ? tx`Done at ${clock(msOf(a.doneAt) ?? 0)}` : tx`Added at ${clock(msOf(a.createdAt) ?? 0)}`}
                </span>
              </span>
              <Select
                value={a.owner}
                options={ownerOptions(tx)}
                variant="chip"
                aria-label={tx`Who does ${name}`}
                onChange={(next) => patch(a.id, { owner: next })}
              />
              {!a.doneAt && a.owner !== "person" && (
                <Button
                  size="small"
                  variant="ghost"
                  onClick={() =>
                    askLeadAbout({
                      label: tx`Action of the incident: ${incident.title}`,
                      text: tx`Please hand this to the ${who}: ${name}`,
                    })
                  }
                >
                  Ask the Lead to Hand It On
                </Button>
              )}
              <Button size="small" onClick={() => patch(a.id, { doneAt: a.doneAt ? null : iso(Date.now()) })}>
                {a.doneAt ? tx("Not Done") : tx("Mark Done")}
              </Button>
            </li>
          );
        })}
      </ul>
      {ordered.length > shown && (
        <Button size="small" variant="ghost" onClick={() => setShown(shown + PAGE_ROWS)}>
          {showMore(Math.min(PAGE_ROWS, ordered.length - shown))}
        </Button>
      )}
      <div className={styles.addRow}>
        <Input
          className={styles.addInput}
          value={title}
          placeholder={tx("What needs doing")}
          aria-label={tx("New action")}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => onEnter(e, add)}
        />
        <Select value={owner} options={ownerOptions(tx)} aria-label={tx("Who does it")} onChange={setOwner} />
        <Button size="small" icon="plus" disabled={!title.trim()} onClick={add}>
          Add
        </Button>
      </div>
    </Card>
  );
}

function Holds({ incident }: { incident: Incident }) {
  const tx = useTx();
  const envs = useAzure((s) => s.config?.environments ?? NONE);
  const [what, setWhat] = useState("");
  const [env, setEnv] = useState<string>("");
  const prod = envs.find((e) => e.prod);
  const held = (incident.holds ?? []).filter((h) => !h.releasedAt);
  const prodHeld = prod && held.some((h) => h.env === prod.name);
  const hold = (text: string, holdEnv: string | null) => addHold(incident.id, text, holdEnv);
  const add = () => {
    const text = what.trim();
    if (!text) return;
    setWhat("");
    hold(text, env || null);
  };
  const toggle = (id: string, release: boolean) =>
    void changeIncident(incident.id, (i) => ({
      ...i,
      holds: (i.holds ?? []).map((h) =>
        h.id === id
          ? { ...h, releasedAt: release ? iso(Date.now()) : null, since: release ? h.since : iso(Date.now()) }
          : h,
      ),
    })).catch(() => {});
  const envOptions: SelectOption[] = [
    { value: "", label: tx("Any environment") },
    ...envs.map((e) => ({ value: e.name, label: envLabel(e), verbatim: true })),
  ];
  const ordered = [...(incident.holds ?? [])].sort((a, b) => Number(!!a.releasedAt) - Number(!!b.releasedAt));
  return (
    <Card
      title={tx("Holds")}
      sub={held.length ? tx`${held.length} held` : tx("Nothing held")}
      actions={
        prod && !prodHeld && !incident.resolvedAt ? (
          <Button size="small" icon="lock" onClick={() => hold(txNow`Deploys to ${envLabel(prod)}`, prod.name)}>
            {tx`Hold Deploys to ${envLabel(prod)}`}
          </Button>
        ) : undefined
      }
      foot={tx(
        "Held by the factory while the incident is open: each is a wait on the board. Azure DevOps settings stay as they are.",
      )}
    >
      <ul className={styles.list}>
        {ordered.map((h) => {
          const where = h.env ? (envs.find((e) => e.name === h.env) ?? null) : null;
          const by = ownerName(h.by, tx);
          return (
            <li key={h.id} className={clsx(styles.item, h.releasedAt && styles.itemDone)}>
              <Icon name={h.releasedAt ? "unlock" : "lock"} size={14} />
              <span className={styles.itemText}>
                <span className={styles.itemTitle} {...tooltipAttrs(h.what, undefined, true)}>
                  {h.what}
                  {where ? ` · ${envLabel(where)}` : ""}
                </span>
                <span className={styles.itemDetail}>
                  {h.releasedAt
                    ? tx`Released at ${clock(msOf(h.releasedAt) ?? 0)}`
                    : tx`Held by ${by} since ${clock(msOf(h.since) ?? 0)}`}
                </span>
              </span>
              <Button size="small" aria-pressed={!h.releasedAt} onClick={() => toggle(h.id, !h.releasedAt)}>
                {h.releasedAt ? tx("Hold Again") : tx("Release Hold")}
              </Button>
            </li>
          );
        })}
      </ul>
      <div className={styles.addRow}>
        <Input
          className={styles.addInput}
          value={what}
          placeholder={tx("What to hold, such as deploys to prod")}
          aria-label={tx("New hold")}
          onChange={(e) => setWhat(e.target.value)}
          onKeyDown={(e) => onEnter(e, add)}
        />
        <Select value={env} options={envOptions} aria-label={tx("Environment it holds")} onChange={setEnv} />
        <Button size="small" icon="lock" disabled={!what.trim()} onClick={add}>
          Add Hold
        </Button>
      </div>
    </Card>
  );
}

function Log({ incident }: { incident: Incident }) {
  const tx = useTx();
  const [text, setText] = useState("");
  const [shown, setShown] = useState(PAGE_ROWS);
  const notes = incident.notes ?? [];
  const add = () => {
    const note = text.trim();
    if (!note) return;
    const now = Date.now();
    setText("");
    void changeIncident(incident.id, (i) => ({
      ...i,
      notes: [...(i.notes ?? []), { id: newEntryId(now), at: iso(now), who: "person", text: note }],
    })).catch(() => {});
  };
  const earlier = Math.max(0, notes.length - shown);
  return (
    <Card title={tx("Log")} sub={tx`${notes.length} entries · they go into the write-up`}>
      {earlier > 0 && (
        <Button size="small" variant="ghost" onClick={() => setShown(shown + PAGE_ROWS)}>
          {tx`Show ${Math.min(PAGE_ROWS, earlier)} earlier`}
        </Button>
      )}
      {notes.length === 0 && <p className={sections.empty}>{tx("Nothing written yet.")}</p>}
      <ol className={styles.list}>
        {notes.slice(earlier).map((n) => (
          <li key={n.id} className={styles.note}>
            {isOwner(n.who) && <RoleFace role={n.who} size={16} />}
            <time className={styles.when} dateTime={n.at}>
              {clock(msOf(n.at) ?? 0)}
            </time>
            <span className={styles.noteText}>{n.text}</span>
          </li>
        ))}
      </ol>
      <div className={styles.addRow}>
        <Input
          className={styles.addInput}
          value={text}
          placeholder={tx("What you saw or did")}
          aria-label={tx("New log entry")}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => onEnter(e, add)}
        />
        <Button size="small" icon="plus" disabled={!text.trim()} onClick={add}>
          Add
        </Button>
      </div>
    </Card>
  );
}

// The write-up

function WriteUp({
  incident,
  events,
  envLabel: label,
  impact,
}: {
  incident: Incident;
  events: readonly TimelineEvent[];
  envLabel: string;
  impact: ReturnType<typeof impactOf> | null;
}) {
  const tx = useTx();
  const [busy, setBusy] = useState(false);
  const [written, setWritten] = useState<{ path: string; markdown: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const write = async () => {
    setBusy(true);
    setError(null);
    try {
      const now = Date.now();
      const markdown = renderWriteUp(incident, events, {
        envLabel: label,
        now,
        stamp: stampLocal,
        zone: zoneOf(now),
        impact,
      });
      const path = await api.writeUp(incident.id, markdown);
      setWritten({ path, markdown });
      await editorService().openFile(path, { focus: true });
    } catch (e) {
      setError(readError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card
      title={tx("Write-up")}
      sub={tx("Markdown, from the timeline, the actions, the holds and the log")}
      foot={tx("Kept beside the incident in .openidea/incidents. Writing it again replaces the file.")}
    >
      <div className={styles.addRow}>
        <Button size="small" variant="primary" icon="file-text" disabled={busy} onClick={() => void write()}>
          {written ? tx("Write It Again and Open") : tx("Write It Up and Open")}
        </Button>
        {written && (
          <Button
            size="small"
            variant="ghost"
            onClick={() =>
              askLeadAbout({
                label: tx`Write-up of ${incident.title}`,
                text: `${tx`Improve this write-up in ${written.path}: say what caused it and what follows.`}\n\n${written.markdown.slice(0, 6000)}`,
              })
            }
          >
            Ask the Lead to Improve It
          </Button>
        )}
        {busy && <Spinner size={12} />}
      </div>
      {written && <p className={styles.path}>{written.path}</p>}
      {error && <p className={sections.stale}>{tx`It could not be written: ${error}`}</p>}
    </Card>
  );
}

// Every incident

const SEVERITIES = ["Sev0", "Sev1", "Sev2", "Sev3", "Sev4"];

function IncidentList() {
  const tx = useTx();
  const list = useIncidents((s) => s.list);
  const total = useIncidents((s) => s.total);
  const read = useIncidents((s) => s.read);
  const error = useIncidents((s) => s.error);
  const envs = useAzure((s) => s.config?.environments ?? NONE);
  const [find, setFind] = usePageValue("incidents:find", "");
  const [shown, setShown] = useState(30);
  const [title, setTitle] = useState("");
  const [env, setEnv] = useState(envs.find((e) => !e.prod)?.name ?? envs[0]?.name ?? "");
  const [severity, setSeverity] = useState("Sev3");
  const [starting, setStarting] = useState(false);
  const needle = find.trim().toLowerCase();
  const matching = list
    .filter((i) => !needle || i.title.toLowerCase().includes(needle) || i.env.toLowerCase().includes(needle))
    .sort((a, b) => Number(!!a.resolvedAt) - Number(!!b.resolvedAt));
  const start = async () => {
    if (!title.trim() || !env) return;
    setStarting(true);
    await startIncident({ title: title.trim(), env, severity });
    setStarting(false);
  };
  const label = (name: string) => {
    const found = envs.find((e) => e.name === name);
    return found ? envLabel(found) : name;
  };
  return (
    <section className={styles.page} aria-label={tx("Incidents")}>
      <header className={sections.head}>
        <div className={sections.headText}>
          <h1 className={sections.title}>{tx("Incidents")}</h1>
          <span className={sections.sub}>
            {total > list.length ? tx`The newest ${list.length} of ${total}` : tx`${total} in this project`}
          </span>
        </div>
      </header>
      {error && <p className={sections.stale}>{error}</p>}
      <Card title={tx("Start an incident")} sub={tx("Usually from a firing alert, in Alerts")}>
        <div className={styles.addRow}>
          <Input
            className={styles.addInput}
            value={title}
            placeholder={tx("What is broken")}
            aria-label={tx("What is broken")}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => onEnter(e, () => void start())}
          />
          <Select
            value={env}
            options={envs.map((e) => ({ value: e.name, label: envLabel(e), verbatim: true }))}
            aria-label={tx("Environment")}
            onChange={setEnv}
          />
          <Select
            value={severity}
            options={SEVERITIES.map((s) => ({ value: s, label: s, verbatim: true }))}
            aria-label={tx("Severity")}
            onChange={setSeverity}
          />
          <Button
            size="small"
            variant="primary"
            disabled={!title.trim() || !env || starting}
            onClick={() => void start()}
          >
            Start
          </Button>
        </div>
      </Card>
      <Card
        title={tx("Every incident")}
        actions={
          list.length > 20 ? (
            <SearchField
              value={find}
              onChange={setFind}
              placeholder={tx("Filter incidents")}
              aria-label={tx("Filter incidents")}
            />
          ) : undefined
        }
      >
        {!read ? (
          <p className={sections.state} role="status">
            <Spinner size={12} /> {tx("Reading the incidents…")}
          </p>
        ) : matching.length === 0 ? (
          <p className={sections.empty}>
            {list.length ? tx("No incident matches the filter.") : tx("No incident yet.")}
          </p>
        ) : (
          <div className={sections.rows}>
            {matching.slice(0, shown).map((i) => {
              const started = msOf(i.startedAt) ?? 0;
              const ended = msOf(i.resolvedAt);
              return (
                <button
                  key={i.id}
                  type="button"
                  className={sections.row}
                  onClick={() => go({ page: "incident", id: i.id })}
                >
                  <span className={sections.rowMark}>
                    <Mark state={ended ? "healthy" : "failing"} iconOnly size={12} />
                  </span>
                  <span className={sections.rowText}>
                    <span className={sections.rowTitle}>{i.title}</span>
                    <span className={sections.rowDetail}>
                      {[i.severity, label(i.env), clockOrDay(started)].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  <span className={sections.rowEnd}>
                    {ended ? tx`Resolved after ${duration(ended - started)}` : tx("Open")}
                  </span>
                </button>
              );
            })}
          </div>
        )}
        {matching.length > shown && (
          <Button size="small" variant="ghost" onClick={() => setShown(shown + 30)}>
            {showMore(Math.min(30, matching.length - shown))}
          </Button>
        )}
      </Card>
    </section>
  );
}
