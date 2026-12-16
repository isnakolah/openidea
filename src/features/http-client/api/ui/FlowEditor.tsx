/** A flow in its tab: the steps on the left, the selected one's request and what it did on the right. */
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, useLayoutEffect } from "react";
import clsx from "clsx";
import { hasPrimaryModifier } from "@/platform/keymap";
import { tx } from "@/platform/i18n";
import { registerDropTarget, startPointerDrag } from "@/ui/pointerDrag";
import {
  Button,
  EmptyState,
  Icon,
  IconButton,
  Input,
  showContextMenu,
  SplitGroup,
  SplitHandle,
  SplitPanel,
  T,
  type MenuItem,
} from "@/ui";
import { editorService, maybeAgentsService, type EditorInput, type EndpointEntry } from "@/workbench/contributions";
import { formatMs } from "../../format";
import { resultContext, staleContext, stepContext, tellFrom } from "../claude";
import { endpointOf, goneSteps, moveUrl, routeName } from "../cover";
import { changeFlowStep, changeHead, failed, usersOf, withEndpoint } from "../create";
import { debugFlowStep } from "../debug";
import { addRule, justThisOnce, lesson, useKeptFlows } from "../learn";
import { moveStep, parseFlow, replaceStep, type Check, type FlowStep } from "../flowFile";
import { outcome, rerunFrom, shortResult, stepRuns, type StepRun } from "../flowRun";
import { useFlowText } from "../flowText";
import { shortUrl } from "../form";
import { covers, usesOf } from "../good";
import { ENDPOINTS_DRAG, openRequest, openSaveTest, selectStep, showRuns, useFlowStep } from "../open";
import { useEndpoints } from "../../endpointsWindow/store";
import { entries, useApi } from "../project";
import { jsonOf, rejectedFields } from "../results";
import { stopRun, unreached, useRuns } from "../runs";
import { profileFor, runFlow, sendAs, useSendAs } from "../send";
import { SIGNED_OUT } from "../setup";
import { useTrace } from "../trace";
import { writeRoutes } from "../upkeep";
import { PickEndpoint } from "./PickEndpoint";
import { ChecksEditor, subjectsOf } from "./ChecksEditor";
import { ANY_STEP, FAILED_STEP, STALE_STEP } from "./asking";
import {
  Answers,
  AskClaude,
  Banner,
  Host,
  Method,
  ProfilePicker,
  Section,
  parts,
  showAskMenu,
  type Asking,
} from "./Parts";
import { readView, ViewSwitch, type View } from "./RequestEditor";
import { RequestForm } from "./RequestForm";
import { ResultView } from "./ResultView";
import { RunTrouble } from "./SendState";
import { SourceEditor } from "./SourceEditor";
import form from "./Form.module.css";
import styles from "./Flow.module.css";

const STEP_DRAG = "application/x-openidea-api-step";

