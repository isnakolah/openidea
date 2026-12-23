/** Run as everyone: each endpoint as each profile, compared with the answers someone accepted. */
import clsx from "clsx";
import { useMemo, useState } from "react";
import { tx } from "@/platform/i18n";
import { STATUS_CODES } from "@/platform/statusCodes";
import type { EditorInput } from "@/workbench/contributions";
import { Button, EmptyState, Icon, Spinner, T } from "@/ui";
import { formatMs } from "../../format";
import { routeName } from "../cover";
import { failed } from "../create";
import { openFlow } from "../open";
import { entries, loadApi, flowsDir, useApi } from "../project";
import { acceptGrid, cellKey, everyoneFlow, runAsEveryone, stopEveryone, unexpected, useEveryone } from "../send";
import { SIGNED_OUT } from "../setup";
import { useRuns } from "../runs";
import { slug } from "../flowFile";
import { readText, writeText } from "../files";
import { Banner, Host, Method } from "./Parts";
import { ResultView } from "./ResultView";
import styles from "./Tabs.module.css";

export const personName = (profile: string) => (profile === SIGNED_OUT ? tx("Signed out") : profile);

export function EveryoneEditor({ input }: { input: EditorInput }) {
  const title = (input.data as { title?: string } | undefined)?.title ?? "";
  const grid = useEveryone((s) => s.grids[title]);
  const expected = useApi((s) => s.setup?.everyone);
  const [shown, setShown] = useState<string | null>(null);
  const runs = useRuns((s) => s.runs);
  const wrong = useMemo(() => (grid ? unexpected(grid, expected) : []), [grid, expected]);
  const accepted = !!grid && grid.routes.some((r) => expected?.[r]);
  const exchange = shown ? (grid?.cells[shown]?.exchange ?? null) : null;
  const shownRun = exchange ? runs.find((r) => r.results.some((x) => x?.exchange === exchange)) : undefined;
  const shownStep = shownRun?.results.findIndex((r) => r?.exchange === exchange) ?? -1;
  if (!grid) return <EmptyState icon="api-person" title="Run these endpoints as everyone from the Endpoints window" />;
  const list = () => grid.routes.flatMap((r) => entries().find((e) => routeName(e) === r) ?? []);
  const save = async () => {
    let path = `${flowsDir()}/${slug(title)}.http`;
    // oxlint-disable-next-line no-await-in-loop -- the first name that is free
    for (let n = 2; (await readText(path)) !== null; n++) path = `${flowsDir()}/${slug(title)}-${n}.http`;
    await writeText(path, everyoneFlow(grid));
    await loadApi();
    openFlow(path);
  };
  const first = wrong[0];
  return (
    <div className={styles.tab} data-api-everyone={title}>
      <div className={styles.head}>
        <Icon name="api-person" size={16} className={styles.mark} />
        <span className={styles.title}>{title}</span>
        <span className={styles.note}>
          {grid.running && <Spinner size={12} />}{" "}
          {tx`${grid.routes.length} endpoints, ${grid.profiles.length} profiles, ${formatMs(grid.totalMs)}`}
        </span>
        <Host />
        <Button icon="api-flow" disabled={grid.running} onClick={() => void save().catch(failed("Save as Flow"))}>
          Save as Flow
        </Button>
        {grid.running ? (
          <Button onClick={() => stopEveryone(title)}>Stop</Button>
        ) : (
          <Button variant="primary" onClick={() => void runAsEveryone(title, list())}>
            Run
          </Button>
        )}
      </div>
      <div className={styles.scroll}>
        {first && (
          <div className={styles.banner}>
            <Banner
              tone="bad"
              icon="error"
              actions={
                <>
                  <Button size="small" onClick={() => setShown(cellKey(first.route, first.profile))}>
                    Open Response
                  </Button>
                  <Button
                    size="small"
                    disabled={grid.running}
                    onClick={() => void acceptGrid(grid).catch(failed("Accept as Expected"))}
                  >
                    Accept as Expected
                  </Button>
                </>
              }
            >
              {wrong.length > 1
                ? tx`${wrong.length} answers changed, the first for ${first.route} as ${personName(first.profile)}.`
                : first.now < 400 && first.was >= 400
                  ? tx`${personName(first.profile)} can now use ${first.route}, which used to answer ${first.was}.`
                  : tx`${first.route} as ${personName(first.profile)} answered ${first.now}, not ${first.was}.`}
            </Banner>
          </div>
        )}
        <table className={styles.grid}>
          <thead>
            <tr>
              <th scope="col">
                <T>Endpoint</T>
              </th>
              {grid.profiles.map((p) => (
                <th key={p} scope="col">
                  {personName(p)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {grid.routes.map((route) => {
              const [method = "", path = ""] = route.split(" ");
              return (
                <tr key={route}>
                  <th scope="row">
                    <span className={styles.gridRoute}>
                      <Method method={method} className={styles.stepVerb} />
                      <span className={styles.gridPath}>{path}</span>
                    </span>
                  </th>
                  {grid.profiles.map((profile) => {
                    const key = cellKey(route, profile);
                    const cell = grid.cells[key];
                    const was = expected?.[route]?.[profile];
                    const bad = cell?.status != null && was !== undefined && was !== cell.status;
                    return (
                      <td key={profile}>
                        {!cell ? (
                          <span className={styles.was}>{grid.running ? "…" : ""}</span>
                        ) : (
                          <button
                            type="button"
                            className={clsx(
                              styles.cell,
                              cell.status != null && cell.status < 300 && styles.cellOk,
                              (bad || (cell.status ?? 0) >= 500) && styles.cellWrong,
                            )}
                            disabled={!cell.exchange}
                            aria-pressed={shown === key}
                            title={cell.error ?? (cell.status != null ? STATUS_CODES[cell.status] : undefined)}
                            onClick={() => setShown(shown === key ? null : key)}
                          >
                            {cell.status ?? tx("not sent")}
                            {bad && <span className={styles.was}>{tx`was ${was}`}</span>}
                          </button>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
        {shownRun ? (
          <ResultView run={shownRun} step={shownStep} />
        ) : (
          <p className={styles.foot}>
            <T>
              Each request starts with its own data, made by the default profile, so one result can't affect the next.
            </T>{" "}
            {!accepted && !grid.running && (
              <button
                type="button"
                className={styles.linkButton}
                onClick={() => void acceptGrid(grid).catch(failed("Accept as Expected"))}
              >
                <T>Accept these answers as the expected ones</T>
              </button>
            )}
          </p>
        )}
      </div>
    </div>
  );
}
