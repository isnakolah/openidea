/** The selected endpoint under the list: send it and see everything it did, without leaving the window. */
import { useEffect, useMemo, useRef } from "react";
import { tx } from "@/platform/i18n";
import { executeAction } from "@/platform/actions";
import { formatBinding, hostBinding } from "@/platform/keymap";
import { relativePath, useProject } from "@/platform/project";
import { Button, Icon, IconButton, Spinner, T } from "@/ui";
import { editorService, maybeAgentsService, type EndpointEntry } from "@/workbench/contributions";
import { navigationTarget, type EndpointRow } from "../../endpointsWindow/model";
import { OPEN_ENDPOINT } from "../../endpoints";
import { routeName } from "../cover";
import { addToFlow, buildFlowFor, createFlowFrom, fitsIn, saveAsFlow } from "../create";
import { parseFlow } from "../flowFile";
import { shortUrl } from "../form";
import { openEveryone, openFlow, openRequest } from "../open";
import { operationOf } from "../openapi";
import { currentCoverage, useApi } from "../project";
import { rejectedFields } from "../results";
import { ownSteps, troubleOf, useRuns } from "../runs";
import { toggleReload } from "../reload";
import { changeStep, runAsEveryone, sendAs, useDrafts, useSendAs } from "../send";
import { askEndpoint } from "./asking";
import { SIGNED_OUT } from "../setup";
import { Answers, AskClaude, Host, Method, parts, ProfilePicker, Section, useStateFor } from "./Parts";
import { FirstSendNotice, SeenNote, TraceNotice } from "./Notices";
import { LoopHistory, loopResult, LoopStrip, useEditLoop } from "./EditLoop";
import { RequestForm } from "./RequestForm";
import { useDraft } from "./RequestEditor";
import { ResultView } from "./ResultView";
import { send, SendButton, TakenNotes, useSendState } from "./SendState";
import form from "./Form.module.css";
import styles from "./Panel.module.css";

export function openRow(e: EndpointRow, focus = true): void {
  const { path, line, col } = navigationTarget(e);
  void editorService().openFile(path, { selection: { line, col }, focus, preview: !focus });
}

/** Several endpoints picked: what to do with them together. */
export function PickedPanel({ entries: list }: { entries: readonly EndpointEntry[] }) {
  const profiles = useApi((s) => s.profiles);
  return (
    <div className={styles.panel}>
      <div className={styles.picked}>
        <b>{tx`${list.length} endpoints`}</b>
        <Button variant="primary" icon="api-flow" onClick={() => void createFlowFrom(list)}>
          {tx`Create Flow from ${list.length} Endpoints`}
        </Button>
        {profiles.length > 0 && (
          <Button icon="api-person" onClick={() => everyone(list)}>
            Run as Everyone
          </Button>
        )}
      </div>
    </div>
  );
}

/** Each endpoint as every profile and signed out, in a grid. */
export function everyone(list: readonly EndpointEntry[], name?: string): void {
  const title = tx`${name ?? (list.length === 1 ? routeName(list[0]!) : tx`${list.length} endpoints`)} as everyone`;
  openEveryone(title);
  void runAsEveryone(title, list);
}

