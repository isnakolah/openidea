/** Flows at the top of the Endpoints window: what each did last, what Claude is building, and how to start one. */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import clsx from "clsx";
import { tx } from "@/platform/i18n";
import { executeAction } from "@/platform/actions";
import { isImeKey } from "@/platform/ime";
import { Button, Icon, IconButton, Input, Menu, Spinner, T, Tree, type MenuItem } from "@/ui";
import { maybeAgentsService, maybeBrowserTraffic, useWebRunConfigs } from "@/workbench/contributions";
import { confirm } from "@/workbench/messages";
import { useEndpoints } from "../../endpointsWindow/store";
import { goneSteps, routeName } from "../cover";
import { failed, buildAll, buildGroup, createFromRecording, describeFlow, newFlow } from "../create";
import { removeFile } from "../files";
import { parseFlow } from "../flowFile";
import { groupOf } from "../needs";
import { openFlow, openReview, openSaveTest, showRuns } from "../open";
import { currentCoverage, entries, loadApi, useApi, webConfig, type ApiFile } from "../project";
import { usePlans } from "../plans";
import { discard, keep, setBuilding, toReview, useProposals, type Proposal } from "../proposals";
import {
  forgetRecording,
  isCall,
  isPicked,
  recordedFlow,
  requestKey,
  startRecording,
  stopRecording,
  useRecording,
} from "../recording";
import { lastResult, stopRun, useRuns } from "../runs";
import { runAllFlows, runFlow, stopAllFlows } from "../send";
import { askFlow, askGroup, FLOWS_PLACE } from "./asking";
import { Answers, Method, parts, runAsked, showAskMenu } from "./Parts";
import { PlanCard } from "./PlanCard";
import styles from "./Panel.module.css";

type Row =
  | { kind: "flow"; key: string; title: string; file: ApiFile }
  | { kind: "proposal"; key: string; title: string; proposal: Proposal }
  | { kind: "waiting"; key: string; title: string };

const stepCount = (count: number) => (count === 1 ? tx("1 step") : tx`${count} steps`);

function FlowRow({ file }: { file: ApiFile }) {
  const last = useRuns((s) => lastResult(s.flows, file));
  const live = useRuns((s) => s.runs.find((r) => !r.done && r.info.file === file.path && r.info.only === null) ?? null);
  const rows = useEndpoints((s) => s.endpoints);
  const gone = useMemo(
    () =>
      rows.length
        ? goneSteps(
            file.flow,
            rows.map((e) => e.entry),
          ).length
        : 0,
    [file.flow, rows],
  );
  const count = file.flow.steps.length;
  const [text, icon, tone] = live
    ? [live.current === null ? tx("running") : tx`step ${live.current + 1}`, "spinner", undefined]
    : gone
      ? [tx("route changed"), "warning", undefined]
      : !last
        ? [stepCount(count), "api-uncovered", undefined]
        : last.passed
          ? [stepCount(count), "check", parts.ok]
          : [tx`failed at step ${last.failedAt ?? 1}`, "test-failed", undefined];
  return (
    <span className={styles.row} title={file.rel}>
      <Icon name="api-flow" size={16} className={styles.mark} />
      <span className={styles.name}>{file.title}</span>
      <span className={styles.right}>{text}</span>
      {icon === "spinner" ? <Spinner size={14} /> : <Icon name={icon} size={16} className={tone ?? styles.mark} />}
    </span>
  );
}

function ProposalRow({ proposal: p }: { proposal: Proposal }) {
  const live = useRuns((s) => s.runs.find((r) => !r.done && r.info.file === p.path) ?? null);
  const total = parseFlow(p.text).steps.length;
  const [text, icon, tone] =
    p.state === "proving"
      ? [live?.current == null ? tx("trying it") : tx`trying step ${live.current + 1}`, "spinner", undefined]
      : p.state === "fixing"
        ? [tx`being fixed, try ${p.tries + 1}`, "spinner", undefined]
        : p.state === "bug"
          ? [tx("possible bug in your API"), "warning", undefined]
          : p.state === "help"
            ? [tx("needs your help"), "warning", undefined]
            : [tx`${total} of ${total} pass`, "check", parts.ok];
  return (
    <span className={styles.row} title={p.summary || p.rel}>
      <Icon name="api-flow" size={16} className={styles.mark} />
      <span className={styles.name}>{p.title}</span>
      <span className={styles.right}>{text}</span>
      {icon === "spinner" ? <Spinner size={14} /> : <Icon name={icon} size={16} className={tone ?? styles.mark} />}
    </span>
  );
}

