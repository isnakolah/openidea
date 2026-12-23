/** What the picked row of the Checks view shows: how it went, where it failed, and everything recorded for it. */
import { useEffect, useMemo, useRef, useState } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { FailureCause, Proof, TaskCheck, TaskDetail } from "@/platform/ipc";
import { shortcutLabel } from "@/platform/keymap";
import { basename } from "@/platform/project";
import { Button, Spinner, tooltipAttrs } from "@/ui";
import { recordedTests, type RecordedTest } from "@/workbench/contributions";
import { clock } from "../shared/format";
import { worded } from "../shared/hostWords";
import { withNames } from "../shared/names";
import { proofInFull, proofName } from "../shared/proof-name";
import { RoleFace } from "../shared/RoleFace";
import { CodeText, Tag } from "../shared/ui";
import { openPlace } from "./checksActions";
import {
  countOf,
  failedRow,
  findFile,
  leafRows,
  messageOf,
  placeOf,
  whoIn,
  windowOf,
  type CheckRow,
  type Files,
  type FoundFile,
  type ReadRun,
  type TestRow,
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
function testIn(row: CheckRow | TestRow): TestRow | undefined {
  const leaves = leafRows(row);
  return failedRow([row]) ?? (leaves.length === 1 ? leaves[0] : undefined);
}

function useSource(row: TestRow | undefined, files: Files): Loaded<FoundFile | null> {
  const place = row ? placeOf(row.test) : null;
  const key = place && [files.root, row!.run.proof.digest, row!.test.id, place.path, place.line].join("\n");
  return useRead(key, () => findFile(files, place!, row!.run.dir));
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
  row: { test, run },
  source,
  files,
}: {
  row: TestRow;
  source: Loaded<FoundFile | null>;
  files: Files;
}) {
  const tx = useTx();
  const failed = test.status === "failed";
  const place = placeOf(test);
  const found = source.state === "ready" ? source.data : null;
  const line = place?.line ?? (found?.line == null ? null : found.line + 1);
  const said = useMemo(() => messageOf(test, (l) => recordedTests()?.links(l) ?? []), [test]);
  const time = test.durationMs === undefined ? null : took(test.durationMs);
  const outcome =
    time === null || (!failed && test.status !== "passed")
      ? null
      : failed
        ? tx`Failed in ${time}.`
        : tx`Passed in ${time}.`;
  // One line of a message and how it ended are one line.
  const output =
    outcome === null
      ? said
      : said.length === 1
        ? [`${said[0]!.replace(/[\s.]+$/, "")}. ${outcome}`]
        : [...said, outcome];
  return (
    <>
      {test.comparison && <Compared of={test.comparison} />}
      {place && failed && (
        <p className={styles.at}>
          {tx("at")}{" "}
          <button
            type="button"
            className={styles.link}
            onClick={() => void openPlace(files, place, run.dir)}
            {...tooltipAttrs(place.path, undefined, true)}
          >
            {line === null ? basename(place.path) : `${basename(place.path)}:${line}`}
          </button>
        </p>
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
      {output.length > 0 && <Output lines={output} files={files} dir={run.dir} />}
    </>
  );
}

function Head({
  row,
  test,
  source,
  detail,
  files,
}: {
  row: CheckRow | TestRow;
  test: TestRow | undefined;
  source: Loaded<FoundFile | null>;
  detail: TaskDetail;
  files: Files;
}) {
  const tx = useTx();
  const place = test && placeOf(test.test);
  const found = source.state === "ready" ? source.data : null;
  const ready = detail.workspace.state === "ready";
  const debuggable = ready && !!found && found.line !== null;
  const spent = row.kind === "test" && !row.children.length ? row.test.durationMs : undefined;
  return (
    <header className={styles.head}>
      <StateIcon state={stateOf(row)} of={`head:${row.key}`} />
      <h2 className={row.kind === "test" ? styles.mono : undefined}>
        {row.kind === "check" ? <CodeText>{row.name}</CodeText> : row.name}
      </h2>
      {spent !== undefined && <span className={styles.quiet}>{took(spent)}</span>}
      {place && (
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
            Debug
          </Button>
          <Button
            size="small"
            title={[tx("Jump to Source"), shortcutLabel("view.jumpToSource", "F4")].filter(Boolean).join("  ")}
            onClick={() => void openPlace(files, place, test.run.dir)}
          >
            Jump to Source
          </Button>
        </span>
      )}
    </header>
  );
}

const Cause = ({ cause }: { cause: FailureCause }) => {
  const tx = useTx();
  return <Tag tone={cause === "product" ? "danger" : "warning"}>{tx(CAUSE[cause])}</Tag>;
};

/** What the Tester wrote about how a check went. */
function Written({ check: { note, expected, state } }: { check: TaskCheck }) {
  const tx = useTx();
  if (!note && !expected) return null;
  return (
    <dl className={styles.said}>
      {note && (
        <>
          <dt>{state === "failed" ? tx("What happened") : tx("Note")}</dt>
          <dd>
            <CodeText>{note}</CodeText>
          </dd>
        </>
      )}
      {expected && (
        <>
          <dt>{tx("What should happen")}</dt>
          <dd>
            <CodeText>{expected}</CodeText>
          </dd>
        </>
      )}
    </dl>
  );
}

/** Who tried a check that no test speaks for, and what they wrote. */
function Said({ row: { check, state }, detail }: { row: CheckRow; detail: TaskDetail }) {
  const tx = useTx();
  const ran = state !== "notRun";
  const by = ran ? check.by : null;
  const member = by ? detail.people.find((p) => p.name === by) : undefined;
  return (
    <>
      <div className={styles.facts}>
        {check.test && <span>{tx`Its test: ${check.test}`}</span>}
        {check.untested && <span>{tx`No test: ${withNames(check.untested)}`}</span>}
        {!check.test && !check.untested && <span>{tx("No test is named for it yet")}</span>}
        {by && (
          <span className={styles.who}>
            {member && <RoleFace role={member.role} size={16} />}
            {check.atMs ? `${whoIn(detail, by)}, ${clock(check.atMs)}` : whoIn(detail, by)}
          </span>
        )}
        {ran && check.cause && <Cause cause={check.cause} />}
      </div>
      {!ran && <p className={styles.quiet}>{tx("It has not run on the newest candidate yet")}</p>}
      {state === "running" && <p className={styles.quiet}>{tx("A Tester is running it now")}</p>}
      {ran && <Written check={check} />}
      {!ran && check.proof.length > 0 && check.candidate && (
        <p className={styles.quiet}>{tx`Recorded on candidate ${check.candidate}, before this one`}</p>
      )}
    </>
  );
}

/** The checks a test proves, each a way back to the task, with what the Tester wrote. */
function Proves({ row, detail }: { row: TestRow; detail: TaskDetail }) {
  const tx = useTx();
  return row.checks.map((check) => (
    <div key={check.id} className={styles.proves}>
      <span>{tx("Proves")}</span>
      <button type="button" className={styles.link} onClick={() => void openTaskSubView(detail.card.id, null)}>
        <CodeText>{check.text}</CodeText>
      </button>
      {check.cause && row.status === "failed" && <Cause cause={check.cause} />}
    </div>
  ));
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
    <section ref={section} className={styles.proof} tabIndex={-1} aria-label={worded(proofName(proof))}>
      <h3 title={proofInFull(proof)}>{worded(proofName(proof))}</h3>
      <ProofFacts proof={proof} />
      <ProofContent proof={proof} listed={listed} />
    </section>
  );
}

/** Pictures and measurements first, the runs last; the same evidence once. */
const inOrder = (proofs: readonly Proof[]): Proof[] =>
  proofs
    .filter((p, i, all) => all.findIndex((q) => q.digest === p.digest) === i)
    .sort((a, b) => Number(a.kind === "log") - Number(b.kind === "log"));

/**
 * The evidence shown with a row: all of a check's own; of a test that proves one what is no run, for the test
 * itself shows how that went; of a group its run. A run that was asked for is shown wherever it belongs.
 */
function useProofs(row: CheckRow | TestRow): Proof[] {
  const digest = usePickedProof((s) => s.digest);
  const [asked, setAsked] = useState<string | null>(null);
  if (digest !== null && digest !== asked) setAsked(digest);
  if (row.kind === "check") return inOrder(row.check.proof);
  return inOrder([
    ...row.checks.flatMap((c) => c.proof).filter((p) => p.kind !== "log" || p.digest === asked),
    ...(row.children.length ? [row.run.proof] : []),
  ]);
}

export function RowPane({
  detail,
  row,
  runs,
  files,
}: {
  detail: TaskDetail;
  row: CheckRow | TestRow;
  runs: ReadonlyMap<string, ReadRun>;
  files: Files;
}) {
  const tx = useTx();
  const test = testIn(row);
  const source = useSource(test, files);
  const proofs = useProofs(row);
  const group = row.kind === "test" && row.children.length > 0 ? countOf([row]) : null;
  return (
    <div className={styles.pane}>
      <Head row={row} test={test} source={source} detail={detail} files={files} />
      {row.kind === "check" ? <Said row={row} detail={detail} /> : <Proves row={row} detail={detail} />}
      {group && (
        <p className={styles.quiet}>
          {group.failed ? tx`${group.passed} passed, ${group.failed} failed` : tx`${group.passed} passed`}
        </p>
      )}
      {test && (
        <>
          {group && <h3 className={styles.mono}>{test.name}</h3>}
          {source.state === "loading" && placeOf(test.test) ? (
            <Spinner size={16} />
          ) : (
            <TestRun row={test} source={source} files={files} />
          )}
        </>
      )}
      {row.kind === "test" && row.checks.map((check) => <Written key={check.id} check={check} />)}
      {proofs.map((p) => (
        <Recorded key={p.digest} proof={p} listed={runs.has(p.digest)} />
      ))}
    </div>
  );
}
