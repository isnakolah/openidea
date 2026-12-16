/** Save as Test: the C# a flow would be, compiled and run where it belongs before it is kept. */
import { useEffect, useMemo, useRef, useState } from "react";
import clsx from "clsx";
import { tx } from "@/platform/i18n";
import { relativePath } from "@/platform/project";
import { tokenSpans } from "@/ui/tokenSpans";
import { Button, EmptyState, Icon, Spinner, SplitGroup, SplitHandle, SplitPanel, T } from "@/ui";
import { editorService, maybeAgentsService, type EditorInput } from "@/workbench/contributions";
import { formatMs } from "../../format";
import { flowContext, tellChat } from "../claude";
import { failed } from "../create";
import { openSetup } from "../open";
import { useApi } from "../project";
import {
  checkTest,
  dropTest,
  keepTest,
  otherExample,
  planTest,
  useFlowTests,
  writable,
  writeTestPrompt,
  type TestPlan,
  type TestRun,
} from "../saveTest";
import { Banner, Method, useTokens } from "./Parts";
import styles from "./Tabs.module.css";

/** The lines of each `// Step n:` in the test, 0-based and inclusive. */
export function stepRanges(code: string): { from: number; to: number }[] {
  const lines = code.split("\n");
  const starts = lines.flatMap((l, i) => (/^\s*\/\/ Step \d+\b/.test(l) ? [i] : []));
  const end = lines.findIndex((l, i) => i > (starts.at(-1) ?? 0) && /^ {4}\}/.test(l));
  return starts.map((from, i) => ({ from, to: (starts[i + 1] ?? (end < 0 ? lines.length : end)) - 1 }));
}

function Code({ code, from, to }: { code: string; from: number; to: number }) {
  const tokens = useTokens(code, "C#");
  const root = useRef<HTMLDivElement>(null);
  const lines = useMemo(() => {
    const list: { at: number; text: string }[] = [];
    let at = 0;
    for (const text of code.split("\n")) {
      list.push({ at, text });
      at += text.length + 1;
    }
    return list;
  }, [code]);
  useEffect(() => {
    root.current?.querySelector(`[data-line="${from}"]`)?.scrollIntoView({ block: "nearest" });
  }, [from]);
  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- scrolled and copied by keyboard
    <div ref={root} className={styles.code} tabIndex={0} role="region" aria-label={tx("Test source")}>
      {lines.map((l, i) => (
        <div key={l.at} data-line={i} className={clsx(styles.codeLine, i >= from && i <= to && styles.codeOn)}>
          <span>{i + 1}</span>
          <span>{tokenSpans(code, l.at, l.at + l.text.length, tokens)}</span>
        </div>
      ))}
    </div>
  );
}

function Outcome({
  run,
  label,
  ok,
  waiting,
  skipped,
  time,
}: {
  run: TestRun | null;
  label: string;
  ok: boolean;
  waiting: boolean;
  /** It never got that far. */
  skipped?: boolean;
  time?: number | null;
}) {
  return (
    <div className={styles.line}>
      {!run || run.running ? (
        waiting ? (
          <Spinner size={14} />
        ) : (
          <Icon name="api-uncovered" size={16} className={styles.mark} />
        )
      ) : skipped ? (
        <Icon name="api-uncovered" size={16} className={styles.mark} />
      ) : (
        <Icon name={ok ? "check" : "error"} size={16} className={ok ? styles.ok : styles.bad} />
      )}
      <span className={styles.lineText}>
        <T>{label}</T>
      </span>
      {ok && !skipped && time !== undefined && time !== null && <span className={styles.time}>{formatMs(time)}</span>}
    </div>
  );
}