/** The URL as people read it: `/api/v1/todos/` `todoId` `/complete`. */
export function UrlText({ url }: { url: string }) {
  const bits = shortUrl(url).split(/(\{\{[^}]+\}\})/);
  return (
    <span className={styles.url}>
      {bits.map((b, i) =>
        /^\{\{/.test(b) ? (
          // oxlint-disable-next-line react/no-array-index-key -- two steps or values may be the same
          <span key={i} className={parts.value}>
            {b.slice(2, -2).trim()}
          </span>
        ) : (
          b
        ),
      )}
    </span>
  );
}

function StepRow({
  step,
  index,
  steps,
  on,
  last,
  gone,
  onSelect,
  onMenu,
  onKeyDown,
}: {
  step: FlowStep;
  index: number;
  steps: readonly FlowStep[];
  on: boolean;
  last: StepRun | null;
  /** No endpoint has its route any more. */
  gone: boolean;
  onSelect: () => void;
  onMenu: (e: React.MouseEvent) => void;
  onKeyDown: (e: KeyboardEvent) => void;
}) {
  const row = useRef<HTMLDivElement>(null);
  const trace = useTrace(last?.result?.traceId);
  const uses = usesOf(steps, index);
  const passes = step.passes.filter((p) => usersOf(steps, index, p.name).length);
  const chips = [...passes.map((p) => `→ ${p.name}`), ...uses.map((u) => u.name)];
  const short = shortResult(last, trace, step);
  const met = last?.result && !unreached(last.result) ? last.result.state : last?.result ? "skipped" : null;
  const state = last?.live ? "live" : met;
  return (
    <div
      ref={row}
      role="option"
      aria-selected={on}
      tabIndex={on ? 0 : -1}
      data-step={index}
      className={clsx(styles.step, on && styles.stepOn)}
      onClick={onSelect}
      onFocus={onSelect}
      onContextMenu={onMenu}
      onKeyDown={onKeyDown}
    >
      <span
        className={styles.grip}
        title={tx("Drag to move")}
        onPointerDown={(e) =>
          startPointerDrag(e, row.current!, { type: STEP_DRAG, payload: String(index) }, { always: true })
        }
      >
        <Icon name="api-grip" size={16} />
      </span>
      <span className={styles.number}>{index + 1}</span>
      <Method method={step.method} className={styles.verb} />
      <span className={styles.name} title={step.title}>
        {step.title}
      </span>
      {short ? (
        <span className={styles.short}>{short}</span>
      ) : (
        <>
          {chips[0] && <span className={parts.value}>{chips[0]}</span>}
          {chips.length > 1 && (
            <span className={styles.short} title={chips.slice(1).join(", ")}>
              +{chips.length - 1}
            </span>
          )}
        </>
      )}
      {gone ? (
        <Icon name="warning" size={16} label={tx("route changed")} className={styles.state} />
      ) : state ? (
        <Icon
          name={
            state === "live"
              ? "run"
              : state === "passed"
                ? "check"
                : state === "failed"
                  ? "test-failed"
                  : "api-uncovered"
          }
          size={16}
          label={state === "failed" ? tx("Failed") : state === "passed" ? tx("Passed") : undefined}
          className={clsx(styles.state, state === "passed" ? parts.ok : state === "failed" && parts.bad)}
        />
      ) : null}
    </div>
  );
}

function PassOnEditor({
  step,
  steps,
  index,
  subjects,
  onChange,
}: {
  step: FlowStep;
  steps: readonly FlowStep[];
  index: number;
  subjects: readonly string[];
  onChange: (passes: FlowStep["passes"]) => void;
}) {
  return (
    <Section
      title={<T>Pass on</T>}
      note={step.passes.length ? undefined : tx("nothing")}
      actions={
        <IconButton
          icon="plus"
          size="small"
          title="Pass On a Value"
          onClick={() => {
            const from = subjects.find((s) => s !== "status" && !step.passes.some((p) => p.from === s)) ?? "id";
            onChange([...step.passes, { from, name: from.split(".").at(-1)! }]);
          }}
        />
      }
    >
      {step.passes.length
        ? step.passes.map((p, i) => {
            const users = usersOf(steps, index, p.name);
            const set = (by: Partial<typeof p>) => onChange(step.passes.map((x, j) => (j === i ? { ...x, ...by } : x)));
            return (
              // oxlint-disable-next-line react/no-array-index-key -- two steps or values may be the same
              <div key={i} className={styles.pass}>
                <Input
                  mono
                  aria-label="Field of the response"
                  value={p.from}
                  onChange={(e) => set({ from: e.target.value })}
                />
                <span aria-hidden className={parts.muted}>
                  →
                </span>
                <Input
                  mono
                  aria-label="Name for later steps"
                  className={styles.passName}
                  value={p.name}
                  onChange={(e) => set({ name: e.target.value.replace(/[^\w.-]/g, "") })}
                />
                <span className={styles.short}>
                  {users.length
                    ? tx`used by ${users.length === 1 ? tx`step ${users[0]! + 1}` : tx`steps ${users.map((u) => u + 1).join(", ")}`}`
                    : tx("not used yet")}
                </span>
                <IconButton
                  icon="close"
                  size="small"
                  title="Remove"
                  onClick={() => onChange(step.passes.filter((_, j) => j !== i))}
                />
              </div>
            );
          })
        : null}
    </Section>
  );
}

export function FlowEditor({ input }: { input: EditorInput }) {
  const data = (input.data ?? {}) as { path?: string; view?: View };
  const path = data.path ?? "";
  const { text, change, undo, redo, flush } = useFlowText(path);
  const file = useApi((s) => s.flows.find((f) => f.path === path) ?? s.files.find((f) => f.path === path));
  const loaded = useApi((s) => s.loaded);
  const profiles = useApi((s) => s.profiles);
  const fallback = useApi((s) => s.setup?.defaultProfile ?? null);
  const chosen = useSendAs((s) => s.by[path] ?? null);
  const [view, setView] = useState<View>(data.view ?? readView());
  const at = useFlowStep((s) => s.byPath[path]);
  const runs = useRuns((s) => s.runs);
  const exchanges = useRuns((s) => s.exchanges);
  const sending = useRuns((s) => s.sending[path] !== undefined);
  const [drop, setDrop] = useState<number | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const flow = useMemo(() => parseFlow(text ?? ""), [text]);
  const { steps } = flow;
  const endpoints = useEndpoints((s) => s.endpoints);
  const all = useMemo(() => endpoints.map((e) => e.entry), [endpoints]);
  const gone = useMemo(() => goneSteps(flow, all), [flow, all]);
  // Opened on the step that needs someone, when one does.
  const index = Math.min(at ?? gone.find((g) => !g.now)?.step ?? 0, Math.max(0, steps.length - 1));
  const step = steps[index];
  const results = useMemo(() => stepRuns(runs, path, steps), [runs, path, steps]);
  const kept = useKeptFlows((s) => s.text[path]);
  const rules = useApi((s) => s.rules);
  const learned = useMemo(
    () => (kept === undefined || !file ? null : lesson(kept, file.text, rules)),
    [kept, file, rules],
  );
  const covered = useMemo(() => covers(flow, all), [flow, all]);
  const last = results[index] ?? null;
  const total = outcome(results);
  const ready = text !== null;
  // A run that fails while it is watched brings the step it failed at into view.
  const failedAt = total?.state === "failed" ? total.failedAt : null;
  const failedRun = failedAt === null ? null : results[failedAt]!.run.info.id;
  const seen = useRef(failedRun);
  useEffect(() => {
    if (failedAt === null || seen.current === failedRun) return;
    seen.current = failedRun;
    selectStep(path, failedAt);
  }, [path, failedRun, failedAt]);
  const latest = useRef({ text, steps });
  useLayoutEffect(() => {
    latest.current = { text, steps };
  }, [text, steps]);

  const add = useCallback(
    (e: EndpointEntry, before: number) => {
      const made = withEndpoint(latest.current.text ?? "", e, before - 1);
      change(made.text);
      selectStep(path, made.at);
    },
    [change, path],
  );
  const move = useCallback(
    (from: number, to: number) => {
      const { text: now, steps: own } = latest.current;
      if (to < 0 || to >= own.length || from === to) return;
      change(moveStep(now ?? "", from, to));
      selectStep(path, to);
    },
    [change, path],
  );
  useEffect(() => {
    const el = list.current;
    if (!el) return;
    /** The step the pointer is above: where a drop puts it. */
    const before = (y: number) => {
      const rows = [...el.querySelectorAll("[data-step]")];
      const i = rows.findIndex((r) => {
        const box = r.getBoundingClientRect();
        return y < box.top + box.height / 2;
      });
      return i < 0 ? rows.length : i;
    };
    return registerDropTarget(el, {
      accepts: (type) => type === ENDPOINTS_DRAG || type === STEP_DRAG,
      over: (_d, _x, y) => setDrop(before(y)),
      leave: () => setDrop(null),
      drop: (d, _x, y) => {
        setDrop(null);
        let to = before(y);
        if (d.type === STEP_DRAG) {
          const from = Number(d.payload);
          return move(from, to > from ? to - 1 : to);
        }
        for (const route of d.payload.split("\n")) {
          const entry = entries().find((e) => routeName(e) === route);
          if (!entry) continue;
          add(entry, to);
          to++;
        }
      },
    });
  }, [add, move, ready]);

  if (text === null)
    return <EmptyState title={loaded ? "This flow is gone" : "Reading flows…"}>{loaded ? path : undefined}</EmptyState>;

  const entry = step ? endpointOf(all, step.method, step.url) : null;
  const set = (s: FlowStep) => change(replaceStep(text, index, s));
  const run = (options: Parameters<typeof runFlow>[1] = {}) =>
    void flush()
      .then(() => runFlow(path, options))
      .catch(failed("Run Flow"));
  const remove = (i: number) => {
    change(replaceStep(text, i, null));
    selectStep(path, Math.max(0, i - 1));
  };
  const openHandler = (e: EndpointEntry | null) =>
    e && void editorService().openFile(e.path, { selection: { line: e.line, col: e.col }, focus: true });
  const askingOf = (i: number): Asking | null => {
    if (!file) return null;
    const r = results[i];
    const at = { place: `flow:${path}:${i}`, about: tx`step ${i + 1}` };
    if (gone.some((g) => g.step === i))
      return {
        ...at,
        hint: tx("With the old and the new route, and the commit that changed it."),
        context: () => staleContext(file, gone),
        actions: STALE_STEP,
      };
    return {
      ...at,
      hint: r?.result
        ? tx("With this step, the one before it, their SQL and log, and the handler")
        : tx("With the flow and the handler"),
      context: () => (r?.result ? resultContext(r.run, r.step) : stepContext(file, i)),
      actions: r?.result?.state === "failed" ? FAILED_STEP : ANY_STEP,
    };
  };
  const menuOf = (i: number): MenuItem[] => {
    const s = steps[i]!;
    const own = endpointOf(all, s.method, s.url);
    return [
      { id: "run", label: "Run This Step", icon: "run", run: () => run({ only: i }) },
      results[i]?.result?.state === "failed"
        ? {
            id: "from",
            label: tx`Rerun from Step ${rerunFrom(i) + 1}`,
            icon: "rerun",
            run: () => run({ from: rerunFrom(i) }),
          }
        : { id: "from", label: "Run from Here", icon: "rerun", run: () => run({ from: i }) },
      {
        id: "debug",
        label: "Debug This Step",
        icon: "debug",
        run: () =>
          void flush()
            .then(() => debugFlowStep(path, i))
            .catch(failed("Debug This Step")),
      },
      { kind: "separator" },
      { id: "up", label: "Move Up", disabled: i === 0, shortcut: "⌥↑", run: () => move(i, i - 1) },
      { id: "down", label: "Move Down", disabled: i === steps.length - 1, shortcut: "⌥↓", run: () => move(i, i + 1) },
      {
        id: "out",
        label: s.as === SIGNED_OUT ? "Send Signed In" : "Send Signed Out",
        run: () => change(changeFlowStep(text, i, (x) => ({ ...x, as: s.as === SIGNED_OUT ? null : SIGNED_OUT }))),
      },
      { kind: "separator" },
      { id: "handler", label: "Open Handler", icon: "external-link", disabled: !own, run: () => openHandler(own) },
      { id: "endpoint", label: "Open Endpoint", disabled: !own, run: () => own && openRequest(own) },
      { id: "source", label: "Show Source", run: () => (selectStep(path, i), setView("split")) },
      { kind: "separator" },
      { id: "remove", label: "Remove Step", danger: true, shortcut: "⌫", run: () => remove(i) },
    ];
  };
  const onRowKey = (i: number) => (e: KeyboardEvent) => {
    const go = (to: number) => {
      e.preventDefault();
      if (to < 0 || to >= steps.length) return;
      selectStep(path, to);
      requestAnimationFrame(() => list.current?.querySelector<HTMLElement>(`[data-step="${to}"]`)?.focus());
    };
    const by = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (by) {
      if (e.altKey) move(i, i + by);
      go(i + by);
    } else if (e.key === "Enter") {
      e.preventDefault();
      run({ only: i });
    } else if (e.key === "Backspace" || e.key === "Delete") {
      e.preventDefault();
      remove(i);
    }
  };
  const onKey = (e: KeyboardEvent) => {
    if (!hasPrimaryModifier(e) || e.defaultPrevented) return;
    if (e.key === "Enter") {
      e.preventDefault();
      run();
    } else if (e.key.toLowerCase() === "z" && !(e.target as HTMLElement).closest("input, textarea, .cm-editor")) {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
    }
  };
  const lastExchange = last?.result?.exchange ? (exchanges[last.result.exchange] ?? null) : null;
  const body = lastExchange?.response?.body ?? null;
  const subjects = subjectsOf(jsonOf(body));
  const as = chosen ?? step?.as ?? flow.as ?? fallback ?? profiles[0]?.name ?? null;
  const renamed = gone.filter((g) => g.now !== null);
  const stepGone = gone.find((g) => g.step === index && g.now === null);

  return (
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- ⌘↩ runs the flow from any field in it
    <div className={form.tab} data-api-flow={path} onKeyDown={onKey}>
      <div className={form.bar}>
        <Icon name="api-flow" size={16} className={parts.muted} />
        <input
          className={styles.title}
          aria-label={tx("Flow name")}
          value={flow.title ?? file?.title ?? ""}
          onChange={(e) => change(changeHead(text, { title: e.target.value }))}
        />
        <button
          type="button"
          className={styles.path}
          title={path}
          onClick={() => void editorService().openFile(path, { focus: true })}
        >
          {file?.rel}
        </button>
        <Host />
        <ProfilePicker value={chosen ?? flow.as} onChange={(p) => sendAs(path, p)} />
        <ViewSwitch view={view} onChange={setView} />
        <IconButton
          icon="more"
          size="small"
          title="More"
          onClick={(e) =>
            showContextMenu(e, [
              {
                id: "test",
                label: "Save as Test…",
                icon: "test-pending",
                run: () => void flush().then(() => openSaveTest(path)),
              },
              { id: "runs", label: "Show Waterfall", run: () => showRuns(last?.run.info.id ?? null, true) },
              ...(profileFor(path)
                ? ([
                    {
                      id: "as",
                      label: "Save the Profile in the Flow",
                      run: () => change(changeHead(text, { as: profileFor(path) })),
                    },
                  ] satisfies MenuItem[])
                : []),
              { kind: "separator" },
              {
                id: "file",
                label: "Open as HTTP File",
                run: () => void editorService().openFile(path, { focus: true }),
              },
            ])
          }
        />
        {sending ? (
          <Button onClick={() => stopRun(path)}>Stop</Button>
        ) : (
          <Button variant="primary" disabled={!steps.length} onClick={() => run()}>
            Run
          </Button>
        )}
      </div>
      {renamed.length > 0 && (
        <div className={styles.renamed}>
          <Banner
            tone="warn"
            icon="warning"
            actions={
              <Button
                size="small"
                onClick={() =>
                  void flush()
                    .then(() =>
                      writeRoutes(
                        path,
                        renamed.map((g) => ({ step: g.step, to: g.now! })),
                      ),
                    )
                    .catch(failed("Update the Route"))
                }
              >
                Update and Run
              </Button>
            }
          >
            {renamed.length === 1
              ? tx("1 step uses a route that was renamed.")
              : tx`${renamed.length} steps use a route that was renamed.`}
          </Banner>
          {renamed.map((g) => {
            const was = steps[g.step]!;
            return (
              <div key={g.step} className={styles.move}>
                <button type="button" className={styles.moveStep} onClick={() => selectStep(path, g.step)}>
                  {tx`Step ${g.step + 1}, ${was.title}`}
                </button>
                <code className={styles.old}>{`- ${was.method} ${was.url}`}</code>
                <code className={styles.new}>{`+ ${g.now!.method} ${moveUrl(was.url, g.now!.url)}`}</code>
              </div>
            );
          })}
        </div>
      )}
      <div className={form.body}>
        <SplitGroup orientation="horizontal" storageKey="openidea.api.flow.split">
          <SplitPanel id="steps" minSize={200} defaultSize="40%">
            <div className={styles.steps}>
              {total && (
                <div className={styles.total} role="status">
                  {total.state === "running" ? (
                    <>
                      <Icon name="run" size={16} /> <T>Running…</T>
                    </>
                  ) : total.state === "failed" ? (
                    <>
                      <Icon name="test-failed" size={16} />
                      <b className={parts.bad}>{tx`Failed at step ${total.failedAt! + 1}`}</b>
                    </>
                  ) : total.state === "unreached" ? (
                    <>
                      <Icon name="api-uncovered" size={16} />
                      <b>
                        <T>Not run</T>
                      </b>
                    </>
                  ) : total.state === "passed" ? (
                    <>
                      <Icon name="check" size={16} className={parts.ok} />
                      <b>
                        <T>Passed</T>
                      </b>
                    </>
                  ) : (
                    <>
                      <Icon name="api-uncovered" size={16} />
                      <b>
                        <T>Partly run</T>
                      </b>
                    </>
                  )}
                  {total.state !== "unreached" && (
                    <span className={styles.short}>{tx`${total.passed} passed, ${formatMs(total.totalMs)}`}</span>
                  )}
                </div>
              )}
              <div ref={list} className={styles.list} role="listbox" aria-label={tx("Steps")}>
                {steps.map((s, i) => (
                  // oxlint-disable-next-line react/no-array-index-key -- two steps or values may be the same
                  <div key={i}>
                    {drop === i && <div className={styles.insert} />}
                    <StepRow
                      step={s}
                      index={i}
                      steps={steps}
                      on={i === index}
                      last={results[i] ?? null}
                      gone={gone.some((g) => g.step === i)}
                      onSelect={() => i !== index && selectStep(path, i)}
                      onMenu={(e) => {
                        selectStep(path, i);
                        showAskMenu(e, askingOf(i), menuOf(i));
                      }}
                      onKeyDown={onRowKey(i)}
                    />
                  </div>
                ))}
                {drop === steps.length && <div className={styles.insert} />}
                <div className={styles.add}>
                  <PickEndpoint icon="plus" label="Add Step" onPick={(e) => add(e, steps.length)} />
                  <span className={parts.muted}>
                    <T>or drag an endpoint here</T>
                  </span>
                </div>
              </div>
              {covered.length > 0 && (
                <div className={styles.covers}>
                  <b>
                    <T>Covers</T>
                  </b>
                  {covered.map((e) => (
                    <div key={routeName(e)} className={styles.cover}>
                      <Icon name="check" size={16} className={parts.ok} />
                      <span className={parts.ellipsis}>{routeName(e)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </SplitPanel>
          <SplitHandle />
          <SplitPanel id="step" minSize={260}>
            {view === "source" || !step ? (
              <div className={clsx(form.pane, form.sourceOnly)}>
                <SourceEditor
                  value={text}
                  language="http"
                  path={path}
                  label={tx("Flow source")}
                  line={step?.line}
                  onChange={change}
                  onSubmit={() => run()}
                />
              </div>
            ) : (
              <div className={form.splitPane}>
                <div className={form.pane}>
                  <div className={styles.head}>
                    <span className={styles.number}>{index + 1}</span>
                    <b className={styles.name}>{step.title}</b>
                    {last?.result?.state === "failed" ? (
                      <Button
                        icon="rerun"
                        size="small"
                        disabled={sending}
                        onClick={() => run({ from: rerunFrom(index) })}
                      >
                        {tx`Rerun from Step ${rerunFrom(index) + 1}`}
                      </Button>
                    ) : (
                      <IconButton
                        icon="run"
                        size="small"
                        title="Run This Step"
                        disabled={sending}
                        onClick={() => run({ only: index })}
                      />
                    )}
                    <IconButton
                      icon="debug"
                      size="small"
                      title="Debug This Step"
                      onClick={() =>
                        void flush()
                          .then(() => debugFlowStep(path, index))
                          .catch(failed("Debug This Step"))
                      }
                    />
                    <IconButton
                      icon="external-link"
                      size="small"
                      title="Open Handler"
                      disabled={!entry}
                      onClick={() => openHandler(entry)}
                    />
                    {file && <AskClaude {...askingOf(index)!} />}
                    <IconButton
                      icon="more"
                      size="small"
                      title="More"
                      onClick={(e) => showContextMenu(e, menuOf(index))}
                    />
                  </div>
                  <Answers place={`flow:${path}:${index}`} />
                  {learned?.step === index && last?.result?.state === "passed" && (
                    <div className={styles.banner}>
                      <Banner
                        tone="info"
                        icon="agent-claude"
                        actions={
                          <>
                            <Button
                              size="small"
                              onClick={() =>
                                void flush()
                                  .then(() => addRule(learned.rule, path, text))
                                  .catch(failed("Add as a Rule"))
                              }
                            >
                              Add as a Rule
                            </Button>
                            <Button size="small" onClick={() => justThisOnce(path, text)}>
                              Just This Once
                            </Button>
                          </>
                        }
                      >
                        {tx`You added “${learned.added}” to a flow Claude wrote. Should every flow do it? The rule: ${learned.rule}.`}
                      </Banner>
                    </div>
                  )}
                  {stepGone && (
                    <div className={styles.banner}>
                      <Banner
                        tone="warn"
                        icon="warning"
                        actions={
                          <>
                            <PickEndpoint
                              label="Choose an Endpoint"
                              onPick={(e) =>
                                void flush()
                                  .then(() => writeRoutes(path, [{ step: index, to: e }]))
                                  .catch(failed("Update the Route"))
                              }
                            />
                            {maybeAgentsService() && file && (
                              <Button
                                size="small"
                                icon="agent-claude"
                                onClick={() =>
                                  void tellFrom(
                                    `flow:${path}:${index}`,
                                    staleContext(file, gone),
                                    STALE_STEP[1]!.prompt,
                                    tx(STALE_STEP[1]!.label),
                                  ).catch(failed("Ask Claude"))
                                }
                              >
                                Ask Claude to Update It
                              </Button>
                            )}
                          </>
                        }
                      >
                        {tx`No endpoint answers ${step.method} ${shortUrl(step.url)} any more. Choose the one that replaced it.`}
                      </Banner>
                    </div>
                  )}
                  {last?.result && (
                    <>
                      <RunTrouble
                        result={last.result}
                        profile={last.run.info.steps[last.step]?.profile ?? null}
                        run={() => run()}
                      />
                      <ResultView
                        run={last.run}
                        step={last.step}
                        bare
                        passedBy={(name) => {
                          const by = steps.slice(0, index).findLastIndex((s) => s.passes.some((p) => p.name === name));
                          return by < 0 ? null : by;
                        }}
                        onAddCheck={(c: Check) => set({ ...step, checks: [...step.checks, c] })}
                      />
                    </>
                  )}
                  <div className={styles.request}>
                    <Method method={step.method} />
                    <UrlText url={step.url} />
                  </div>
                  <RequestForm
                    entry={entry}
                    step={step}
                    steps={steps}
                    signedIn={!!as && as !== SIGNED_OUT && step.as !== SIGNED_OUT && profiles.length > 0}
                    wide
                    inFlow
                    rejected={rejectedFields(lastExchange)}
                    lastBody={body}
                    onChange={set}
                    onSubmit={() => run({ only: index })}
                  />
                  <Section
                    title={<T>Checks</T>}
                    note={step.checks.length ? undefined : tx("none")}
                    actions={
                      <IconButton
                        icon="plus"
                        size="small"
                        title="Add Check"
                        onClick={() =>
                          set({
                            ...step,
                            checks: [
                              ...step.checks,
                              step.checks.some((c) => c.subject === "status")
                                ? { subject: subjects[0] ?? "", op: "isSet", value: "" }
                                : { subject: "status", op: "is", value: "200" },
                            ],
                          })
                        }
                      />
                    }
                  >
                    {step.checks.length ? (
                      <ChecksEditor
                        checks={step.checks}
                        subjects={subjects}
                        onChange={(checks) => set({ ...step, checks })}
                      />
                    ) : null}
                  </Section>
                  <PassOnEditor
                    step={step}
                    steps={steps}
                    index={index}
                    subjects={subjects}
                    onChange={(passes) => set({ ...step, passes })}
                  />
                </div>
                {view === "split" && (
                  <SourceEditor
                    value={text}
                    language="http"
                    path={path}
                    label={tx("Flow source")}
                    line={step.line}
                    onChange={change}
                    onSubmit={() => run()}
                  />
                )}
              </div>
            )}
          </SplitPanel>
        </SplitGroup>
      </div>
    </div>
  );
}
