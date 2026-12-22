/** What the picked row of the Checks view shows: how it went, where it failed, and everything recorded for it. */
import { useEffect, useMemo, useRef } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { FailureCause, Proof, TaskCheck, TaskDetail } from "@/platform/ipc";
import { shortcutLabel } from "@/platform/keymap";
import { Button, Spinner } from "@/ui";
import { recordedTests, type RecordedTest } from "@/workbench/contributions";
import { FileLabel } from "../shared/FileLabel";
import { clock } from "../shared/format";
import { proofInFull, proofName } from "../shared/proof-name";
import { RoleFace } from "../shared/RoleFace";
import { CodeText, personLabel, Tag } from "../shared/ui";
import { openPlace } from "./checksActions";
import {
  countOf,
  findFile,
  firstFailed,
  leavesOf,
  placeOf,
  windowOf,
  type CheckRow,
  type Files,
  type FoundFile,
  type ReadRun,
  type Row,
} from "./checksModel";
import { CodeLines } from "./CodeLines";
import { ProofContent, ProofFacts } from "./ProofContent";
import { usePickedProof, useRead, type Loaded } from "./proof";
import { openTaskSubView } from "./taskViews";
import { StateIcon, stateOf } from "./TestsTree";
import { took } from "./took";
import styles from "./checks.module.css";

const CAUSE: Record<FailureCause, string> = {
  product: "The product is wrong",
  proof: "The test is wrong",
  environment: "The place it ran in is wrong",
};

/** The test of a row to look at: what failed first, or the only one there is. */
function testIn(row: Row): RecordedTest | undefined {
  const tests = row.kind === "check" ? row.children.map((c) => c.test) : [row.test];
  const leaves = leavesOf(tests);
  return firstFailed(tests) ?? (leaves.length === 1 ? leaves[0] : undefined);
}

function useSource(test: RecordedTest | undefined, run: ReadRun | null, files: Files): Loaded<FoundFile | null> {
  const place = test ? placeOf(test) : null;
  const key = place && run ? [files.root, run.proof.digest, test!.id, place.path, place.line].join("\n") : null;
  return useRead(key, () => findFile(files, place!, run!.dir));
}

/** Expected beside actual, as the diff of a failed comparison. */
function Compared({ of: { expected, actual, labels } }: { of: NonNullable<RecordedTest["comparison"]> }) {
  const tx = useTx();
  return (
    <dl className={styles.compared}>
      <div className={styles.expected}>
        <dt>{labels ? tx(labels.expected) : tx("Expected")}</dt>
        <dd>{expected}</dd>
      </div>
      <div className={styles.actual}>
        <dt>{labels ? tx(labels.actual) : tx("Actual")}</dt>
        <dd>{actual}</dd>
      </div>
    </dl>
  );
}

/** Output with the files it names as links, as a console has them. */
function Output({ lines, files, dir }: { lines: readonly string[]; files: Files; dir: string }) {
  const tx = useTx();
  const reader = recordedTests();
  const parts = useMemo(
    () =>
      lines.map((line) => {
        const out: { text: string; open?: () => void }[] = [];
        let at = 0;
        for (const { start, end, location } of reader?.links(line) ?? []) {
          if (start < at) continue;
          if (start > at) out.push({ text: line.slice(at, start) });
          out.push({ text: line.slice(start, end), open: () => void openPlace(files, location, dir) });
          at = end;
        }
        if (at < line.length || !out.length) out.push({ text: line.slice(at) });
        return out;
      }),
    [lines, reader, files, dir],
  );
  return (
    <pre className={styles.output} aria-label={tx("Output")} tabIndex={0}>
      {parts.map((line, i) => (
        // oxlint-disable-next-line react/no-array-index-key -- lines never move
        <div key={i}>
          {line.map((part, n) =>
            part.open ? (
              // oxlint-disable-next-line react/no-array-index-key -- parts of one line never move
              <button key={n} type="button" className={styles.link} onClick={part.open}>
                {part.text}
              </button>
            ) : (
              part.text
            ),
          )}
          {"\n"}
        </div>
      ))}
    </pre>
  );
}

