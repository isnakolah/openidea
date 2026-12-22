/** A step without a window of its own: the places a search found, or a query and its rows. */
import { isAbsolutePath } from "@/platform/paths";
import { SqlText, T } from "@/ui";
import { editorService, type EditorInput } from "@/workbench/contributions";
import { useAgents } from "../store";
import { hitsOf, rowsOf, type Hit } from "./found";
import type { Step } from "./steps";
import { useFollow } from "./followStore";
import type { ToolEntry } from "./model";
import styles from "./StepPage.module.css";

export interface StepPageData {
  task: string;
  step: string;
}

function Hits({ call, root, still }: { call: ToolEntry; root: string; still?: boolean }) {
  const hits = hitsOf(call);
  if (!hits) return <pre className={styles.text}>{call.output}</pre>;
  const files = new Map<string, Hit[]>();
  for (const h of hits) files.set(h.file, [...(files.get(h.file) ?? []), h]);
  return (
    <>
      {!hits.length && (
        <p className={styles.none}>
          <T>Nothing found</T>
        </p>
      )}
      {[...files].map(([file, places]) => (
        <section key={file}>
          <h3 className={styles.file}>{file}</h3>
          {places.map((h, i) => {
            const line = (
              <>
                <span className={styles.number}>{h.line}</span>
                <span className={styles.code}>{h.text}</span>
              </>
            );
            // oxlint-disable react/no-array-index-key -- two hits can share a line
            return still ? (
              <div key={i} className={styles.hit}>
                {line}
              </div>
            ) : (
              <button
                key={i}
                type="button"
                className={styles.hit}
                onClick={() =>
                  void editorService().openFile(isAbsolutePath(file) ? file : `${root}/${file}`, {
                    ...(h.line === null ? {} : { selection: { line: h.line - 1, col: 0 } }),
                    focus: true,
                  })
                }
              >
                {line}
              </button>
            );
            // oxlint-enable react/no-array-index-key
          })}
        </section>
      ))}
    </>
  );
}

function Rows({ call }: { call: ToolEntry }) {
  const found = rowsOf(call);
  if (!found) return <pre className={styles.text}>{call.output}</pre>;
  return (
    <>
      <pre className={styles.sql}>
        <SqlText sql={found.sql} />
      </pre>
      <div className={styles.scroll}>
        <table className={styles.table}>
          <thead>
            <tr>
              {found.columns.map((c, i) => (
                // oxlint-disable-next-line react/no-array-index-key -- columns can share a name
                <th key={i}>{c}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {found.rows.map((r, i) => (
              // oxlint-disable-next-line react/no-array-index-key -- the answer has no row ids
              <tr key={i}>
                {r.map((v, j) => (
                  // oxlint-disable-next-line react/no-array-index-key
                  <td key={j}>{v}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!found.rows.length && (
        <p className={styles.none}>
          <T>No rows</T>
        </p>
      )}
      {found.more && (
        <p className={styles.none}>
          <T>There are more rows than shown</T>
        </p>
      )}
    </>
  );
}

/** What the calls of `step` found. `root`: the folder their paths are in; `still`: only to look at. */
export function StepFound({ step, root, still }: { step: Step; root: string; still?: boolean }) {
  return step.calls.map((call) => (
    <article key={call.id} className={styles.call}>
      {step.place === "find" && <h2 className={styles.query}>{call.title}</h2>}
      {call.output === null ? null : step.place === "find" ? (
        <Hits call={call} root={root} still={still} />
      ) : (
        <Rows call={call} />
      )}
    </article>
  ));
}

export function StepPage({ input }: { input: EditorInput }) {
  const { task, step: id } = input.data as StepPageData;
  const step = useFollow((s) => (s.task === task ? s.steps.find((x) => x.id === id) : undefined));
  const root = useAgents((s) => s.tasks.get(task)?.cwd ?? "");
  if (!step)
    return (
      <div className={styles.page}>
        <p className={styles.none}>
          <T>This step is no longer here</T>
        </p>
      </div>
    );
  return (
    <div className={styles.page} data-testid="step-page">
      <StepFound step={step} root={root} />
    </div>
  );
}