function Describe({ autoFocus }: { autoFocus?: boolean }) {
  const [text, setText] = useState("");
  const ask = () => {
    if (!text.trim()) return;
    void describeFlow(text.trim());
    setText("");
  };
  return (
    <div className={styles.describe}>
      <Icon name="agent-claude" size={16} />
      <Input
        variant="bare"
        autoFocus={autoFocus}
        value={text}
        placeholder="Describe a flow…"
        aria-label="Describe a flow…"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e: KeyboardEvent) => {
          if (e.key === "Enter" && !isImeKey(e.nativeEvent)) ask();
        }}
      />
      <IconButton icon="send" size="small" title="Send" disabled={!text.trim()} onClick={ask} />
    </div>
  );
}

const RecordButton = () =>
  maybeBrowserTraffic() ? (
    <Button icon="api-record" onClick={() => record()}>
      Record in Browser
    </Button>
  ) : null;

/** The page that calls this API: the project's running frontend, else what the API itself serves. */
function appUrl(): string | null {
  const api = webConfig();
  const app = useWebRunConfigs.getState().configs.find((c) => c.running && c.id !== api?.id);
  return app?.url ?? (api?.running ? api.url : useApi.getState().address);
}

/** Starts recording and shows the app in the built-in browser. */
export function record(): void {
  startRecording();
  const url = appUrl();
  // Without an address the browser opens at its address field.
  void executeAction("browser.openUrl", url ? { url } : undefined);
}

/** Groups without a flow, largest first. */
function openGroups(): { name: string; list: ReturnType<typeof entries> }[] {
  const { byRoute } = currentCoverage();
  const groups = new Map<string, ReturnType<typeof entries>>();
  for (const e of entries())
    if (!byRoute.has(routeName(e))) groups.set(groupOf(e), [...(groups.get(groupOf(e)) ?? []), e]);
  return [...groups].map(([name, list]) => ({ name, list })).toSorted((a, b) => b.list.length - a.list.length);
}

function NoFlows() {
  const rows = useEndpoints((s) => s.endpoints);
  const groups = useMemo(() => (rows.length ? openGroups() : []), [rows]);
  const [all, setAll] = useState(false);
  const claude = !!maybeAgentsService();
  const shown = all ? groups : groups.slice(0, 3);
  return (
    <div className={styles.offer}>
      <div className={styles.offerText}>
        {claude
          ? tx("Claude can build them from your code and try each one on your running API.")
          : tx("A flow is a list of requests that runs as a test. Start from an endpoint or an empty one.")}
      </div>
      {claude && <Describe />}
      {shown.map((g) => (
        <div key={g.name} className={styles.offerRow}>
          <Icon name="api-flow" size={16} className={styles.mark} />
          <span className={styles.name}>{g.name}</span>
          <span className={styles.right}>
            {g.list.length === 1 ? tx("1 endpoint") : tx`${g.list.length} endpoints`}
          </span>
          {claude && (
            <Button size="small" onClick={() => void buildGroup(g.name, g.list)}>
              Build
            </Button>
          )}
        </div>
      ))}
      {groups.length > shown.length && (
        <div>
          <Button size="small" variant="ghost" onClick={() => setAll(true)}>
            {tx`Show ${groups.length - shown.length} More`}
          </Button>
        </div>
      )}
      <div className={styles.buttons}>
        {claude && groups.length > 0 && (
          <Button icon="agent-claude" onClick={() => void buildAll(groups.map((g) => g.name))}>
            Build All
          </Button>
        )}
        <RecordButton />
        {claude && groups.length > 0 && (
          <Button variant="ghost" onClick={() => runAsked(askGroup(), 0)}>
            What Should I Test First?
          </Button>
        )}
        {!claude && (
          <Button icon="plus" onClick={() => void newFlow().catch(failed(tx("Cannot create the flow")))}>
            New Flow
          </Button>
        )}
      </div>
    </div>
  );
}

const clock = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;

