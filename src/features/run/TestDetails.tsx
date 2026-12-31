/** What a test did, and links to it, to the code it covers and to every line its output names. */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { onServerSettled } from "@/editor/lsp/availability";
import { tx } from "@/platform/i18n";
import { basename, useProject } from "@/platform/project";
import { maybeFlowTests, type FlowTest } from "@/workbench/contributions";
import { ConsoleView } from "./ConsoleView";
import { openTarget } from "./navigate";
import { StatusIcon } from "./TestTreeView";
import { testConsole } from "./testConsole";
import { nodeStatus, type TestNode } from "./testing";
import { nodeDuration } from "./testing/results";
import { formatDuration } from "./testing/types";
import { coveredBy, sourceOf, useTestSources, type Covered } from "./testLinks";
import { flowOf, methodOf } from "./unitTests";
import styles from "./UnitTests.module.css";

const Link = ({ children, onClick }: { children: ReactNode; onClick: () => void }) => (
  <button type="button" className={styles.link} onClick={onClick}>
    {children}
  </button>
);

/** Opens a 0-based line. */
const open = (path: string, line: number) =>
  void openTarget({ path, line: line + 1, resolve: "path" }, useProject.getState().project?.root ?? "", true);

function TestLinks({ node }: { node: TestNode }) {
  const name = methodOf(node);
  const sources = useTestSources((s) => s.tests);
  const source = useMemo(() => (name ? sourceOf(name) : undefined), [name, sources]); // eslint-disable-line react-hooks/exhaustive-deps
  const [covers, setCovers] = useState<{ of: unknown; list: Covered[] }>({ of: null, list: [] });
  useEffect(() => {
    if (!source) return;
    let over = false;
    const ask = () => void coveredBy(source).then((list) => !over && setCovers({ of: source, list }));
    ask();
    // Before the language server has read the project it can't tell.
    const off = onServerSettled(ask);
    return () => {
      over = true;
      off();
    };
  }, [source]);
  if (!source) return null;
  const list = covers.of === source ? covers.list : [];
  return (
    <dl className={styles.links}>
      <dt>{tx("Test")}</dt>
      <dd>
        <Link onClick={() => open(source.path, source.line)}>{`${basename(source.path)}:${source.line + 1}`}</Link>
      </dd>
      {list.length > 0 && (
        <>
          <dt>{tx("Covers")}</dt>
          <dd>
            {list.map((c) => (
              <Link key={`${c.path}:${c.line}`} onClick={() => open(c.path, c.line)}>
                {c.name}
              </Link>
            ))}
          </dd>
        </>
      )}
    </dl>
  );
}

function FlowLinks({ flow, step }: { flow: FlowTest; step: number | null }) {
  const at = step === null ? undefined : flow.steps[step];
  const { endpoint } = at ?? {};
  return (
    <dl className={styles.links}>
      <dt>{tx("Flow")}</dt>
      <dd>
        <Link onClick={() => maybeFlowTests()?.open(flow.path, step ?? undefined)}>
          {at ? `${basename(flow.path)}:${at.line + 1}` : basename(flow.path)}
        </Link>
      </dd>
      {endpoint && (
        <>
          <dt>{tx("Endpoint")}</dt>
          <dd>
            <Link onClick={() => open(endpoint.path, endpoint.line)}>
              {`${basename(endpoint.path)}:${endpoint.line + 1}`}
            </Link>
          </dd>
        </>
      )}
    </dl>
  );
}

export function TestDetails({
  node,
  flows,
  error,
}: {
  node: TestNode;
  flows: readonly FlowTest[];
  /** Why the project of the node does not build. */
  error: string | null;
}) {
  const root = useProject((s) => s.project?.root ?? "");
  const model = testConsole(error ? [] : [node], error ? error.split("\n") : undefined);
  const asked = flowOf(node.id);
  const flow = asked && flows.find((f) => f.path === asked.path);
  return (
    <div className={styles.details}>
      <div className={styles.head}>
        <StatusIcon status={error ? "failed" : nodeStatus(node)} />
        <span className={styles.name} title={node.name}>
          {node.name}
        </span>
        <span className={styles.time}>{formatDuration(nodeDuration(node))}</span>
      </div>
      {flow ? <FlowLinks flow={flow} step={asked.step} /> : <TestLinks node={node} />}
      {model.size ? (
        <div className={styles.console}>
          <ConsoleView
            key={node.id}
            model={model}
            version={model.size}
            softWrap
            follow={false}
            onFollowChange={() => {}}
            cwd={root}
            aria-label={tx("Test output")}
          />
        </div>
      ) : (
        <div className={styles.none}>{tx("No output")}</div>
      )}
    </div>
  );
}
