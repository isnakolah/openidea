/** An endpoint in its tab: the requests it needs first, its own, and what they brought. */
import { useEffect, useMemo, useRef, useState } from "react";
import { tx } from "@/platform/i18n";
import type { HttpSignInAction } from "@/platform/ipc";
import { EmptyState, Icon, IconButton, showContextMenu, type MenuItem } from "@/ui";
import { editorService, type EditorInput } from "@/workbench/contributions";
import { navigationTarget } from "../../endpointsWindow/model";
import { useEndpoints } from "../../endpointsWindow/store";
import { resultContext, stepContext } from "../claude";
import { endpointOf, routeName } from "../cover";
import { failed, saveAsFlow } from "../create";
import { debugAndSend } from "../debug";
import { outcome, stepRuns, type StepRun } from "../flowRun";
import { applyEdits, type Edits } from "../httpEdit";
import { parseHttp, type HttpFile } from "../httpFile";
import { neededBy } from "../needs";
import { openRequest, showRuns } from "../open";
import { useApi, type ApiFile } from "../project";
import { toggleReload } from "../reload";
import { startRun, stopRun, troubleOf, useRuns } from "../runs";
import { changeDraft, draftOf, profileFor, sendAs, useDrafts, useSendAs, type Draft } from "../send";
import { SIGNED_OUT } from "../setup";
import { valuesOf } from "../values";
import { keepView, openingView, type View } from "../view";
import { AnswerPanel } from "./AnswerPanel";
import { ANY_STEP, FAILED_STEP } from "./asking";
import { EditorFrame, Status, Times, ViewSwitch } from "./EditorFrame";
import { LoopHistory, loopResult, LoopStrip, useEditLoop } from "./EditLoop";
import { HttpSource } from "./HttpSource";
import { Host, Method, parts, ProfilePicker, type Asking } from "./Parts";
import { send, SendButton, TakenNotes, useSendState } from "./SendState";
import { StepList } from "./StepList";
import type { StepsDoc, Written } from "./stepsDoc";
import { onEditorKeys, useFailedStep, useOpenStep } from "./useSteps";
import styles from "./Editor.module.css";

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

const signInWords = (how: HttpSignInAction) =>
  how === "reused"
    ? tx("token still valid, reused")
    : how === "refreshed"
      ? tx("token refreshed")
      : tx("signed in now");

/** The changes made to a request here, to take back: it has no text editor that keeps them. */
function useDraftHistory(route: string) {
  const past = useRef<string[]>([]);
  const ahead = useRef<string[]>([]);
  const now = () => useDrafts.getState().byRoute[route]?.text ?? "";
  const go = (from: string[], to: string[]) => {
    const text = from.pop();
    if (text === undefined) return;
    to.push(now());
    changeDraft(route, { text });
  };
  return {
    change: (text: string) => {
      past.current.push(now());
      if (past.current.length > 200) past.current.shift();
      ahead.current = [];
      changeDraft(route, { text });
    },
    undo: () => go(past.current, ahead.current),
    redo: () => go(ahead.current, past.current),
  };
}

const NO_FILE = parseHttp("");

export function RequestEditor({ input }: { input: EditorInput }) {
  const route = (input.data as { route?: string } | undefined)?.route ?? "";
  const { draft, entry } = useDraft(route);
  const loaded = useEndpoints((s) => s.loaded);
  if (!draft || !entry || !parseHttp(draft.text).steps[draft.index])
    return (
      <EmptyState icon="api-flow" title={loaded ? "This endpoint is gone" : "Reading endpoints…"}>
        {loaded ? route : undefined}
      </EmptyState>
    );
  return <Page key={route} route={route} draft={draft} />;
}

