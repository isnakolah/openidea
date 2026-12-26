/**
 * A container registry: its repositories and tags with their digests, and where each image runs:
 * the active revisions of every environment's apps, matched by digest wherever the image came from,
 * else by repository and tag in this registry. Read only; a digest is not secret and can be copied.
 */
import clsx from "clsx";
import { useMemo, useState, type CSSProperties } from "react";
import { useTx } from "@/platform/i18n";
import type { AzEnvOverview, AzRegistry, AzTag } from "@/platform/ipc";
import { Button, Checkbox, copyText, IconButton, tooltipAttrs } from "@/ui";
import { askLeadAbout } from "../../board/leadAsk";
import { clockOrDay, when } from "../../shared/format";
import { azure } from "../api";
import { InLink } from "../parts/InLink";
import { Mark, stateWord } from "../parts/Mark";
import { envLabel, envOverview, go, useAzure, type ResourceRoute } from "../store";
import { count, timeOf } from "./numbers";
import { Card, Facts, Nothing, PageHead, ReadState, TopRow, useEnvLabel, useRead } from "./ResourceFrame";
import {
  imageRuns,
  registryNames,
  resourcesOf,
  shortDigest,
  tagKey,
  type ImageRun,
  type ImageRuns,
} from "./resourceModel";
import styles from "./RegistryPage.module.css";

interface Row {
  repository: string;
  tag: AzTag;
  key: string;
  runs: ImageRun[];
}

export function RegistryPage({ route }: { route: ResourceRoute }) {
  const tx = useTx();
  const { env } = route;
  const label = useEnvLabel(env);
  const envs = useAzure((s) => s.overview.value?.environments ?? null);
  const extra = useAzure((s) => s.config?.registries ?? null);
  const own = useAzure((s) => resourcesOf(envOverview(s, env), "registry")[0]?.name ?? null);
  const names = useMemo(() => registryNames(envs ?? [], extra ?? []), [envs, extra]);
  const name = route.name ?? own ?? names[0] ?? null;
  const read = useRead(name ? () => azure.registry(name) : null, `registry:${name}`);
  const runs = useMemo(() => (read.value && envs ? imageRuns(read.value, envs) : null), [read.value, envs]);

  const toEnv = (next: string) => {
    const theirs = envs?.find((e) => e.name === next);
    go({ page: "registry", env: next, name: resourcesOf(theirs, "registry")[0]?.name ?? name ?? undefined });
  };

  const registry = read.value;
  const tags = registry?.repositories.reduce((n, r) => n + r.tags.length, 0) ?? 0;
  const running = runs ? [...runs.byTag.values()].filter((r) => r.length > 0).length : 0;

  const askLead = () => {
    if (!registry || !runs) return;
    const lines = [tx`Container registry ${registry.name} (${registry.loginServer}, ${registry.sku}).`];
    for (const [key, list] of runs.byTag)
      lines.push(tx`${key} runs in ${list.map((r) => `${r.env} ${r.app} ${r.revision} ${r.traffic}%`).join("; ")}.`);
    for (const r of runs.unlisted)
      lines.push(tx`${r.image} runs in ${r.env} ${r.app} ${r.revision}, a tag not listed.`);
    askLeadAbout({ label: tx`The registry ${registry.name}`, text: lines.join("\n") });
  };

  return (
    <section className={styles.page} aria-label={name ? tx`The registry ${name}` : tx("Registry")}>
      <TopRow env={env} here={tx("Registry")} onEnv={toEnv} />
      <PageHead
        title={tx("Registry")}
        name={registry?.loginServer ?? name}
        line={
          registry &&
          [
            tx`Container registry · ${registry.sku}`,
            registry.repositories.length === 1
              ? tx("One repository")
              : tx`${count(registry.repositories.length)} repositories`,
            tx`${count(tags)} tags`,
            running === 1 ? tx("one image runs") : tx`${running} images run`,
          ].join(" · ")
        }
        actions={
          <Button size="small" disabled={!registry || !runs} onClick={askLead}>
            Ask the Lead about this
          </Button>
        }
      />
      {names.length > 1 && (
        <div role="group" aria-label={tx("Registry")} className={styles.registries}>
          {names.map((n) => (
            <button
              key={n}
              type="button"
              className={styles.registry}
              aria-pressed={n === name}
              onClick={() => go({ page: "registry", env, name: n })}
            >
              {n}
            </button>
          ))}
        </div>
      )}
      {!name ? (
        <Card title={tx("Where each image runs")}>
          <Nothing>
            {tx`No container registry in ${label}. Add one outside the environments' resource groups in Azure Settings.`}
          </Nothing>
        </Card>
      ) : (
        <ReadState read={read} reading={tx("Reading the registry…")}>
          {(value) => <Images registry={value} runs={runs} envs={envs ?? []} />}
        </ReadState>
      )}
    </section>
  );
}

