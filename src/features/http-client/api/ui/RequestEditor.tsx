/** A request in an editor tab: form and source on the left, everything it did on the right. */
import { useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { tx } from "@/platform/i18n";
import type { HttpSignInAction } from "@/platform/ipc";
import { formatBinding, hostBinding } from "@/platform/keymap";
import { statusLine } from "@/platform/statusCodes";
import { EmptyState, Icon, IconButton, Input, SegmentedControl, SplitGroup, SplitHandle, SplitPanel, T } from "@/ui";
import { editorService, type EditorInput } from "@/workbench/contributions";
import { navigationTarget } from "../../endpointsWindow/model";
import { useEndpoints } from "../../endpointsWindow/store";
import { formatMs } from "../../format";
import { routeName } from "../cover";
import { parseFlow, type Check } from "../flowFile";
import { shortUrl } from "../form";
import { useApi } from "../project";
import { toggleReload } from "../reload";
import { rejectedFields, savedText } from "../results";
import { ownSteps, troubleOf, useRuns, type Run } from "../runs";
import { changeDraft, changeStep, draftOf, sendAs, useDrafts, useSendAs } from "../send";
import { SIGNED_OUT } from "../setup";
import { useTrace } from "../trace";
import { saveAsFlow } from "../create";
import { Host, Method, ProfilePicker, parts } from "./Parts";
import { LoopHistory, loopResult, LoopStrip, useEditLoop } from "./EditLoop";
import { RequestForm } from "./RequestForm";
import { ResultView } from "./ResultView";
import { send, SendButton, TakenNotes, useSendState } from "./SendState";
import { SourceEditor } from "./SourceEditor";
import styles from "./Form.module.css";

export type View = "form" | "split" | "source";
const VIEW_KEY = "openidea.api.requestView.v1";
export const readView = (): View => {
  const v = globalThis.localStorage?.getItem(VIEW_KEY);
  return v === "form" || v === "source" ? v : "split";
};
export const keepView = (v: View) => {
  try {
    globalThis.localStorage?.setItem(VIEW_KEY, v);
  } catch {
    /* storage unavailable */
  }
};

export function ViewSwitch({ view, onChange }: { view: View; onChange: (v: View) => void }) {
  return (
    <SegmentedControl
      aria-label="View"
      value={view}
      options={[
        { value: "form", label: "Form" },
        { value: "split", label: "Split" },
        { value: "source", label: "Source" },
      ]}
      onChange={(v) => {
        keepView(v);
        onChange(v);
      }}
    />
  );
}

/** The draft of a route, made when the endpoints and files are there. */
export function useDraft(route: string | null) {
  const rows = useEndpoints((s) => s.endpoints);
  const loaded = useApi((s) => s.loaded);
  const draft = useDrafts((s) => (route ? (s.byRoute[route] ?? null) : null));
  const entry = useMemo(() => rows.find((e) => routeName(e.entry) === route)?.entry ?? null, [rows, route]);
  useEffect(() => {
    if (!draft && entry && loaded) draftOf(entry);
  }, [draft, entry, loaded]);
  return { draft, entry: entry ?? draft?.entry ?? null };
}

function StepLine({ run, step, on, onSelect }: { run: Run; step: number; on: boolean; onSelect: () => void }) {
  const info = run.info.steps[step]!;
  const result = run.results[step];
  const trace = useTrace(result?.traceId);
  const saved = trace?.lines ? savedText(trace.changes) : null;
  return (
    <button type="button" className={clsx(styles.stepRow, on && styles.stepOn)} aria-pressed={on} onClick={onSelect}>
      <Icon name={result?.state === "failed" ? "test-failed" : info.neededBy === null ? "run" : "plus"} size={16} />
      <Method method={info.method} />
      <span className={parts.ellipsis}>{info.title ?? info.name ?? shortUrl(info.url)}</span>
      <span className={parts.spacer} />
      {saved && <span className={clsx(parts.sectionNote, parts.ellipsis)}>{saved}</span>}
      {result && (
        <span className={clsx(parts.mono, (result.status ?? 999) < 400 ? parts.ok : parts.bad)}>
          {result.status ?? tx("not sent")}
        </span>
      )}
      {result && <span className={parts.sectionNote}>{formatMs(result.totalMs)}</span>}
    </button>
  );
}

/** "Done first" and "Your request", with the picked one's result. */
export function NeededResult({
  run,
  step,
  onAddCheck,
  onSaveAsFlow,
}: {
  run: Run;
  step: number;
  onAddCheck?: (c: Check) => void;
  onSaveAsFlow?: () => void;
}) {
  const [picked, setPicked] = useState<number | null>(null);
  const shown = picked !== null && picked <= step ? picked : step;
  const first = run.info.steps.map((_, i) => i).filter((i) => i < step && run.results[i]);
  const own = ownSteps(run).includes(step);
  if (!first.length || !own)
    return <ResultView run={run} step={step} wide onAddCheck={onAddCheck} onSaveAsFlow={onSaveAsFlow} />;
  const result = run.results[step];
  const signIn = result?.signIn;
  return (
    <div className={styles.tab}>
      <div className={parts.statusHead}>
        <span className={clsx(parts.statusText, (result?.status ?? 999) < 400 ? parts.ok : parts.bad)}>
          {result?.status == null ? tx("Not sent") : statusLine(result.status, result.statusText)}
        </span>
        <span className={parts.sectionNote}>{tx`${formatMs(run.totalMs)} with what it needed`}</span>
      </div>
      <div className={styles.group}>
        <T>Done first</T>
      </div>
      {signIn && (
        <div className={styles.stepRow}>
          <Icon name="api-person" size={16} />
          <span>{tx`Signed in as ${signIn.profile}`}</span>
          <span className={parts.spacer} />
          <span className={parts.sectionNote}>{signInWords(signIn.action)}</span>
        </div>
      )}
      {first.map((i) => (
        <StepLine key={i} run={run} step={i} on={shown === i} onSelect={() => setPicked(i)} />
      ))}
      <div className={styles.group}>
        <T>Your request</T>
      </div>
      <StepLine run={run} step={step} on={shown === step} onSelect={() => setPicked(null)} />
      <div className={styles.body}>
        <ResultView
          run={run}
          step={shown}
          wide
          signInShown={shown === step}
          onAddCheck={shown === step ? onAddCheck : undefined}
          onSaveAsFlow={onSaveAsFlow}
        />
      </div>
    </div>
  );
}

export const signInWords = (how: HttpSignInAction) =>
  how === "reused"
    ? tx("token still valid, reused")
    : how === "refreshed"
      ? tx("token refreshed")
      : tx("signed in now");

export function RequestEditor({ input }: { input: EditorInput }) {
  const route = (input.data as { route?: string } | undefined)?.route ?? "";
  const { draft, entry } = useDraft(route);
  const loaded = useEndpoints((s) => s.loaded);
  const profiles = useApi((s) => s.profiles);
  const fallback = useApi((s) => s.setup?.defaultProfile ?? null);
  const picked = useSendAs((s) => s.by[route] ?? null);
  const loop = useEditLoop(route);
  const [view, setView] = useState(readView);
  const { node, sending, latest } = useSendState(draft);
  const flow = useMemo(() => (draft ? parseFlow(draft.text) : null), [draft]);
  const result = latest?.run.results[latest.step] ?? null;
  const exchange = useRuns((s) => (result?.exchange ? (s.exchanges[result.exchange] ?? null) : null));
  const rejected = useMemo(() => rejectedFields(exchange), [exchange]);
  const source = latest?.run ? latest : null;
  if (!draft || !entry || !flow)
    return (
      <EmptyState icon="api-flow" title={loaded ? "This endpoint is gone" : "Reading endpoints…"}>
        {loaded ? route : undefined}
      </EmptyState>
    );
  const step = flow.steps[draft.index]!;
  const as = picked ?? step.as ?? fallback ?? profiles[0]?.name ?? null;
  const openHandler = () => {
    const row = useEndpoints.getState().endpoints.find((e) => routeName(e.entry) === route);
    const target = row ? navigationTarget(row) : { path: entry.path, line: entry.line, col: 0 };
    void editorService().openFile(target.path, { selection: { line: target.line, col: target.col }, focus: true });
  };
  const looped = loop.on ? loopResult(loop.log, loop.shown) : null;
  const submit = () => send(route);
  const addCheck = (c: Check) => changeStep(route, (s) => ({ ...s, checks: [...s.checks, c] }));
  const form = (
    <RequestForm
      entry={entry}
      step={step}
      steps={flow.steps}
      signedIn={!!as && as !== SIGNED_OUT && profiles.length > 0}
      wide
      rejected={rejected}
      lastBody={exchange?.response?.body}
      onChange={(s) => changeStep(route, () => s)}
      onSubmit={submit}
    />
  );
  return (
    <div className={styles.tab} data-api-request={route}>
      <div className={styles.bar}>
        <Method method={step.method} />
        <div className={styles.url}>
          <Input
            variant="bare"
            mono
            aria-label="URL"
            value={step.url.replace(/^\{\{host\}\}/, "")}
            onChange={(e) =>
              changeStep(route, (s) => ({
                ...s,
                url: `${e.target.value.startsWith("/") ? "{{host}}" : ""}${e.target.value}`,
              }))
            }
            onKeyDown={(e) => {
              if (e.key === "Enter") submit();
            }}
          />
          <IconButton icon="external-link" size="small" title="Open Handler" onClick={openHandler} />
        </div>
        <Host />
        <ProfilePicker value={picked ?? step.as} onChange={(p) => sendAs(route, p)} />
        <IconButton
          icon="refresh"
          size="small"
          title="Send Again When Code Changes"
          pressed={loop.on}
          onClick={() => toggleReload(route)}
        />
        <ViewSwitch view={view} onChange={setView} />
        <SendButton
          route={route}
          sending={sending}
          run={step.needs.length > 0}
          disabled={draft.asks.length > 0}
          quiet={troubleOf(latest?.run.results[latest.step] ?? null) === "notRunning"}
        />
      </div>
      {loop.on && <LoopStrip route={route} method={step.method} shown={loop.shown} />}
      <div className={styles.body}>
        <SplitGroup orientation="horizontal" storageKey="openidea.api.request.split">
          <SplitPanel id="request" minSize={220} defaultSize="50%">
            <div className={clsx(styles.pane, view === "source" && styles.sourceOnly)}>
              {view !== "source" && (
                <>
                  {form}
                  <TakenNotes draft={draft} />
                </>
              )}
              {view !== "form" && (
                <SourceEditor
                  value={draft.text}
                  language="http"
                  path={draft.path}
                  label={tx("Request source")}
                  line={step.line}
                  onChange={(text) => changeDraft(route, { text })}
                  onSubmit={submit}
                />
              )}
            </div>
          </SplitPanel>
          <SplitHandle />
          <SplitPanel id="result" minSize={240}>
            <div className={styles.pane}>
              {looped ? (
                <>
                  <ResultView
                    key={looped.run.info.id}
                    run={looped.run}
                    step={looped.step}
                    wide
                    since={looped.since}
                    onAddCheck={addCheck}
                    onSaveAsFlow={() => void saveAsFlow(looped.run, looped.step)}
                  />
                  <LoopHistory log={loop.log} shown={loop.shown} method={step.method} onPick={loop.pick} />
                </>
              ) : (
                (node ??
                (source && result ? (
                  <NeededResult
                    key={source.run.info.id}
                    run={source.run}
                    step={source.step}
                    onAddCheck={addCheck}
                    onSaveAsFlow={() => void saveAsFlow(source.run, source.step)}
                  />
                ) : (
                  <div className={styles.sendHint}>{tx`${formatBinding(hostBinding("Meta+Enter"))} to send`}</div>
                )))
              )}
            </div>
          </SplitPanel>
        </SplitGroup>
      </div>
    </div>
  );
}