function Page({ route, draft }: { route: string; draft: Draft }) {
  const { path, text, index: own, entry } = draft;
  const file = useMemo(() => (text ? parseHttp(text) : NO_FILE), [text]);
  const { steps } = file;
  const step = steps[own]!;
  const profiles = useApi((s) => s.profiles);
  const fallback = useApi((s) => s.setup?.defaultProfile ?? null);
  const address = useApi((s) => s.address);
  const rel = useApi((s) => s.files.find((f) => f.path === path)?.rel ?? path);
  const chosen = useSendAs((s) => s.by[route] ?? null);
  const runs = useRuns((s) => s.runs);
  const exchanges = useRuns((s) => s.exchanges);
  const rows = useEndpoints((s) => s.endpoints);
  const all = useMemo(() => rows.map((e) => e.entry), [rows]);
  const loop = useEditLoop(route);
  const { node, sending, latest } = useSendState(draft);
  const history = useDraftHistory(route);
  const [view, setView] = useState(() => openingView(route));
  const [selected, setSelected] = useState(own);
  const [written, setWritten] = useState<Written | null>(null);
  const needed = useMemo(
    () => neededBy(steps, own).map((s) => steps.indexOf(s as (typeof steps)[number])),
    [steps, own],
  );
  const shown = [...needed, own];
  const first = new Set(needed);
  const index = shown.includes(selected) ? selected : own;
  const { open, onOpen } = useOpenStep(index, setSelected);
  const looped = loop.on ? loopResult(loop.log, loop.shown) : null;
  const newest = looped ?? latest;
  const results = useMemo(() => {
    const list = stepRuns(runs, path, steps);
    if (!newest) return list;
    const { run, step: at } = newest;
    const mine: StepRun = { run, step: at, result: run.results[at] ?? null, live: run.current === at };
    return list.map((r, i) => (i === own ? mine : r));
  }, [runs, path, steps, newest, own]);
  const total = outcome(shown.map((i) => results[i] ?? null));
  const watched = results.map((r, i) => (shown.includes(i) ? r : null));
  useFailedStep(watched, outcome(watched), (at) => onOpen(at, true));
  const signIn = newest?.run.results[newest.step]?.signIn ?? null;
  const values = useMemo(() => {
    const defined = [...(address ? [{ name: "host", value: address }] : []), ...file.variables];
    return steps.map((_, at) => ({ values: valuesOf(steps, at, results, exchanges, defined), steps }));
  }, [address, file, steps, results, exchanges]);
  const asFile: ApiFile = { path, rel, text, flow: file, title: step.title };

  /** The request goes with what it needs; one of those goes alone. */
  const run = ({ only = own }: { only?: number; from?: number } = {}) => {
    if (only === own) return send(route);
    void startRun(route, {
      path,
      text: useDrafts.getState().byRoute[route]?.text ?? text,
      only,
      address,
      profile: profileFor(route),
      title: steps[only]!.title,
    }).catch(failed("Send"));
  };
  const debug = (at: number) => {
    const to = at === own ? entry : endpointOf(all, steps[at]!.method, steps[at]!.url);
    if (to) void debugAndSend(draftOf(to).route).catch(failed("Debug This Step"));
  };
  const change = (next: View) => {
    keepView(route, next);
    setView(next);
  };
  const doc: StepsDoc = {
    place: `request:${route}`,
    path,
    file,
    asFile,
    results,
    exchanges,
    sending,
    edit: (make: (file: HttpFile) => Edits) => {
      const now = useDrafts.getState().byRoute[route]?.text ?? text;
      const edits = make(parseHttp(now));
      if (edits?.length) history.change(applyEdits(now, edits));
      return edits !== null;
    },
    undo: history.undo,
    redo: history.redo,
    run,
    known: (at) => values[at]!,
    signedIn: (s) => {
      const as = chosen ?? s.as ?? fallback ?? profiles[0]?.name ?? null;
      return !!as && as !== SIGNED_OUT && profiles.length > 0;
    },
    showSource: (at) => {
      setSelected(at);
      change("source");
    },
    noDebug: null,
  };
  const openHandler = (at: number) => {
    const to = at === own ? entry : endpointOf(all, steps[at]!.method, steps[at]!.url);
    if (!to) return;
    const row = rows.find((e) => routeName(e.entry) === routeName(to));
    const target = row ? navigationTarget(row) : { path: to.path, line: to.line, col: 0 };
    void editorService().openFile(target.path, { selection: { line: target.line, col: target.col }, focus: true });
  };
  const askingOf = (at: number): Asking => {
    const r = results[at];
    return {
      place: `request:${route}:${at}`,
      about: tx("this request"),
      context: () => (r?.result ? resultContext(r.run, r.step) : stepContext(asFile, at)),
      actions: r?.result?.state === "failed" ? FAILED_STEP : ANY_STEP,
    };
  };
  const canSave = newest?.run.results[newest.step]?.exchange != null;
  const save = () => newest && void saveAsFlow(newest.run, newest.step);
  const menuOf = (at: number): MenuItem[] => {
    const to = endpointOf(all, steps[at]!.method, steps[at]!.url);
    return [
      { id: "run", label: "Send", icon: "run", disabled: sending, run: () => run({ only: at }) },
      { id: "debug", label: "Debug and Send", icon: "debug", disabled: !to && at !== own, run: () => debug(at) },
      { kind: "separator" },
      {
        id: "handler",
        label: "Open Handler",
        icon: "external-link",
        disabled: !to && at !== own,
        run: () => openHandler(at),
      },
      ...(at === own
        ? []
        : [{ id: "endpoint", label: "Open Endpoint", disabled: !to, run: () => to && openRequest(to) }]),
      { id: "source", label: "Show Source", icon: "file-http", run: () => doc.showSource(at) },
    ];
  };
  const last = results[own] ?? null;
  return (
    <EditorFrame
      view={view}
      data-api-request={route}
      onKeyDown={onEditorKeys(doc, view === "form" ? open : null, () => run())}
      head={
        <>
          <span className={styles.title} title={route}>
            <Method method={entry.method} />
            <span className={parts.ellipsis}>{entry.url}</span>
          </span>
          <IconButton icon="external-link" size="small" title="Open Handler" onClick={() => openHandler(own)} />
          <Status total={total} steps={shown.map((i) => steps[i]!)} />
          <span className={styles.gap} />
          <span className={styles.host}>
            <Host />
          </span>
          <ProfilePicker value={chosen ?? step.as} onChange={(p) => sendAs(route, p)} />
          <IconButton
            icon="refresh"
            size="small"
            title="Send Again When Code Changes"
            pressed={loop.on}
            onClick={() => toggleReload(route)}
          />
          <ViewSwitch view={view} onChange={change} />
          <IconButton
            icon="more"
            size="small"
            title="More"
            onClick={(e) =>
              showContextMenu(e, [
                { id: "save", label: "Save as Flow", icon: "api-flow", disabled: !canSave, run: () => save() },
                { id: "runs", label: "Show Waterfall", run: () => showRuns(last?.run.info.id ?? null, true) },
              ])
            }
          />
          <SendButton
            route={route}
            sending={sending}
            disabled={draft.asks.length > 0}
            quiet={troubleOf(last?.result ?? null) === "notRunning"}
          />
        </>
      }
      notices={
        <>
          <Times
            steps={shown.map((i) => steps[i]!)}
            results={shown.map((i) => results[i] ?? null)}
            current={shown.indexOf(index)}
            onSelect={(at) => onOpen(shown[at]!, true)}
          />
          {loop.on && <LoopStrip route={route} method={step.method} shown={loop.shown} />}
        </>
      }
      form={
        <StepList
          doc={doc}
          endpoints={all}
          shown={shown}
          first={first}
          current={index}
          open={open}
          onOpen={onOpen}
          written={written}
          menuOf={menuOf}
          askingOf={askingOf}
          noticesOf={(at) => at === own && <TakenNotes draft={draft} />}
          onDebug={debug}
          above={
            signIn && (
              <div className={styles.signIn}>
                <Icon name="api-person" size={16} className={parts.muted} />
                <span className={parts.ellipsis}>{tx`Signed in as ${signIn.profile}`}</span>
                <span className={parts.sectionNote}>{signInWords(signIn.action)}</span>
              </div>
            )
          }
        />
      }
      source={
        <HttpSource
          text={text}
          onChange={history.change}
          id={`request:${route}`}
          label={tx("Request source")}
          results={results}
          onRun={(at) => run({ only: at })}
          onStop={() => stopRun(route)}
          onOpenResult={setSelected}
          onStep={setSelected}
          step={index}
        />
      }
      answer={
        <AnswerPanel
          doc={doc}
          at={index}
          node={looped || (index !== own && !draft.asks.length) ? null : node}
          since={index === own ? looped?.since : null}
          below={
            loop.on && index === own ? (
              <LoopHistory log={loop.log} shown={loop.shown} method={step.method} onPick={loop.pick} />
            ) : null
          }
          onSaveAsFlow={canSave ? save : undefined}
          onWritten={setWritten}
          runAll={() => run()}
        />
      }
    />
  );
}