/** One test as it went: the values, the line, the code around it and what it printed. */
function TestRun({
  test,
  run,
  source,
  files,
}: {
  test: RecordedTest;
  run: ReadRun;
  source: Loaded<FoundFile | null>;
  files: Files;
}) {
  const tx = useTx();
  const failed = test.status === "failed";
  const place = placeOf(test);
  const found = source.state === "ready" ? source.data : null;
  const line = place?.line ?? (found?.line == null ? null : found.line + 1);
  const output = useMemo(() => {
    const lines = [...test.output];
    while (lines.length && !lines.at(-1)!.trim()) lines.pop();
    return lines;
  }, [test]);
  return (
    <>
      {test.comparison && <Compared of={test.comparison} />}
      {place && (failed || found) && (
        <div className={styles.at}>
          {tx("at")}
          <FileLabel path={place.path} line={line} onOpen={() => void openPlace(files, place, run.dir)} />
        </div>
      )}
      {found && found.line !== null && (
        <CodeLines
          path={found.path}
          text={found.text}
          windows={[windowOf(found.text, found.line, test.name)]}
          hit={failed ? found.line : null}
          label={tx("The code of the test")}
        />
      )}
      {output.length > 0 ? (
        <Output lines={output} files={files} dir={run.dir} />
      ) : (
        test.durationMs !== undefined &&
        !failed && <p className={styles.quiet}>{tx`Passed in ${took(test.durationMs)}`}</p>
      )}
    </>
  );
}

function Head({
  row,
  name,
  test,
  run,
  source,
  detail,
  files,
}: {
  row: Row;
  name: string;
  test: RecordedTest | undefined;
  run: ReadRun | null;
  source: Loaded<FoundFile | null>;
  detail: TaskDetail;
  files: Files;
}) {
  const tx = useTx();
  const place = test && placeOf(test);
  const found = source.state === "ready" ? source.data : null;
  const ready = detail.workspace.state === "ready";
  const debuggable = ready && !!found && found.line !== null;
  const spent = row.kind === "test" ? row.test.durationMs : undefined;
  return (
    <header className={styles.head}>
      <StateIcon state={stateOf(row)} />
      <h2 className={row.kind === "test" ? styles.mono : undefined}>
        {row.kind === "check" ? <CodeText>{name}</CodeText> : name}
      </h2>
      {spent !== undefined && <span className={styles.quiet}>{took(spent)}</span>}
      {place && run && (
        <span className={styles.buttons}>
          <Button
            size="small"
            icon="debug"
            disabled={!debuggable}
            title={
              ready
                ? tx("Debugs this test in the task’s own checkout")
                : tx("The task’s checkout is not on this machine")
            }
            onClick={() =>
              void executeAction("factory.checks.debug", { task: detail.card.id, path: found!.path, line: found!.line })
            }
          >
            Debug This Test
          </Button>
          <Button
            size="small"
            title={[tx("Jump to Source"), shortcutLabel("view.jumpToSource", "F4")].filter(Boolean).join("  ")}
            onClick={() => void openPlace(files, place, run.dir)}
          >
            Jump to Source
          </Button>
        </span>
      )}
    </header>
  );
}

