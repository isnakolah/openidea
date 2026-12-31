/** A `.http` file in its tab: a flow or a list of requests, as a form or as its source (`children`). */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { tx } from "@/platform/i18n";
import { useProject } from "@/platform/project";
import { Button, Icon, IconButton, showContextMenu, T, type MenuItem } from "@/ui";
import { editorService, maybeAgentsService, opensInSource, type EndpointEntry } from "@/workbench/contributions";
import { useEndpoints } from "../../endpointsWindow/store";
import { effectiveEnvironment, ensureEnvironmentsLoaded, useHttpClient } from "../../store";
import { resultContext, staleContext, stepContext, tellFrom } from "../claude";
import { endpointOf, goneSteps, moveUrl, routeName } from "../cover";
import { failed } from "../create";
import { debugFlowStep } from "../debug";
import { environmentItems } from "../environmentMenu";
import { writeText } from "../files";
import { outcome, rerunFrom, stepRuns } from "../flowRun";
import { shortUrl } from "../form";
import { covers } from "../good";
import { editHttp, httpDoc, redoHttp, revealStep, undoHttp, useHttpDoc, type HttpDoc } from "../httpDoc";
import { addStep, changeStep, makeFlow, moveStepTo, removeStep, setFlow, type Edits } from "../httpEdit";
import { formProblem, parseHttp, type HttpFile, type HttpProblem } from "../httpFile";
import { copyStepAsCurl, runHttp, stopHttp } from "../httpRun";
import { addRule, justThisOnce, lesson, useKeptFlows } from "../learn";
import { openRequest, openSaveTest, selectStep, showRuns, tookView, useAskedView, useFlowStep } from "../open";
import { reloadFile, useApi, type ApiFile } from "../project";
import { useRuns } from "../runs";
import { profileFor, sendAs, useSendAs } from "../send";
import { SIGNED_OUT } from "../setup";
import { addEndpoint } from "../typed";
import { writeRoutes } from "../upkeep";
import { valuesOf } from "../values";
import { keepView, openingView, setFormShown, type View } from "../view";
import { AddStep } from "./AddStep";
import { AnswerPanel } from "./AnswerPanel";
import { ANY_STEP, FAILED_STEP, STALE_STEP } from "./asking";
import { EditorFrame, Status, Times, ViewSwitch } from "./EditorFrame";
import { Banner, Host, parts, ProfilePicker, Section, useStateFor, type Asking } from "./Parts";
import { PickEndpoint } from "./PickEndpoint";
import { StepList } from "./StepList";
import type { StepsDoc, Written } from "./stepsDoc";
import { onEditorKeys, useFailedStep, useOpenStep } from "./useSteps";
import styles from "./Editor.module.css";

const fileName = (path: string) => path.slice(path.lastIndexOf("/") + 1);
/** `order-refunds.http` is "Order refunds". */
const titleOf = (path: string) =>
  fileName(path)
    .replace(/\.\w+$/, "")
    .replace(/[-_.]+/g, " ")
    .trim()
    .replace(/^./, (c) => c.toUpperCase());

/** Saved and known to the project, for what reads the file rather than the open text. */
async function settle(path: string): Promise<void> {
  const doc = httpDoc(path);
  if (!doc) return;
  await writeText(path, doc.text);
  await reloadFile(path);
}

function write(path: string, make: (file: HttpFile) => Edits): boolean {
  const doc = httpDoc(path);
  const edits = doc && make(doc.file);
  if (!edits) return false;
  return !edits.length || editHttp(path, edits);
}

function FlowTitle({ path, title, text }: { path: string; title: string; text: string }) {
  const [typed, setTyped] = useStateFor<string | null>(text, null);
  return (
    <input
      className={styles.title}
      aria-label={tx("Flow name")}
      title={path}
      value={typed ?? title}
      onChange={(e) => {
        setTyped(e.target.value);
        write(path, (file) => setFlow(file, { title: e.target.value }));
      }}
    />
  );
}