function RecordingView() {
  const s = useRecording();
  const [now, setNow] = useState(() => Date.now());
  const [passed, setPassed] = useState<{ name: string; from: string }[]>([]);
  useEffect(() => {
    if (s.stoppedAt !== null) return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [s.stoppedAt]);
  useEffect(() => {
    let live = true;
    void recordedFlow().then((f) => live && setPassed(f.passed));
    return () => {
      live = false;
    };
  }, [s.requests, s.picked]);
  const picked = s.requests.filter((r) => isPicked(s, r)).length;
  return (
    <div className={styles.offer}>
      <div className={styles.offerRow}>
        {s.stoppedAt === null && <span className={styles.liveDot} />}
        <b className={styles.name}>{s.stoppedAt === null ? tx("Recording") : tx("Recorded")}</b>
        <span className={styles.right}>{clock((s.stoppedAt ?? now) - (s.since ?? now))}</span>
        {s.stoppedAt === null ? (
          <Button size="small" onClick={stopRecording}>
            Stop
          </Button>
        ) : (
          <IconButton icon="close" size="small" title="Discard" onClick={forgetRecording} />
        )}
      </div>
      {!s.requests.length && (
        <div className={styles.offerText}>
          <T>Use your app in the built-in browser. Its calls to this API show up here.</T>
        </div>
      )}
      {s.requests.map((r) => {
        const on = isPicked(s, r);
        return (
          <button
            key={requestKey(r)}
            type="button"
            role="checkbox"
            aria-checked={on}
            className={clsx(styles.recording, !on && styles.off)}
            disabled={!isCall(r)}
            onClick={() => useRecording.setState((x) => ({ picked: { ...x.picked, [requestKey(r)]: !on } }))}
          >
            {on ? <Icon name="check" size={16} /> : <span style={{ width: 16 }} />}
            <Method method={r.method} />
            <span className={styles.name}>{new URL(r.url).pathname}</span>
            <span className={styles.right}>{r.status}</span>
          </button>
        );
      })}
      {passed.map((p) => (
        <div key={p.name} className={styles.offerText}>
          {tx`A value from “${p.from}” is used again, so it is passed on:`}{" "}
          <span className={parts.value}>{p.name}</span>
        </div>
      ))}
      {picked > 0 && (
        <div>
          <Button variant="primary" onClick={() => void createFromRecording()}>
            {picked === 1 ? "Create Flow from 1 Request" : tx`Create Flow from ${picked} Requests`}
          </Button>
        </div>
      )}
    </div>
  );
}

async function remove(file: ApiFile) {
  const sure = await confirm({
    title: tx`Delete “${file.title}”?`,
    message: tx`${file.rel} is deleted. Local History keeps a copy.`,
    ok: "Delete",
  });
  if (!sure) return;
  await removeFile(file.path).catch(failed(tx("Cannot delete the flow")));
  await loadApi();
}

export function flowMenu(file: ApiFile): MenuItem[] {
  return [
    {
      id: "run",
      label: "Run",
      icon: "run",
      run: () => void runFlow(file.path).catch(failed(tx("Cannot run the flow"))),
    },
    {
      id: "results",
      label: "Show Last Run",
      icon: "toolwindow-run",
      run: () => showRuns(useRuns.getState().runs.find((r) => r.info.file === file.path)?.info.id ?? null, true),
    },
    { kind: "separator" },
    { id: "open", label: "Open", icon: "api-flow", run: () => openFlow(file.path) },
    { id: "source", label: "Open Source", icon: "file-http", run: () => openFlow(file.path, { view: "source" }) },
    { id: "test", label: "Save as Test…", icon: "test-pending", run: () => openSaveTest(file.path) },
    { kind: "separator" },
    { id: "delete", label: "Delete…", run: () => void remove(file) },
  ];
}

export function FlowsSection({ query }: { query: string }) {
  const flows = useApi((s) => s.flows);
  const loaded = useApi((s) => s.loaded);
  const { list, building } = useProposals();
  const plans = usePlans((s) => s.list);
  const results = useRuns((s) => s.flows);
  const recording = useRecording((s) => s.since !== null);
  const [open, setOpen] = useState(true);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [all, setAll] = useState(false);
  const review = toReview(list);
  const busy = building.length + (list.length - review.length);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const rows = useMemo<Row[]>(
    () =>
      [
        ...list.map((p): Row => ({ kind: "proposal", key: p.id, title: p.title, proposal: p })),
        ...building.map((b): Row => ({ kind: "waiting", key: `waiting:${b}`, title: b })),
        ...flows.map((f): Row => ({ kind: "flow", key: f.path, title: f.title, file: f })),
      ].filter((r) => {
        // A flow is found by what it calls too: "todos" finds "Complete a todo".
        const steps = r.kind === "flow" ? r.file.flow.steps.map((s) => `${s.method} ${s.url}`) : [];
        const text = [r.title, ...steps].join("\n").toLowerCase();
        return words.every((w) => text.includes(w));
      }),
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- `words` is `query`
    [list, building, flows, query],
  );
  const passing = flows.filter((f) => lastResult(results, f)?.passed).length;
  const ran = flows.some((f) => lastResult(results, f));
  const note = busy
    ? tx`Claude is building ${busy}`
    : plans.length
      ? tx("a plan to look over")
      : review.length
        ? tx`${review.length} to review`
        : !flows.length
          ? tx("none yet")
          : ran
            ? tx`${passing} of ${flows.length} pass`
            : String(flows.length);
  const running = all || flows.some((f) => useRuns.getState().sending[f.path] !== undefined);
  const runAll = async () => {
    setAll(true);
    showRuns(null);
    try {
      await runAllFlows();
    } finally {
      setAll(false);
    }
  };
  const items: MenuItem[] = [
    {
      id: "empty",
      label: "Empty Flow",
      icon: "api-flow",
      run: () => void newFlow().catch(failed(tx("Cannot create the flow"))),
    },
    ...(maybeBrowserTraffic() ? [{ id: "record", label: "Record in Browser", icon: "api-record", run: record }] : []),
    ...(maybeAgentsService()
      ? [
          {
            id: "claude",
            label: "Ask Claude to Cover the Rest",
            icon: "agent-claude",
            run: () => void buildAll(openGroups().map((g) => g.name)),
          },
        ]
      : []),
  ];
  const tree = useRef<HTMLDivElement>(null);
  return (
    <section className={styles.section} aria-label={tx("Flows")}>
      <div className={styles.head}>
        <button type="button" className={styles.toggle} aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon name={open ? "chevron-down" : "chevron-right"} size={16} className={styles.mark} />
          <span className={styles.title}>
            <T>Flows</T>
          </span>
          <span className={styles.note}>{note}</span>
        </button>
        {busy > 0 && (
          <IconButton
            icon="stop"
            size="small"
            title="Stop"
            onClick={() => {
              for (const id of new Set(list.map((p) => p.agent))) if (id) maybeAgentsService()?.interrupt?.(id);
              for (const p of list) if (p.state === "proving") stopRun(`prove:${p.path}`);
              setBuilding([]);
            }}
          />
        )}
        <IconButton
          icon="plus"
          size="small"
          title="New Flow"
          aria-haspopup="menu"
          aria-expanded={!!anchor}
          onClick={(e) => setAnchor(anchor ? null : e.currentTarget)}
        />
        {flows.length > 0 &&
          (running ? (
            <IconButton
              icon="stop"
              size="small"
              title="Stop"
              onClick={() => {
                stopAllFlows();
                for (const f of flows) stopRun(f.path);
              }}
            />
          ) : (
            <IconButton icon="run" size="small" title="Run All Flows" onClick={() => void runAll()} />
          ))}
        <Menu open={!!anchor} anchor={anchor} items={items} onClose={() => setAnchor(null)} aria-label="New Flow" />
      </div>
      {open && recording && <RecordingView />}
      {open && plans.map((p) => <PlanCard key={p.id} plan={p} />)}
      {open && rows.length > 0 && (
        <div ref={tree} className={styles.list} style={{ height: Math.min(rows.length, 8) * 24 + 8 }}>
          <Tree<Row>
            roots={rows}
            getKey={(r) => r.key}
            getLabel={(r) => r.title}
            getChildren={() => undefined}
            isExpandable={() => false}
            multiSelect={false}
            rowHeight={24}
            aria-label="Flows"
            renderNode={(r) =>
              r.kind === "flow" ? (
                <FlowRow file={r.file} />
              ) : r.kind === "proposal" ? (
                <ProposalRow proposal={r.proposal} />
              ) : (
                <span className={styles.row}>
                  <Icon name="api-flow" size={16} className={styles.mark} />
                  <span className={styles.name}>{r.title}</span>
                  <span className={styles.right}>{tx("waiting")}</span>
                  <Icon name="api-uncovered" size={16} className={styles.mark} />
                </span>
              )
            }
            onActivate={(r) =>
              r.kind === "flow" ? openFlow(r.file.path) : r.kind === "proposal" ? openReview(r.proposal.id) : undefined
            }
            onContextMenu={(r, _s, e) => r?.kind === "flow" && showAskMenu(e, askFlow(r.file), flowMenu(r.file))}
          />
        </div>
      )}
      {open && review.length > 0 && !busy && (
        <div className={styles.offer}>
          <div className={styles.buttons}>
            <Button
              size="small"
              variant="primary"
              disabled={!review.some((p) => p.state === "ready")}
              onClick={() =>
                void Promise.all(review.filter((p) => p.state === "ready").map((p) => keep(p.id))).catch(
                  failed(tx("Cannot save the flows")),
                )
              }
            >
              {review.length === 1 ? "Keep" : "Keep All"}
            </Button>
            <Button size="small" onClick={() => openReview(review[0]!.id)}>
              Review
            </Button>
            <Button size="small" onClick={() => review.forEach((p) => discard(p.id))}>
              Discard
            </Button>
          </div>
          {[...new Set(review.flatMap((p) => p.untested))].slice(0, 2).map((reason) => (
            <div key={reason} className={styles.offerText}>
              {tx`Not tested: ${reason}`}
            </div>
          ))}
        </div>
      )}
      {open && <Answers place={FLOWS_PLACE} />}
      {open && loaded && !recording && !rows.length && !query && <NoFlows />}
    </section>
  );
}
