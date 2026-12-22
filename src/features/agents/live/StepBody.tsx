/** What one step did, in place of the window it would open: its file, page, answer or output. */
import { memo, useMemo } from "react";
import { useTx } from "@/platform/i18n";
import { AnsiStream, spanStyle, type Span } from "@/ui/ansi";
import { OutputConsole } from "@/ui/OutputConsole";
import { formatDuration } from "../conversation";
import { StepFound } from "../follow/StepPage";
import type { Step } from "../follow/steps";
import { LiveCode } from "./LiveCode";
import type { Writer } from "./lines";
import { Picture } from "./Picture";
import { pictureOf, resultOf, type Result } from "./result";
import { useCodePage } from "./session";
import styles from "./Live.module.css";

/** How a command stands, in words. */
export function useResultState(): (result: Result) => string {
  const tx = useTx();
  return ({ state, exitCode, took }) => {
    if (state === "running") return tx("Running…");
    const time = took === null ? "" : formatDuration(took);
    if (state === "failed") return exitCode ? tx`Failed with exit code ${exitCode}` : tx("Failed");
    return time ? tx`Finished in ${time}` : tx("Finished");
  };
}

interface OutputLine {
  text: string;
  spans: Span[];
}

/** The end of a long output is what gets read. */
const MAX_LINES = 5_000;

function CommandBody({ step }: { step: Step }) {
  const tx = useTx();
  const stateOf = useResultState();
  const result = useMemo(() => resultOf(step), [step]);
  const lines = useMemo((): OutputLine[] => {
    if (!result.output) return [];
    const ansi = new AnsiStream();
    return result.output
      .split("\n")
      .slice(-MAX_LINES)
      .map((line) => {
        const spans = ansi.parse(line);
        return { text: spans.map((s) => s.text).join(""), spans };
      });
  }, [result.output]);
  return (
    <div className={styles.command}>
      <div className={styles.commandHead}>
        <pre className={styles.commandText}>{result.command}</pre>
        <span className={styles.commandState} data-state={result.state} role="status">
          {stateOf(result)}
        </span>
      </div>
      {lines.length > 0 ? (
        <OutputConsole
          key={step.id}
          lines={lines}
          label={tx("Output")}
          renderLine={(line) =>
            line.spans.map((span, i) => (
              // oxlint-disable-next-line react/no-array-index-key -- spans repeat; their order is the identity
              <span key={i} style={spanStyle(span)}>
                {span.text}
              </span>
            ))
          }
        />
      ) : (
        <p className={styles.note}>{result.state === "running" ? tx("Waiting for output…") : tx("No output")}</p>
      )}
    </div>
  );
}

function PageBody({ step }: { step: Step }) {
  const picture = pictureOf(step);
  if (picture)
    return (
      <div className={styles.stage}>
        <Picture image={picture} />
      </div>
    );
  return (
    <div className={styles.page}>
      {step.place === "page" && <p className={styles.address}>{step.path}</p>}
      <ol className={styles.done}>
        {step.calls.map((c) => (
          <li key={c.id}>{c.title}</li>
        ))}
      </ol>
    </div>
  );
}

interface CodeBodyProps {
  session: string;
  step: Step;
  steps: readonly Step[];
  /** Who writes here now; null once the step is done with. */
  writer: Omit<Writer, "line"> | null;
}

function CodeBody({ session, step, steps, writer }: CodeBodyProps) {
  const tx = useTx();
  const page = useCodePage(session, step, steps);
  const line = page?.last?.to ?? null;
  const name = writer?.name;
  const color = writer?.color;
  const deleted = page?.state === "deleted";
  const here = useMemo(
    () => (name === undefined || color === undefined || line === null || deleted ? null : { name, color, line }),
    [name, color, line, deleted],
  );
  if (page === undefined) return null;
  if (page === null)
    return (
      <p className={styles.note}>{step.running ? tx("Nothing is written yet") : tx("The file is no longer there")}</p>
    );
  return (
    <>
      {NOTES[page.state] && <p className={styles.codeNote}>{tx(NOTES[page.state])}</p>}
      <LiveCode step={step.id} page={page} writer={here} />
    </>
  );
}

/** What the reader looks at when it isn't the file as it is now. */
const NOTES = {
  now: undefined,
  then: "The file as this step left it. It has changed since.",
  part: "Only the lines of this step. The file has changed since.",
  deleted: "This step deleted the file.",
  unsaved: "Not saved yet.",
} as const;

export const StepBody = memo(function StepBody({ root, ...props }: CodeBodyProps & { root: string }) {
  const { step } = props;
  switch (step.place) {
    case "code":
      return <CodeBody {...props} />;
    case "page":
    case "browser":
      return <PageBody step={step} />;
    case "find":
    case "database":
    case "api":
      return (
        <div className={styles.found}>
          <StepFound step={step} root={root} />
        </div>
      );
    default:
      return <CommandBody step={step} />;
  }
});