/** Who ran it and what they wrote about it. */
function Said({ row, detail }: { row: CheckRow; detail: TaskDetail }) {
  const tx = useTx();
  const { check, state } = row;
  const ran = state !== "notRun";
  const by = ran ? check.by : null;
  const member = by ? detail.people.find((p) => p.name === by) : undefined;
  return (
    <>
      <div className={styles.facts}>
        {check.test && <span>{tx`Its test: ${check.test}`}</span>}
        {check.untested && <span>{tx`No test: ${check.untested}`}</span>}
        {by && (
          <span className={styles.who}>
            {member && <RoleFace role={member.role} size={16} />}
            {check.atMs ? `${personLabel(by, member)}, ${clock(check.atMs)}` : personLabel(by, member)}
          </span>
        )}
        {ran && check.cause && (
          <Tag tone={check.cause === "product" ? "danger" : "warning"}>{tx(CAUSE[check.cause])}</Tag>
        )}
      </div>
      {!ran && <p className={styles.quiet}>{tx("It has not run on the newest candidate yet")}</p>}
      {state === "running" && <p className={styles.quiet}>{tx("A Tester is running it now")}</p>}
      {ran && (check.note || check.expected) && (
        <dl className={styles.said}>
          {check.note && (
            <>
              <dt>{state === "failed" ? tx("What happened") : tx("Note")}</dt>
              <dd>
                <CodeText>{check.note}</CodeText>
              </dd>
            </>
          )}
          {check.expected && (
            <>
              <dt>{tx("What should happen")}</dt>
              <dd>
                <CodeText>{check.expected}</CodeText>
              </dd>
            </>
          )}
        </dl>
      )}
    </>
  );
}

function Recorded({ proof, listed }: { proof: Proof; listed: boolean }) {
  const section = useRef<HTMLElement>(null);
  const asked = usePickedProof((s) => s.digest === proof.digest);
  useEffect(() => {
    if (!asked) return;
    section.current?.scrollIntoView?.({ block: "start" });
    section.current?.focus({ preventScroll: true });
    usePickedProof.setState({ digest: null });
  }, [asked]);
  return (
    <section ref={section} className={styles.proof} tabIndex={-1} aria-label={proofName(proof)}>
      <h3 title={proofInFull(proof)}>{proofName(proof)}</h3>
      <ProofFacts proof={proof} />
      <ProofContent proof={proof} listed={listed} />
    </section>
  );
}

/** Pictures and measurements first, the runs last; the same evidence once. */
const proofsOf = (check: TaskCheck): Proof[] =>
  check.proof
    .filter((p, i, all) => all.findIndex((q) => q.digest === p.digest) === i)
    .sort((a, b) => Number(a.kind === "log") - Number(b.kind === "log"));

export function RowPane({
  detail,
  row,
  runs,
  files,
}: {
  detail: TaskDetail;
  row: Row;
  runs: ReadonlyMap<string, ReadRun>;
  files: Files;
}) {
  const tx = useTx();
  const test = testIn(row);
  const source = useSource(test, row.run, files);
  const group = row.kind === "test" && row.children.length > 0 ? countOf([row]) : null;
  const check = row.check;
  return (
    <div className={styles.pane}>
      <Head
        row={row}
        name={row.kind === "check" ? row.check.text : row.test.name}
        test={test}
        run={row.run}
        source={source}
        detail={detail}
        files={files}
      />
      {row.kind === "check" && <Said row={row} detail={detail} />}
      {row.kind === "test" && check && (
        <div className={styles.proves}>
          <span>{tx("Proves")}</span>
          <button type="button" className={styles.link} onClick={() => void openTaskSubView(detail.card.id, null)}>
            {check.text}
          </button>
        </div>
      )}
      {group && (
        <p className={styles.quiet}>
          {group.failed ? tx`${group.passed} passed, ${group.failed} failed` : tx`${group.passed} passed`}
        </p>
      )}
      {test && row.run && (
        <>
          {(row.kind === "check" || group) && <h3 className={styles.mono}>{test.name}</h3>}
          {source.state === "loading" && placeOf(test) ? (
            <Spinner size={16} />
          ) : (
            <TestRun test={test} run={row.run} source={source} files={files} />
          )}
        </>
      )}
      {row.kind === "check" && row.state === "notRun" && row.check.proof.length > 0 && row.check.candidate && (
        <p className={styles.quiet}>{tx`Recorded on candidate ${row.check.candidate}, before this one`}</p>
      )}
      {row.kind === "check" &&
        proofsOf(row.check).map((p) => <Recorded key={p.digest} proof={p} listed={runs.has(p.digest)} />)}
    </div>
  );
}