function Coverage({ entry }: { entry: EndpointEntry }) {
  const flows = useApi((s) => s.flows);
  const without = useApi((s) => s.setup?.withoutFlow);
  const route = routeName(entry);
  const covering = useMemo(() => {
    const paths = currentCoverage(flows).byRoute.get(route) ?? [];
    return flows.filter((f) => paths.includes(f.path));
  }, [flows, route]);
  const fits = useMemo(() => (covering.length ? [] : fitsIn(entry, flows).slice(0, 3)), [covering, entry, flows]);
  if (covering.length)
    return (
      <Section
        icon="check"
        tone="ok"
        title={covering.length === 1 ? tx("In 1 flow") : tx`In ${covering.length} flows`}
        open={false}
      >
        {covering.map((f) => (
          <button key={f.path} type="button" className={styles.recording} onClick={() => openFlow(f.path)}>
            <Icon name="api-flow" size={16} className={styles.mark} />
            <span className={styles.name}>{f.title}</span>
          </button>
        ))}
      </Section>
    );
  if (without?.includes(route)) return null;
  return (
    <div className={styles.fits}>
      <div className={styles.offerRow}>
        <Icon name="api-uncovered" size={16} className={styles.mark} />
        <span className={styles.name}>
          <T>No flow covers this</T>
        </span>
        <Button
          size="small"
          icon={maybeAgentsService() ? "agent-claude" : "api-flow"}
          onClick={() => void buildFlowFor(entry)}
        >
          Build Flow
        </Button>
      </div>
      {fits.length > 0 && (
        <div className={styles.offerText}>
          <T>Or add it to one that fits:</T>
        </div>
      )}
      {fits.map((f) => (
        <div key={f.file.path} className={styles.offerRow}>
          <Icon name="api-flow" size={16} className={styles.mark} />
          <span className={styles.name}>{f.file.title}</span>
          <span className={styles.right}>{tx`after step ${f.after + 1}`}</span>
          <IconButton
            icon="plus"
            size="small"
            title={tx`Add to ${f.file.title}`}
            onClick={() => void addToFlow(f.file.path, [entry], f.after)}
          />
        </div>
      ))}
    </div>
  );
}

/** After a send, or a question before it, brings the outcome into the panel: the whole of it, or its start when it is taller. */
function useReveal(sending: boolean, asked: boolean) {
  const outcome = useRef<HTMLDivElement>(null);
  const sent = useRef(false);
  useEffect(() => {
    const el = outcome.current;
    if (((sent.current && !sending) || asked) && el) {
      const room = (el.parentElement?.clientHeight ?? 0) - HEAD;
      el.scrollIntoView?.({ block: el.offsetHeight > room ? "start" : "nearest" });
    }
    sent.current = sending;
  }, [sending, asked]);
  return outcome;
}
/** The pinned row with Send. */
const HEAD = 44;

