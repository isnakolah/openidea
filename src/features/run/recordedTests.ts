/** Test runs made elsewhere (a task's Tester), read with the parsers of the test tree. */
import { stripAnsi } from "@/ui/ansi";
import type { RecordedRun, RecordedTest, RecordedTestReader } from "@/workbench/contributions";
import { findOutputLinks } from "./links";
import { openTarget } from "./navigate";
import { createTestParser, nodeDuration, nodeStatus, parseAll, TestResults, type TestNode } from "./testing";
import { nodeComparison } from "./testing/comparison";

function recorded(node: TestNode): RecordedTest {
  const status = nodeStatus(node);
  return {
    id: node.id,
    name: node.name,
    path: node.path,
    status: status === "running" ? null : status,
    durationMs: nodeDuration(node),
    children: node.children.map(recorded),
    output: node.output,
    comparison: status === "failed" && node.children.length === 0 ? nodeComparison(node) : null,
    location: node.location ?? null,
  };
}

export function readRecorded(command: string, output: string, exitCode: number | null): RecordedRun {
  const results = new TestResults();
  results.apply(parseAll(createTestParser({ kind: "shell", command, args: [] }), stripAnsi(output)));
  results.finish(exitCode);
  const { passed, failed, skipped } = results.counts();
  return { tests: results.roots.map(recorded), passed, failed, skipped, durationMs: results.totalDurationMs() };
}

export const recordedTestReader: RecordedTestReader = {
  read: readRecorded,
  links: (line) =>
    findOutputLinks(line).flatMap((l) =>
      l.kind === "file" ? [{ start: l.start, end: l.end, location: l.target }] : [],
    ),
  open: (location, cwd) => openTarget(location, cwd),
};