function Images({
  registry,
  runs,
  envs,
}: {
  registry: AzRegistry;
  runs: ImageRuns | null;
  envs: readonly AzEnvOverview[];
}) {
  const tx = useTx();
  const [idle, setIdle] = useState(false);
  const rows: Row[] = registry.repositories.flatMap((repo) =>
    repo.tags.map((tag) => {
      const key = tagKey(repo.name, tag.name);
      return { repository: repo.name, tag, key, runs: runs?.byTag.get(key) ?? [] };
    }),
  );
  const shown = idle ? rows : rows.filter((r) => r.runs.length > 0);
  const [picked, setPicked] = useState<string | null>(null);
  const selected = rows.find((r) => r.key === picked) ?? shown[0] ?? null;
  const groups = new Map<string, Row[]>();
  for (const row of shown) groups.set(row.repository, [...(groups.get(row.repository) ?? []), row]);
  const columns = {
    "--columns": `minmax(160px, 1.3fr) 96px repeat(${envs.length}, minmax(140px, 1fr))`,
  } as CSSProperties;
  return (
    <>
      <Card
        title={tx("Where each image runs")}
        sub={tx("every image an active revision runs, by tag or digest, in each environment")}
        actions={<Checkbox checked={idle} onChange={setIdle} label={tx("Show images that run nowhere")} />}
      >
        {rows.length === 0 ? (
          <Nothing>{tx("The registry has no tagged images.")}</Nothing>
        ) : shown.length === 0 ? (
          <Nothing>{tx("No active revision runs an image of this registry.")}</Nothing>
        ) : (
          <div className={styles.scroll}>
            <div role="table" aria-label={tx("Where each image runs")} className={styles.table} style={columns}>
              <div role="row" className={clsx(styles.row, styles.headRow)}>
                <span role="columnheader">{tx("Image")}</span>
                <span role="columnheader">{tx("Pushed")}</span>
                {envs.map((e) => (
                  <span role="columnheader" key={e.name}>
                    {envLabel(e)}
                  </span>
                ))}
              </div>
              {[...groups].map(([repository, list]) => (
                <div role="rowgroup" key={repository}>
                  <div role="row" className={clsx(styles.row, styles.groupRow)}>
                    <span role="cell" className={styles.repo}>
                      {repository}
                    </span>
                  </div>
                  {list.map((row) => (
                    <ImageRow
                      key={row.key}
                      row={row}
                      envs={envs}
                      selected={row === selected}
                      onPick={() => setPicked(row.key)}
                    />
                  ))}
                </div>
              ))}
            </div>
          </div>
        )}
        {runs && runs.unlisted.length > 0 && (
          <div className={styles.unlisted}>
            <span className={styles.muted}>{tx("Also running, with tags this list does not have:")}</span>
            <ul className={styles.plain}>
              {runs.unlisted.map((r) => (
                <li key={`${r.env}/${r.revision}`} className={styles.unlistedRow}>
                  <Mark state={r.state} iconOnly />
                  <span className={styles.mono}>{r.image}</span>
                  <InLink to={{ page: "app", env: r.env, name: r.app }}>{`${r.env} · ${r.app}`}</InLink>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>
      {selected && <ImageDetail row={selected} rows={rows} envs={envs} />}
    </>
  );
}

function ImageRow({
  row,
  envs,
  selected,
  onPick,
}: {
  row: Row;
  envs: readonly AzEnvOverview[];
  selected: boolean;
  onPick: () => void;
}) {
  const tx = useTx();
  const pushed = timeOf(row.tag.updatedTime) ?? timeOf(row.tag.createdTime);
  return (
    <div role="row" className={styles.row} data-selected={selected || undefined}>
      <span role="cell">
        <button
          type="button"
          className={styles.pick}
          aria-pressed={selected}
          aria-label={tx`${row.repository}:${row.tag.name}, ${row.runs.length} revisions run it`}
          onClick={onPick}
        >
          <b>{row.tag.name}</b>
          <span className={styles.digest}>{row.tag.digest ? shortDigest(row.tag.digest) : ""}</span>
        </button>
      </span>
      <span role="cell" className={styles.muted}>
        {pushed !== null ? clockOrDay(pushed) : ""}
      </span>
      {envs.map((e) => {
        const here = row.runs.filter((r) => r.env === e.name);
        return (
          <span role="cell" key={e.name} className={styles.cell}>
            {here.length === 0 ? (
              <span className={styles.nowhere} aria-label={tx("Not running")}>
                –
              </span>
            ) : (
              here.map((r) => (
                <span key={r.revision} className={styles.run}>
                  <Mark state={r.state} iconOnly tip={stateWord(r.state)} />
                  <InLink to={{ page: "app", env: e.name, name: r.app }}>{r.app}</InLink>
                  <span className={styles.muted}>{tx`${r.traffic}%`}</span>
                </span>
              ))
            )}
          </span>
        );
      })}
    </div>
  );
}

function ImageDetail({ row, rows, envs }: { row: Row; rows: readonly Row[]; envs: readonly AzEnvOverview[] }) {
  const tx = useTx();
  const { tag } = row;
  const sameDigest = tag.digest ? rows.filter((r) => r.tag.digest === tag.digest) : [row];
  const created = timeOf(tag.createdTime);
  const updated = timeOf(tag.updatedTime);
  const labelOf = (name: string) => {
    const found = envs.find((e) => e.name === name);
    return found ? envLabel(found) : name;
  };
  const image = `${row.repository}:${tag.name}`;
  return (
    <Card title={image}>
      <Facts
        rows={[
          [
            tx("Digest"),
            tag.digest ? (
              <span className={styles.digestLine}>
                <span className={styles.mono} {...tooltipAttrs(tag.digest, undefined, true)}>
                  {tag.digest}
                </span>
                <IconButton
                  icon="copy"
                  size="small"
                  title="Copy Digest"
                  data-tooltip-focus=""
                  onClick={() => void copyText(tag.digest)}
                />
              </span>
            ) : (
              "–"
            ),
          ],
          [
            tx("Tags"),
            <span className={styles.tags}>
              {sameDigest.map((r) => (
                <span key={r.key} className={styles.tag}>
                  {r.repository === row.repository ? r.tag.name : `${r.repository}:${r.tag.name}`}
                </span>
              ))}
            </span>,
          ],
          created !== null && [tx("Pushed"), when(created)],
          updated !== null && updated !== created && [tx("Updated"), when(updated)],
          [
            tx("Runs"),
            row.runs.length === 0 ? (
              tx("No active revision runs it.")
            ) : (
              <ul className={styles.plain}>
                {row.runs.map((r) => (
                  <li key={`${r.env}/${r.revision}`} className={styles.runLine}>
                    <Mark state={r.state} iconOnly />
                    <span>{labelOf(r.env)}</span>
                    <InLink to={{ page: "app", env: r.env, name: r.app }}>{r.app}</InLink>
                    <span className={styles.muted}>{tx`${r.revision} · ${r.traffic}% of traffic`}</span>
                  </li>
                ))}
              </ul>
            ),
          ],
        ]}
      />
    </Card>
  );
}
