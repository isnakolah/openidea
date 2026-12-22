/** What the tests ran of the lines a candidate changes, file by file, with what they left out. */
import clsx from "clsx";
import { useMemo, useState } from "react";
import { useTx } from "@/platform/i18n";
import type { FactoryCoverage } from "@/platform/ipc";
import { shortcutLabel } from "@/platform/keymap";
import { Button, Icon, Spinner, Tree } from "@/ui";
import { editorService } from "@/workbench/contributions";
import { factoryClient } from "../client";
import { coverageInEditor } from "./checksActions";
import type { Files } from "./checksModel";
import { CodeLines } from "./CodeLines";
import { markOf, percentOf, windowsOf, type ChangedFile, type Covered, type Gap } from "./coverage";
import { useRead, type Loaded } from "./proof";
import { openTaskSubView } from "./taskViews";
import styles from "./checks.module.css";

const baseOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** The changed lines of a file as one bar: run, run in part, never run. */
function Bar({ file }: { file: ChangedFile }) {
  return (
    <span className={styles.bar} aria-hidden="true">
      {(
        [
          ["covered", file.covered],
          ["partial", file.partial],
          ["uncovered", file.missed],
        ] as const
      ).map(([mark, lines]) => lines > 0 && <i key={mark} className={styles[mark]} style={{ flexGrow: lines }} />)}
    </span>
  );
}

function FileRow({ file }: { file: ChangedFile }) {
  const reached = file.covered + file.partial;
  return (
    <span className={styles.fileRow} data-file={file.path}>
      <span className={styles.fileName}>
        <Icon name="file" size={14} />
        <span>{baseOf(file.path)}</span>
      </span>
      <span className={styles.measured}>
        <Bar file={file} />
        <span>{`${percentOf(reached, file.lines.length)}% (${reached}/${file.lines.length})`}</span>
      </span>
      <span>{file.branches > 0 && `${file.branches - file.branchesMissed}/${file.branches}`}</span>
    </span>
  );
}

function GapRow({ gap, onOpen }: { gap: Gap; onOpen: () => void }) {
  const tx = useTx();
  const what =
    gap.mark === "uncovered"
      ? tx("no test runs it")
      : gap.branches === 1
        ? tx("1 branch is never taken")
        : tx`${gap.branches} branches are never taken`;
  return (
    <li>
      <i aria-hidden="true" className={styles[gap.mark]} />
      <button type="button" className={styles.link} onClick={onOpen}>
        {gap.from === gap.to ? tx`Line ${gap.from + 1}` : tx`Lines ${gap.from + 1}–${gap.to + 1}`}
      </button>
      <span className={styles.quiet}>{what}</span>
    </li>
  );
}