function Page({
  path,
  live,
  view,
  problem,
  onView,
  children,
}: {
  path: string;
  live: HttpDoc | null;
  view: View;
  /** Why there is no form. */
  problem: HttpProblem | null;
  onView: (view: View) => void;
  children: ReactNode;
}) {
  const file = live?.file ?? EMPTY;
  const text = live?.text ?? "";
  const { steps } = file;
  const root = useProject((s) => s.project?.root ?? "");
  const known = useApi((s) => s.flows.find((f) => f.path === path) ?? s.files.find((f) => f.path === path));
  const inFlows = useApi((s) => s.flows.some((f) => f.path === path));
  const profiles = useApi((s) => s.profiles);
  const fallback = useApi((s) => s.setup?.defaultProfile ?? null);
  const address = useApi((s) => s.address);
  const rules = useApi((s) => s.rules);
  const chosen = useSendAs((s) => s.by[path] ?? null);
  const selected = useFlowStep((s) => s.byPath[path]);
  const runs = useRuns((s) => s.runs);
  const exchanges = useRuns((s) => s.exchanges);
  const sending = useRuns((s) => s.sending[path] !== undefined);
  const environment = useHttpClient(() => effectiveEnvironment(path));
  const hasEnvironments = useHttpClient((s) => (s.environments[path]?.length ?? 0) > 0);
  const endpoints = useEndpoints((s) => s.endpoints);
  const kept = useKeptFlows((s) => s.text[path]);
  const [written, setWritten] = useState<Written | null>(null);
  const isFlow = file.title !== null || inFlows;
  const title = file.title ?? titleOf(path);
  const all = useMemo(() => endpoints.map((e) => e.entry), [endpoints]);
  const gone = useMemo(() => (isFlow && all.length ? goneSteps(file, all) : []), [isFlow, file, all]);
  // Opened on the step that needs someone, when one does.
  const index = Math.max(0, Math.min(selected ?? gone.find((g) => !g.now)?.step ?? 0, steps.length - 1));
  const { open, onOpen } = useOpenStep(index, (at) => selectStep(path, at));
  const results = useMemo(() => stepRuns(runs, path, steps), [runs, path, steps]);
  const total = outcome(results);
  useFailedStep(results, total, (at) => onOpen(at, true));
  const values = useMemo(() => {
    const defined = [...(address ? [{ name: "host", value: address }] : []), ...file.variables];
    return steps.map((_, at) => ({ values: valuesOf(steps, at, results, exchanges, defined), steps }));
  }, [address, file, steps, results, exchanges]);
  const learned = useMemo(
    () => (kept === undefined || !isFlow ? null : lesson(kept, text, rules)),
    [kept, isFlow, text, rules],
  );
  const covered = useMemo(() => (isFlow ? covers(file, all) : []), [isFlow, file, all]);
  const asFile = useMemo<ApiFile>(
    () => ({
      path,
      rel: known?.rel ?? (path.startsWith(`${root}/`) ? path.slice(root.length + 1) : path),
      text,
      flow: file,
      title,
    }),
    [path, known?.rel, root, text, file, title],
  );

  const edit = (make: (file: HttpFile) => Edits) => write(path, make);
  const run = (options?: { only?: number; from?: number }) => void runHttp(path, options).catch(failed("Run Flow"));
  const debug = (at: number) =>
    void settle(path)
      .then(() => debugFlowStep(path, at))
      .catch(failed("Debug This Step"));
  const showSource = (at: number) => {
    selectStep(path, at);
    onView("source");
    // Once it is shown: hidden text has no place to scroll to.
    requestAnimationFrame(() => revealStep(path, at));
  };
  const doc: StepsDoc = {
    place: `flow:${path}`,
    path,
    file,
    asFile,
    results,
    exchanges,
    sending,
    edit,
    undo: () => undoHttp(path),
    redo: () => redoHttp(path),
    run,
    known: (at) => values[at]!,
    signedIn: (step) => {
      const as = chosen ?? step.as ?? file.as ?? fallback ?? profiles[0]?.name ?? null;
      return !!as && as !== SIGNED_OUT && step.as !== SIGNED_OUT && profiles.length > 0;
    },
    showSource,
    noDebug: known ? null : tx("Only files in the project's API folder can be debugged."),
  };
  const addFrom = (entry: EndpointEntry, before: number) => {
    let at = before;
    const done = edit((now) => {
      const made = addEndpoint(now, entry, before - 1);
      at = made.at;
      return made.edits;
    });
    if (done) onOpen(at, true);
  };
  const move = (from: number, to: number) => {
    edit((now) => moveStepTo(now, from, to));
    onOpen(to, open === from);
  };
  const askingOf = (at: number): Asking | null => {
    const r = results[at];
    const where = { place: `flow:${path}:${at}`, about: tx`step ${at + 1}` };
    if (gone.some((g) => g.step === at))
      return {
        ...where,
        hint: tx("With the old and the new route, and the commit that changed it."),
        context: () => staleContext(asFile, gone),
        actions: STALE_STEP,
      };
    return {
      ...where,
      hint: r?.result
        ? tx("With this step, the one before it, their SQL and log, and the handler")
        : tx("With the flow and the handler"),
      context: () => (r?.result ? resultContext(r.run, r.step) : stepContext(asFile, at)),
      actions: r?.result?.state === "failed" ? FAILED_STEP : ANY_STEP,
    };
  };
  const menuOf = (at: number): MenuItem[] => {
    const step = steps[at]!;
    const own = endpointOf(all, step.method, step.url);
    const out = step.as === SIGNED_OUT;
    return [
      { id: "run", label: "Run This Step", icon: "run", disabled: sending, run: () => run({ only: at }) },
      results[at]?.result?.state === "failed"
        ? {
            id: "from",
            label: tx`Rerun from Step ${rerunFrom(at) + 1}`,
            icon: "rerun",
            disabled: sending,
            run: () => run({ from: rerunFrom(at) }),
          }
        : { id: "from", label: "Run from Here", icon: "rerun", disabled: sending, run: () => run({ from: at }) },
      { id: "debug", label: "Debug This Step", icon: "debug", disabled: !!doc.noDebug, run: () => debug(at) },
      { kind: "separator" },
      { id: "up", label: "Move Up", disabled: at === 0, shortcut: "⌥↑", run: () => move(at, at - 1) },
      {
        id: "down",
        label: "Move Down",
        disabled: at === steps.length - 1,
        shortcut: "⌥↓",
        run: () => move(at, at + 1),
      },
      {
        id: "out",
        label: out ? "Send Signed In" : "Send Signed Out",
        run: () => void edit((now) => changeStep(now, at, { ...now.steps[at]!, as: out ? null : SIGNED_OUT })),
      },
      { kind: "separator" },
      {
        id: "handler",
        label: "Open Handler",
        icon: "external-link",
        disabled: !own,
        run: () =>
          own && void editorService().openFile(own.path, { selection: { line: own.line, col: own.col }, focus: true }),
      },
      { id: "endpoint", label: "Open Endpoint", disabled: !own, run: () => own && openRequest(own) },
      { id: "source", label: "Show Source", icon: "file-http", run: () => showSource(at) },
      { id: "curl", label: "Convert to cURL and Copy", run: () => void copyStepAsCurl(path, at) },
      { kind: "separator" },
      {
        id: "remove",
        label: "Remove Step",
        danger: true,
        shortcut: "⌫",
        run: () => {
          edit((now) => removeStep(now, at));
          onOpen(Math.max(0, at - 1), false);
        },
      },
    ];
  };
  const more = (): MenuItem[] => {
    const environments = environmentItems(path);
    const profile = profileFor(path);
    return [
      ...(isFlow
        ? ([
            {
              id: "test",
              label: "Save as Test…",
              icon: "test-pending",
              run: () => void settle(path).then(() => openSaveTest(path), failed("Save as Test")),
            },
          ] satisfies MenuItem[])
        : []),
      { id: "runs", label: "Show Waterfall", run: () => showRuns(results[index]?.run.info.id ?? null, true) },
      ...(profile
        ? ([
            {
              id: "as",
              label: "Save the Profile in the Flow",
              run: () => void edit((now) => setFlow(now, { as: profile })),
            },
          ] satisfies MenuItem[])
        : []),
      {
        id: "curl",
        label: "Convert to cURL and Copy",
        disabled: !steps.length,
        run: () => void copyStepAsCurl(path, index),
      },
      ...(environments.length ? [{ kind: "separator" } as const, ...environments] : []),
    ];
  };
  const noticesOf = (at: number): ReactNode => {
    const step = steps[at]!;
    const lost = gone.some((g) => g.step === at && g.now === null);
    return (
      <>
        {learned?.step === at && results[at]?.result?.state === "passed" && (
          <Banner
            tone="info"
            icon="agent-claude"
            actions={
              <>
                <Button
                  size="small"
                  onClick={() =>
                    void settle(path)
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
        )}
        {lost && (
          <Banner
            tone="warn"
            icon="warning"
            actions={
              <>
                <PickEndpoint
                  label="Choose an Endpoint"
                  onPick={(e) =>
                    void settle(path)
                      .then(() => writeRoutes(path, [{ step: at, to: e }]))
                      .catch(failed("Update the Route"))
                  }
                />
                {maybeAgentsService() && (
                  <Button
                    size="small"
                    icon="agent-claude"
                    onClick={() =>
                      void tellFrom(
                        `flow:${path}:${at}`,
                        staleContext(asFile, gone),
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
        )}
      </>
    );
  };
  const renamed = gone.filter((g) => g.now !== null);
  const above = (
    <>
      {renamed.length > 0 && (
        <div className={styles.above}>
          <Banner
            tone="warn"
            icon="warning"
            actions={
              <Button
                size="small"
                onClick={() =>
                  void settle(path)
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
              <div key={g.step} className={styles.moved}>
                <button type="button" className={styles.movedStep} onClick={() => onOpen(g.step, true)}>
                  {tx`Step ${g.step + 1}, ${was.title}`}
                </button>
                <code className={styles.old}>{`- ${was.method} ${was.url}`}</code>
                <code className={styles.new}>{`+ ${g.now!.method} ${moveUrl(was.url, g.now!.url)}`}</code>
              </div>
            );
          })}
        </div>
      )}
      {file.runs.map((r) => (
        <button
          key={r.line}
          type="button"
          className={styles.runLine}
          title={tx("Show Source")}
          onClick={() => onView("source")}
        >
          <Icon name="file-http" size={16} />
          <span className={parts.ellipsis}>{tx`Also runs ${r.target}`}</span>
        </button>
      ))}
    </>
  );
  const runAll = () => {
    if (steps.length) run();
  };
  // The editor this tab would focus is hidden: the steps get the keyboard instead.
  const box = useRef<HTMLDivElement>(null);
  const ready = live !== null;
  useEffect(() => {
    if (ready && view === "form" && document.activeElement === document.body)
      box.current?.querySelector<HTMLElement>('[data-step-row][tabindex="0"]')?.focus({ preventScroll: true });
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- once, when the text is there
  }, [ready]);
  return (
    <EditorFrame
      boxRef={box}
      view={view}
      data-api-flow={path}
      onKeyDown={onEditorKeys(doc, view === "form" ? open : null, runAll)}
      head={
        <>
          <Icon name={isFlow ? "api-flow" : "file-http"} size={16} className={parts.muted} />
          {isFlow ? (
            <FlowTitle path={path} title={title} text={text} />
          ) : (
            <span className={styles.title} title={path}>
              <span className={parts.ellipsis}>{fileName(path)}</span>
            </span>
          )}
          <Status total={total} steps={steps} />
          <span className={styles.gap} />
          {!isFlow && steps.length > 1 && (
            <IconButton
              icon="api-flow"
              size="small"
              title="Make a Flow"
              onClick={() => edit((now) => makeFlow(now, titleOf(path)))}
            />
          )}
          <span className={styles.host}>
            <Host />
          </span>
          {hasEnvironments && (
            <Button
              size="small"
              variant="ghost"
              title={tx("Environment")}
              aria-label={tx("Environment")}
              aria-haspopup="menu"
              onClick={(e) => showContextMenu(e, environmentItems(path))}
            >
              {environment ?? tx("No Environment")}
            </Button>
          )}
          <ProfilePicker value={chosen ?? file.as} onChange={(p) => sendAs(path, p)} />
          <ViewSwitch view={view} why={problem?.message} onChange={onView} />
          <IconButton icon="more" size="small" title="More" onClick={(e) => showContextMenu(e, more())} />
          {sending ? (
            <Button onClick={() => stopHttp(path)}>Stop</Button>
          ) : (
            <Button variant="primary" disabled={!steps.length} onClick={() => run()}>
              {total?.state === "failed" ? "Rerun" : isFlow || steps.length < 2 ? "Run" : "Run All"}
            </Button>
          )}
        </>
      }
      notices={<Times steps={steps} results={results} current={index} onSelect={(at) => onOpen(at, true)} />}
      form={
        live && (
          <StepList
            doc={doc}
            endpoints={all}
            current={index}
            open={open}
            onOpen={onOpen}
            gone={gone}
            written={written}
            menuOf={menuOf}
            askingOf={askingOf}
            noticesOf={noticesOf}
            onDebug={debug}
            onDropEndpoint={addFrom}
            above={above}
          >
            <AddStep
              file={asFile}
              place={`flow:${path}:add`}
              label={tx(
                isFlow ? "Add a step: type a path or what it does" : "Add a request: type a path or what it does",
              )}
              onEndpoint={(e) => addFrom(e, steps.length)}
              onStep={(step) => {
                const done = edit((now) => addStep(now, step));
                if (done) onOpen(steps.length, true);
                return done;
              }}
            />
            {covered.length > 0 && (
              <div className={styles.covers}>
                <Section title={<T>Covers</T>} note={String(covered.length)} open={false}>
                  {covered.map((e) => (
                    <div key={routeName(e)} className={parts.ellipsis}>
                      {routeName(e)}
                    </div>
                  ))}
                </Section>
              </div>
            )}
          </StepList>
        )
      }
      source={
        <>
          {problem && (
            <div className={styles.asSource} role="status">
              <span
                className={parts.ellipsis}
              >{tx`Shown as source. Line ${problem.line + 1}: ${problem.message}`}</span>
            </div>
          )}
          <div className={styles.text}>{children}</div>
        </>
      }
      answer={<AnswerPanel doc={doc} at={index} onWritten={setWritten} runAll={() => run()} />}
    />
  );
}

/** Nothing yet: the text editor below has not read the file. */
const EMPTY = parseHttp("");

export function HttpEditor({ path, tabId, children }: { path: string; tabId: string; children: ReactNode }) {
  const live = useHttpDoc(path);
  const asked = useAskedView((s) => s.byPath[path]);
  const problem = live && formProblem(live.file);
  const [view, setView] = useState<View>(() => (opensInSource(path) ? "source" : openingView(path)));
  const ready = live !== null;
  // Text the form can't read is shown as it is, and stays so while someone puts it right.
  const wanted = problem ? "source" : ready && asked ? asked : view;
  if (wanted !== view) setView(wanted);
  useEffect(() => {
    if (asked && ready) tookView(path);
  }, [asked, ready, path]);
  useEffect(() => void ensureEnvironmentsLoaded(path), [path]);
  const form = view === "form" && !problem;
  useEffect(() => {
    setFormShown(tabId, form);
    return () => setFormShown(tabId, false);
  }, [tabId, form]);
  return (
    <Page
      path={path}
      live={live}
      view={form ? "form" : "source"}
      problem={problem ?? null}
      onView={(next) => {
        keepView(path, next);
        setView(next);
      }}
    >
      {children}
    </Page>
  );
}