export function RequestPanel({ row }: { row: EndpointRow }) {
  const route = routeName(row.entry);
  const { draft, entry } = useDraft(route);
  const root = useProject((s) => s.project?.root ?? "");
  const profiles = useApi((s) => s.profiles);
  const fallback = useApi((s) => s.setup?.defaultProfile ?? null);
  const openapi = useApi((s) => s.openapi);
  const picked = useSendAs((s) => s.by[route] ?? null);
  const [asJson, setAsJson] = useStateFor(route, false);
  const { node, sending, latest } = useSendState(draft);
  const asked = useDrafts((s) => s.confirming[route] !== undefined);
  const loop = useEditLoop(route);
  const outcome = useReveal(sending, asked);
  const flow = useMemo(() => (draft ? parseFlow(draft.text) : null), [draft]);
  const result = latest?.run.results[latest.step] ?? null;
  const exchange = useRuns((s) => (result?.exchange ? (s.exchanges[result.exchange] ?? null) : null));
  const rejected = useMemo(() => rejectedFields(exchange), [exchange]);
  if (!draft || !entry || !flow)
    return (
      <div className={form.sending}>
        <Spinner size={14} />
        <T>Reading the request…</T>
      </div>
    );
  const step = flow.steps[draft.index]!;
  const as = picked ?? step.as ?? fallback ?? profiles[0]?.name ?? null;
  const trouble = troubleOf(result);
  const before = latest ? latest.run.info.steps.filter((_, i) => i < latest.step && latest.run.results[i]).length : 0;
  const op = operationOf(openapi, step.method, entry.url);
  const summary = typeof op?.raw.summary === "string" ? op.raw.summary : null;
  const place = `endpoint:${route}`;
  // Send waits for the answer, so the question comes before the form.
  const asking = draft.asks.length > 0;
  // While the code is being edited, the answer is all there is to see.
  const looped = loop.on ? loopResult(loop.log, loop.shown) : null;
  return (
    <div className={styles.panel} data-api-panel={route}>
      <div className={styles.panelHead}>
        <Method method={step.method} />
        <span className={styles.panelPath} title={shortUrl(step.url)}>
          {entry.url}
        </span>
        <AskClaude {...askEndpoint(entry, latest)} />
        <IconButton
          icon="refresh"
          size="small"
          title="Send Again When Code Changes"
          pressed={loop.on}
          onClick={() => toggleReload(route)}
        />
        <IconButton icon="maximize" size="small" title="Open in Editor Tab" onClick={() => openRequest(entry)} />
        <SendButton
          route={route}
          sending={sending}
          run={step.needs.length > 0}
          disabled={asking}
          quiet={trouble === "notRunning"}
        />
      </div>
      <div className={styles.panelAs}>
        <Host trouble={trouble === "notRunning" || trouble === "certificate" ? trouble : null} />
        <span className={parts.spacer} />
        <ProfilePicker value={picked ?? step.as} onChange={(p) => sendAs(route, p)} />
      </div>
      <Answers place={place} />
      {loop.on && <LoopStrip route={route} method={step.method} shown={loop.shown} />}
      {looped ? (
        <>
          <ResultView
            key={looped.run.info.id}
            run={looped.run}
            step={looped.step}
            compact
            since={looped.since}
            onAddCheck={(c) => changeStep(route, (s) => ({ ...s, checks: [...s.checks, c] }))}
            onSaveAsFlow={() => void saveAsFlow(looped.run, looped.step)}
          />
          <LoopHistory log={loop.log} shown={loop.shown} method={step.method} onPick={loop.pick} />
        </>
      ) : (
        <>
          {asking && node}
          <RequestForm
            entry={entry}
            step={step}
            steps={flow.steps}
            signedIn={!!as && as !== SIGNED_OUT && profiles.length > 0}
            asJson={asJson}
            onJson={setAsJson}
            rejected={rejected}
            lastBody={exchange?.response?.body}
            onChange={(s) => changeStep(route, () => s)}
            onSubmit={() => send(route)}
          />
          <SeenNote entry={entry} asJson={asJson} onJson={() => setAsJson(true)} />
          <TakenNotes draft={draft} />
          <div ref={outcome} className={styles.outcome}>
            {(asking ? null : node) ??
              (latest && result ? (
                <section className={parts.section}>
                  {latest.run.info.only === null && ownSteps(latest.run).includes(latest.step) && (
                    <div className={styles.offerText} style={{ padding: "8px 12px 0" }}>
                      {tx`Step ${ownSteps(latest.run).indexOf(latest.step) + 1} of the flow “${latest.run.info.title}”`}
                    </div>
                  )}
                  {before > 0 && latest.run.info.only !== null && ownSteps(latest.run).includes(latest.step) && (
                    <div className={styles.offerText} style={{ padding: "8px 12px 0" }}>
                      {before === 1 ? tx("1 request went first") : tx`${before} requests went first`}
                    </div>
                  )}
                  <ResultView
                    key={latest.run.info.id}
                    run={latest.run}
                    step={latest.step}
                    compact
                    notices={
                      <>
                        <TraceNotice result={result} />
                        <FirstSendNotice traceId={result.traceId} />
                      </>
                    }
                    onAddCheck={(c) => changeStep(route, (s) => ({ ...s, checks: [...s.checks, c] }))}
                    onSaveAsFlow={() => void saveAsFlow(latest.run, latest.step)}
                  />
                </section>
              ) : (
                !asking && (
                  <div className={form.sendHint}>{tx`${formatBinding(hostBinding("Meta+Enter"))} to send`}</div>
                )
              ))}
          </div>
        </>
      )}
      <section className={parts.section}>
        <Coverage entry={entry} />
      </section>
      <Section title={<T>About</T>} note={summary ?? row.target} open={false}>
        {[
          [tx("Handler"), row.target],
          [tx("Framework"), row.framework],
        ].map(([k, v]) => (
          <div key={k} className={parts.logLine}>
            <span className={parts.logTime}>{k}</span>
            <span className={parts.logText}>{v}</span>
          </div>
        ))}
        <div className={parts.logLine}>
          <span className={parts.logTime}>{tx("Defined in")}</span>
          <button type="button" className={parts.linkButton} onClick={() => openRow(row)}>
            {relativePath(root, row.file)}:{row.line + 1}
          </button>
        </div>
        {profiles.length > 0 && (
          <Button size="small" icon="api-person" onClick={() => everyone([entry])}>
            Run as Everyone
          </Button>
        )}
        <Button size="small" variant="ghost" onClick={() => void executeAction(OPEN_ENDPOINT, entry)}>
          Generate Request in HTTP Client
        </Button>
      </Section>
    </div>
  );
}