function FilePane({
  task,
  letter,
  file,
  data,
  files,
}: {
  task: number;
  letter: string;
  file: ChangedFile;
  data: FactoryCoverage;
  files: Files;
}) {
  const tx = useTx();
  const path = `${files.top}/${file.path}`;
  const source = useRead(`${path}\n${data.atMs}`, () => factoryClient().readFile(path));
  const marks = useMemo(() => new Map(file.file.lines.map((l) => [l.line, markOf(l)])), [file]);
  const windows = useMemo(() => windowsOf(file.lines.map((l) => l.line)), [file]);
  const first = (file.gaps[0] ?? { from: file.lines[0]!.line }).from;
  const reached = file.covered + file.partial;
  return (
    <div className={styles.pane}>
      <header className={styles.head}>
        <h2 className={styles.mono} title={file.path}>
          {baseOf(file.path)}
        </h2>
        <span className={styles.quiet}>
          {file.branches === 0
            ? tx`changed lines ${reached} of ${file.lines.length}`
            : file.branchesMissed === 0
              ? tx`changed lines ${reached} of ${file.lines.length}, every branch`
              : tx`changed lines ${reached} of ${file.lines.length}, branches ${file.branches - file.branchesMissed} of ${file.branches}`}
        </span>
        <span className={styles.buttons}>
          <Button
            size="small"
            icon="toolwindow-coverage"
            title={tx("Shows this coverage in the editor and in the Coverage tool window")}
            onClick={() => void coverageInEditor(`#${task} ${letter}`, data.suite, files.top, file.path, first)}
          >
            Show in Editor
          </Button>
          <Button
            size="small"
            title={[tx("Jump to Source"), shortcutLabel("view.jumpToSource", "F4")].filter(Boolean).join("  ")}
            onClick={() => openAt(path, first)}
          >
            Jump to Source
          </Button>
        </span>
      </header>
      {source.state === "loading" ? (
        <Spinner size={16} />
      ) : source.state === "failed" ? (
        <p className={styles.quiet}>{tx("The file is not in the task’s checkout any more.")}</p>
      ) : (
        <CodeLines
          path={path}
          text={source.data}
          windows={windows}
          marks={marks}
          label={tx("The changed lines, with what the tests ran")}
        />
      )}
      <ul className={styles.legend} aria-hidden="true">
        <li>
          <i className={styles.covered} />
          {tx("Covered")}
        </li>
        <li>
          <i className={styles.partial} />
          {tx("Partly covered")}
        </li>
        <li>
          <i className={styles.uncovered} />
          {tx("Not covered")}
        </li>
      </ul>
      {file.gaps.length > 0 && (
        <section className={styles.gaps} aria-label={tx("What no test runs")}>
          <h3>{tx("What no test runs")}</h3>
          <ul>
            {file.gaps.map((gap) => (
              <GapRow
                key={gap.from}
                gap={gap}
                onOpen={() => void openTaskSubView(task, "changes", { path: file.path, line: gap.from + 1 })}
              />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

const openAt = (path: string, line: number) =>
  void editorService().openFile(path, { selection: { line, col: 0 }, focus: true });

export function CoveragePane({
  task,
  letter,
  read,
  data,
  covered,
  files,
}: {
  task: number;
  letter: string | null;
  read: Loaded<FactoryCoverage | null>;
  data: FactoryCoverage | null;
  covered: Covered | null;
  files: Files;
}) {
  const tx = useTx();
  const [picked, setPicked] = useState<string | null>(null);
  if (letter !== null && read.state === "loading")
    return (
      <div className={styles.waiting}>
        <Spinner size={18} />
      </div>
    );
  if (read.state === "failed")
    return (
      <p className={styles.empty} role="alert">
        {tx`Can't read the coverage: ${read.why}`}
      </p>
    );
  if (!data || !covered || letter === null)
    return (
      <div className={styles.empty}>
        <p>{tx("No coverage was recorded")}</p>
        <small>
          {tx("The checks keep the report a test command writes, such as lcov, JaCoCo or Cobertura. None was written.")}
        </small>
      </div>
    );
  const shown = covered.files.find((f) => f.path === picked) ?? covered.files[0];
  return (
    <div className={styles.body}>
      <div className={clsx(styles.list, styles.table)}>
        <div className={styles.columns} aria-hidden="true">
          <span>{tx("Element")}</span>
          <span>{tx("Changed lines")}</span>
          <span>{tx("Branches")}</span>
        </div>
        <Tree<ChangedFile>
          roots={covered.files}
          aria-label={tx("Changed files")}
          getKey={(f) => f.path}
          getLabel={(f) => baseOf(f.path)}
          getTooltip={(f) => f.path}
          getChildren={() => undefined}
          isExpandable={() => false}
          isOccurrence={(f) => f.gaps.length > 0}
          selected={new Set(shown ? [shown.path] : [])}
          onSelectionChange={(_, f) => f && setPicked(f.path)}
          onActivate={(f) => openAt(`${files.top}/${f.path}`, (f.gaps[0] ?? { from: f.lines[0]!.line }).from)}
          onJumpToSource={(f) => openAt(`${files.top}/${f.path}`, (f.gaps[0] ?? { from: f.lines[0]!.line }).from)}
          renderNode={(f) => <FileRow file={f} />}
          empty={<p className={styles.empty}>{tx("No changed line is in the report")}</p>}
        />
        {covered.unmeasured.length > 0 && (
          <p className={styles.unmeasured} title={covered.unmeasured.join("\n")}>
            {covered.unmeasured.length === 1
              ? tx("1 changed file is not in the report")
              : tx`${covered.unmeasured.length} changed files are not in the report`}
          </p>
        )}
      </div>
      {shown && <FilePane key={shown.path} task={task} letter={letter} file={shown} data={data} files={files} />}
    </div>
  );
}
