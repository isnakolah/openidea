/** What the tests ran: the whole report in its folders, and of a file the lines a candidate changes. */
import clsx from "clsx";
import { useMemo, useState } from "react";
import { useTx } from "@/platform/i18n";
import type { FactoryCoverage } from "@/platform/ipc";
import { shortcutLabel } from "@/platform/keymap";
import { Button, fileIconName, Icon, showContextMenu, Spinner, tooltipAttrs, Tree } from "@/ui";
import { editorService } from "@/workbench/contributions";
import { factoryClient } from "../client";
import { taskName } from "../shared/names";
import { coverageInEditor } from "./checksActions";
import type { Files } from "./checksModel";
import { CodeLines } from "./CodeLines";
import {
  countsOf,
  markOf,
  reachedOf,
  shareOf,
  windowsOf,
  type Covered,
  type Gap,
  type Measured,
  type MeasuredFile,
} from "./coverage";
import { useRead, type Loaded } from "./proof";
import { openTaskSubView } from "./taskViews";
import styles from "./checks.module.css";

const Share = ({ of: [percent, of] }: { of: [string, string] }) => (
  <span>
    {percent} <span className={styles.of}>{of}</span>
  </span>
);

function MeasuredRow({ node, branches }: { node: Measured; branches: boolean }) {
  const tx = useTx();
  const counts = countsOf(node);
  return (
    <span className={styles.fileRow} data-file={node.path}>
      <span className={styles.fileName}>
        <Icon name={node.kind === "folder" ? "folder" : fileIconName(node.name)} size={16} />
        <span>{node.name}</span>
        {node.kind === "file" && node.changed && (
          <i
            className={styles.changed}
            role="img"
            aria-label={tx("Changed by this task")}
            {...tooltipAttrs(tx("Changed by this task"), undefined, true)}
          />
        )}
      </span>
      <Share of={shareOf(counts.linesCovered, counts.linesTotal)} />
      {branches && <Share of={shareOf(counts.branchesCovered, counts.branchesTotal)} />}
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

/** Where a file is opened: what no test runs, else the first line of the change. */
const lineOf = ({ changed, file }: MeasuredFile) =>
  changed?.gaps[0]?.from ?? changed?.lines[0]?.line ?? file.lines.find((l) => l.hits === 0)?.line ?? 0;

function FilePane({
  task,
  node,
  data,
  files,
}: {
  task: number;
  node: MeasuredFile;
  data: FactoryCoverage;
  files: Files;
}) {
  const tx = useTx();
  const { file, changed } = node;
  const path = `${files.top}/${node.path}`;
  const source = useRead(`${path}\n${data.atMs}`, () => factoryClient().readFile(path));
  const marks = useMemo(() => new Map(file.lines.map((l) => [l.line, markOf(l)])), [file]);
  // Of a file the task leaves alone: what no test runs in it.
  const { lines, covered, partial, branches, branchesMissed, gaps } = useMemo(
    () => changed ?? reachedOf(file.lines),
    [changed, file],
  );
  const windows = useMemo(() => {
    const missed = file.lines.filter((l) => markOf(l) !== "covered");
    return windowsOf((changed ? lines : missed.length ? missed : lines.slice(0, 12)).map((l) => l.line));
  }, [changed, file, lines]);
  const reached = covered + partial;
  return (
    <div className={styles.pane}>
      <header className={styles.head}>
        <h2 className={styles.mono} title={node.path}>
          {node.name}
        </h2>
        <span className={styles.quiet}>
          {!changed
            ? tx("not changed by this task")
            : branches === 0
              ? tx`changed lines ${reached} of ${lines.length}`
              : branchesMissed === 0
                ? tx`changed lines ${reached} of ${lines.length}, every branch`
                : tx`changed lines ${reached} of ${lines.length}, branches ${branches - branchesMissed} of ${branches}`}
        </span>
        <span className={styles.buttons}>
          <Button
            size="small"
            title={[tx("Jump to Source"), shortcutLabel("view.jumpToSource", "F4")].filter(Boolean).join("  ")}
            onClick={() => openAt(path, lineOf(node))}
          >
            Jump to Source
          </Button>
        </span>
      </header>
      {source.state === "loading" ? (
        <Spinner size={16} />
      ) : source.state === "failed" ? (
        <p className={styles.quiet}>{tx("The file is not in the task’s checkout any more.")}</p>
      ) : windows.length === 0 ? null : (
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
      {changed && gaps.length > 0 && (
        <ul className={styles.gaps} aria-label={tx("What no test runs")}>
          {gaps.map((gap) => (
            <GapRow
              key={gap.from}
              gap={gap}
              onOpen={() => void openTaskSubView(task, "changes", { path: node.path, line: gap.from + 1 })}
            />
          ))}
        </ul>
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
  /** The folders the person opened or closed; the others are open where something changed. */
  const [turned, setTurned] = useState<ReadonlyMap<string, boolean>>(new Map());
  const expanded = useMemo(() => {
    const open = new Set<string>();
    const visit = (node: Measured) => {
      if (node.kind === "file") return;
      if (turned.get(node.path) ?? node.changed) open.add(node.path);
      node.children.forEach(visit);
    };
    covered?.roots.forEach(visit);
    return open;
  }, [covered, turned]);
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
  const inTree = fileAt(covered.roots, picked);
  const shown = inTree ?? covered.files[0] ?? null;
  const { hasBranches } = data.suite;
  const jump = (node: Measured) => {
    if (node.kind === "folder") return false;
    openAt(`${files.top}/${node.path}`, lineOf(node));
    return true;
  };
  return (
    <div className={styles.body}>
      <div className={clsx(styles.list, styles.table, !hasBranches && styles.linesOnly)}>
        <div className={styles.columns} aria-hidden="true">
          <span>{tx("Element")}</span>
          <span>{tx("Line, %")}</span>
          {hasBranches && <span>{tx("Branch, %")}</span>}
        </div>
        <Tree<Measured>
          roots={covered.roots}
          aria-label={tx("Coverage")}
          getKey={(n) => n.path}
          getLabel={(n) => n.name}
          getTooltip={(n) => n.path}
          getChildren={(n) => (n.kind === "folder" ? n.children : undefined)}
          isExpandable={(n) => n.kind === "folder"}
          isOccurrence={(n) => n.kind === "file" && !!n.changed?.gaps.length}
          expanded={expanded}
          onExpandedChange={(_, n, open) => setTurned((was) => new Map(was).set(n.path, open))}
          selected={new Set(picked !== null ? [picked] : shown ? [shown.path] : [])}
          onSelectionChange={(_, n) => n && setPicked(n.path)}
          onActivate={jump}
          onJumpToSource={jump}
          onContextMenu={(n, _, e) => {
            if (n?.kind !== "file") return;
            showContextMenu(e, [
              { id: "source", label: "Jump to Source", run: () => void jump(n) },
              {
                id: "editor",
                label: "Show in Editor",
                icon: "toolwindow-coverage",
                run: () =>
                  void coverageInEditor(`${taskName(task)} ${letter}`, data.suite, files.top, n.path, lineOf(n)),
              },
            ]);
          }}
          renderNode={(n) => <MeasuredRow node={n} branches={hasBranches} />}
        />
        {covered.unmeasured.length > 0 && (
          <p className={styles.unmeasured} title={covered.unmeasured.join("\n")}>
            {covered.unmeasured.length === 1
              ? tx("1 changed file is not in the report")
              : tx`${covered.unmeasured.length} changed files are not in the report`}
          </p>
        )}
      </div>
      {shown && <FilePane key={shown.path} task={task} node={shown} data={data} files={files} />}
    </div>
  );
}

function fileAt(nodes: readonly Measured[], path: string | null): MeasuredFile | null {
  if (path === null) return null;
  for (const node of nodes) {
    const found = node.kind === "folder" ? fileAt(node.children, path) : node.path === path ? node : null;
    if (found) return found;
  }
  return null;
}