export function SaveTestEditor({ input }: { input: EditorInput }) {
  const path = (input.data as { path?: string } | undefined)?.path ?? "";
  const file = useApi((s) => s.flows.find((f) => f.path === path));
  const [plan, setPlan] = useState<TestPlan | null | undefined>(undefined);
  const [theirs, setTheirs] = useState(false);
  const [step, setStep] = useState(0);
  const run = useFlowTests((s) => (plan ? (s.runs[plan.className] ?? null) : null));
  const checked = useRef<string | null>(null);
  const [asked, setAsked] = useState(false);
  const [example, setExample] = useState<string | null>(null);
  const kept = useRef(false);
  const text = file?.text;
  useEffect(() => {
    if (!file) return;
    void (async () => {
      const made = await planTest(file);
      if (!made) {
        const other = await otherExample();
        const { root } = useApi.getState();
        setExample(other && root ? relativePath(root, other) : null);
      }
      setPlan(made);
      if (!made || checked.current === made.code) return;
      checked.current = made.code;
      if (!(await writable(made))) return setTheirs(true);
      setTheirs(false);
      await checkTest(made, setPlan);
    })().catch(failed("Save as Test"));
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- the flow's text is what makes another test
  }, [text]);
  // Closing the tab without saving leaves the project as it was.
  const planned = plan?.path;
  useEffect(
    () => () => {
      if (planned && !kept.current) void dropTest(planned);
    },
    [planned],
  );
  const ranges = useMemo(() => stepRanges(plan?.code ?? ""), [plan]);
  if (!file || plan === undefined) return <EmptyState title={file ? "Writing the test…" : "This flow is gone"} />;
  if (!plan)
    return (
      <EmptyState
        title={example ? "Claude writes this one" : "No test to follow"}
        actions={
          <>
            {maybeAgentsService() && (
              <Button
                variant="primary"
                icon="agent-claude"
                onClick={() =>
                  void tellChat(flowContext(file), writeTestPrompt(file.rel, example)).then(() => setAsked(true))
                }
                disabled={asked}
              >
                {asked ? "Sent to the Chat" : "Ask Claude to Write It"}
              </Button>
            )}
            <Button onClick={openSetup}>Choose the Example</Button>
          </>
        }
      >
        {example
          ? tx`It follows ${example}, and is kept only if it compiles and passes.`
          : tx("Choose a test in API Setup, and flows are saved in its style.")}
      </EmptyState>
    );
  const close = () => void editorService().closeInput?.(input.key);
  const on = ranges[step];
  const ready = !!run && !run.running && run.compiles && run.passed;
  const save = () => {
    kept.current = true;
    keepTest(plan.path);
    // Closing first: it would otherwise bring the tab beside it to the front.
    close();
    void editorService().openFile(plan.path, { focus: true });
  };
  return (
    <div className={styles.tab} data-api-save-test={path}>
      <div className={styles.head}>
        <span className={styles.title}>
          <T>Save as Test</T>
        </span>
        <span className={styles.note} title={plan.rel}>
          {plan.rel.split("/").slice(-2).join("/")}
        </span>
        <Button onClick={close}>Cancel</Button>
        {run && !run.running && !ready && !theirs && (
          <Button onClick={() => void checkTest(plan, setPlan).catch(failed("Save as Test"))}>Check Again</Button>
        )}
        <Button
          variant="primary"
          disabled={!ready || theirs}
          title={ready ? undefined : tx("It's saved once it compiles and passes")}
          onClick={save}
        >
          Save
        </Button>
      </div>
      {theirs && (
        <div className={styles.banner}>
          <Banner
            tone="warn"
            icon="warning"
            actions={
              <Button size="small" onClick={() => void editorService().openFile(plan.path, { focus: true })}>
                Open Yours
              </Button>
            }
          >
            <T>
              You edited this test by hand, so it no longer follows the flow. This is what the flow would write now.
            </T>
          </Banner>
        </div>
      )}
      <div className={styles.two}>
        <SplitGroup orientation="horizontal" storageKey="openidea.api.saveTest.split">
          <SplitPanel id="code" minSize={240}>
            <Code code={plan.code} from={on?.from ?? -1} to={on?.to ?? -1} />
          </SplitPanel>
          <SplitHandle />
          <SplitPanel id="about" minSize={200} defaultSize="30%">
            <div className={styles.side}>
              <section className={styles.sideBlock}>
                <h3 className={styles.sideTitle}>
                  <T>Before it is saved</T>
                </h3>
                <Outcome run={run} label="Compiles" ok={!!run?.compiles} waiting={!theirs} />
                <Outcome
                  run={run}
                  label="Passes on the test database"
                  ok={!!run?.passed}
                  skipped={!run?.compiles}
                  time={run?.ms}
                  waiting={!theirs}
                />
                {run && !run.running && run.message && <p className={clsx(styles.under, styles.bad)}>{run.message}</p>}
              </section>
              <section className={styles.sideBlock}>
                <h3 className={styles.sideTitle}>
                  <T>Steps</T>
                </h3>
                {file.flow.steps.map((s, i) => (
                  <button
                    // oxlint-disable-next-line react/no-array-index-key -- two steps may be the same
                    key={`${i}${s.id ?? ""}`}
                    type="button"
                    className={clsx(styles.step, i === step && styles.stepOn)}
                    aria-pressed={i === step}
                    onClick={() => setStep(i)}
                  >
                    <span className={styles.stepNumber}>{i + 1}</span>
                    <Method method={s.method} className={styles.stepVerb} />
                    <span className={styles.lineText} title={s.title}>
                      {s.title}
                    </span>
                    {ready && <Icon name="check" size={16} className={styles.ok} />}
                  </button>
                ))}
              </section>
              <section className={styles.sideBlock}>
                <h3 className={styles.sideTitle}>
                  <T>Taken from your project</T>
                </h3>
                {plan.taken.map((t) => (
                  <div key={t} className={styles.line}>
                    <Icon name="check" size={16} className={styles.ok} />
                    <span className={clsx(styles.lineText, styles.mono)}>{t}</span>
                  </div>
                ))}
                <p className={styles.under}>{tx`Written like ${plan.example}`}</p>
                {plan.notes.map((n) => (
                  <p key={n} className={styles.under}>
                    {n}
                  </p>
                ))}
              </section>
              <section className={styles.sideBlock}>
                <h3 className={styles.sideTitle}>
                  <T>After saving</T>
                </h3>
                <div className={styles.line}>
                  <Icon name="check" size={16} className={styles.ok} />
                  <span className={styles.lineText}>
                    <T>Editing the flow updates this test</T>
                  </span>
                </div>
                <p className={styles.under}>
                  <T>The test stops following the flow once you edit it by hand.</T>
                </p>
              </section>
            </div>
          </SplitPanel>
        </SplitGroup>
      </div>
    </div>
  );
}
