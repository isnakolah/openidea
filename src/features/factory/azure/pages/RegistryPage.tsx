/**
 * A container registry: its repositories and tags with their digests, and where each image runs:
 * the active revisions of every environment's apps, matched by digest wherever the image came from,
 * else by repository and tag in this registry; every repository and tag past the first page, what
 * Defender found, and the SBOMs attached. A registry this sign-in cannot read shows the images the
 * apps run, from their revisions. A digest is not secret and can be copied. The one change, a
 * cleanup, lists what it would delete first and runs `az` in the terminal after asking.
 */
import clsx from "clsx";
import { useMemo, useState, type CSSProperties } from "react";
import { useTx } from "@/platform/i18n";
import type { AzEnvOverview, AzRegistry, AzTag } from "@/platform/ipc";
import { Button, Checkbox, copyText, IconButton, SegmentedControl, tooltipAttrs } from "@/ui";
import { askLeadAbout } from "../../board/leadAsk";
import { clockOrDay, when } from "../../shared/format";
import { azure } from "../api";
import { FILTER_FROM, FilterBox, filtered, ShowMore, useListFilter, usePaged } from "../band/ListTools";
import { askFirst } from "../parts/Confirm";
import { InLink } from "../parts/InLink";
import { Mark, azStateWord } from "../parts/Mark";
import type { AzPlan } from "../plans";
import { registriesInUse } from "../resources/images";
import {
  CleanUpDialog,
  GroupHead,
  ImagesInUse,
  Referrers,
  Repositories,
  Scans,
  useOpenGroups,
} from "../resources/registry";
import { envLabel, envOverview, go, useAzure, type ResourceRoute } from "../store";
import { count, timeOf } from "./numbers";
import { Card, Facts, Nothing, PageHead, ReadState, TopRow, useEnvLabel, useRead } from "./ResourceFrame";
import {
  armParts,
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
  // The registries the view knows, and those the revisions pull from.
  const names = useMemo(() => {
    const known = registryNames(envs ?? [], extra ?? []);
    for (const used of registriesInUse(envs ?? []))
      if (!known.some((n) => n.toLowerCase() === used.toLowerCase())) known.push(used);
    return known;
  }, [envs, extra]);
  const name = route.name ?? own ?? names[0] ?? null;
  const read = useRead(name ? () => azure.registry(name) : null, `registry:${name}`);
  const config = useAzure((s) => s.config);
  const subscription = useMemo(() => {
    const found = (envs ?? []).flatMap((e) => resourcesOf(e, "registry")).find((r) => r.name === name);
    return found ? armParts(found.id).subscription : null;
  }, [envs, name]);
  // A registry serves every environment: a cleanup counts as prod when a prod app runs from it.
  const prod = useMemo(() => {
    const used = runsFrom(envs ?? [], read.value);
    if (!used) return false;
    const prodEnvs = new Set((config?.environments ?? []).filter((e) => e.prod).map((e) => e.name));
    return [...used].some((e) => prodEnvs.has(e));
  }, [envs, read.value, config]);
  const [cleaning, setCleaning] = useState(false);
  const [purge, setPurge] = useState<{ plan: AzPlan; repository: string } | null>(null);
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
          <>
            <Button size="small" disabled={!registry || !runs} onClick={askLead}>
              Ask the Lead about this
            </Button>
            <Button size="small" disabled={!registry} onClick={() => setCleaning(true)}>
              Clean Up…
            </Button>
          </>
        }
      />
      {purge && name && (
        <div className={styles.purge} role="status">
          <span>
            {tx`The dry run for ${purge.repository} ran in the terminal. Read its list; the purge deletes exactly those.`}
          </span>
          <Button
            size="small"
            onClick={() => {
              const plan = purge.plan;
              void askFirst(plan, { prod }).then((ran) => {
                if (ran) setPurge(null);
              });
            }}
          >
            Delete Them…
          </Button>
          <Button size="small" variant="ghost" onClick={() => setPurge(null)}>
            Dismiss
          </Button>
        </div>
      )}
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
      ) : read.value === null && read.error ? (
        <>
          <Card title={tx("Registry")}>
            <p className={styles.note}>
              {tx`The registry ${name} is not readable with this sign-in, so its repositories and tags cannot be listed: ${read.error}`}
            </p>
          </Card>
          <ImagesInUse envs={envs ?? []} registry={name} />
        </>
      ) : (
        <ReadState read={read} reading={tx("Reading the registry…")}>
          {(value) => (
            <>
              <Images registry={value} runs={runs} envs={envs ?? []} />
              <div className={styles.columns}>
                <Repositories registry={value} />
                <Scans name={value.name} />
              </div>
            </>
          )}
        </ReadState>
      )}
      {cleaning && registry && (
        <CleanUpDialog
          registry={registry.name}
          repositories={registry.repositories.map((r) => r.name)}
          subscription={subscription}
          onClose={() => setCleaning(false)}
          onListed={(plan, repository) => setPurge({ plan, repository })}
        />
      )}
    </section>
  );
}

const GROUPS = 20;

/** The envs whose apps run an image of `registry`; `null` before it was read. */
function runsFrom(envs: readonly AzEnvOverview[], registry: AzRegistry | null): Set<string> | null {
  if (!registry) return null;
  const runs = imageRuns(registry, envs);
  const out = new Set<string>();
  for (const list of runs.byTag.values()) for (const r of list) out.add(r.env);
  for (const r of runs.unlisted) out.add(r.env);
  return out;
}

/** By repository, or by the app that runs them (an image two apps run is under both, the idle ones last). */
function groupRows(
  rows: readonly Row[],
  grouping: "repository" | "app",
  envs: readonly AzEnvOverview[],
  nowhere: string,
): Map<string, { label: string; rows: Row[] }> {
  const groups = new Map<string, { label: string; rows: Row[] }>();
  const add = (key: string, label: string, row: Row) => {
    const g = groups.get(key) ?? { label, rows: [] };
    if (!g.rows.includes(row)) g.rows.push(row);
    groups.set(key, g);
  };
  if (grouping === "repository") {
    for (const row of rows) add(row.repository, row.repository, row);
    return groups;
  }
  const order = envs.map((e) => e.name);
  const sorted = [...rows].sort((a, b) => Number(b.runs.length > 0) - Number(a.runs.length > 0));
  for (const row of sorted) {
    if (!row.runs.length) add("\u0000nowhere", nowhere, row);
    for (const r of [...row.runs].sort((a, b) => order.indexOf(a.env) - order.indexOf(b.env))) {
      const env = envs.find((e) => e.name === r.env);
      add(`${r.env}/${r.app}`, `${env ? envLabel(env) : r.env} · ${r.app}`, row);
    }
  }
  const rank = (key: string) => {
    if (key.startsWith("\u0000")) return order.length + 1;
    const at = order.indexOf(key.split("/")[0]!);
    return at < 0 ? order.length : at;
  };
  return new Map([...groups].sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b)));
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
  const [filter, setFilter] = useListFilter(`registry-tags:${registry.name}`);
  const [grouping, setGrouping] = useState<"repository" | "app">("repository");
  const shown = filtered(idle ? rows : rows.filter((r) => r.runs.length > 0), filter, (r) =>
    [r.repository, r.tag.name, r.tag.digest, ...r.runs.flatMap((run) => [run.env, run.app, run.revision])].join(" "),
  );
  const [picked, setPicked] = useState<string | null>(null);
  const selected = rows.find((r) => r.key === picked) ?? shown[0] ?? null;
  const groups = groupRows(shown, grouping, envs, tx("Runs nowhere"));
  const [groupsShown, moreGroups] = usePaged(GROUPS, `${filter}\u0000${grouping}\u0000${idle}`);
  const open = useOpenGroups([...groups.keys()], groups.size <= 8 ? groups.size : 3);
  const columns = {
    "--columns": `minmax(0, 1.3fr) 96px repeat(${envs.length}, minmax(0, 1fr))`,
  } as CSSProperties;
  return (
    <>
      <Card
        title={tx("Where each image runs")}
        sub={tx("every image an active revision runs, by tag or digest, in each environment")}
        actions={<Checkbox checked={idle} onChange={setIdle} label={tx("Show images that run nowhere")} />}
      >
        <div className={styles.tools}>
          {rows.length > FILTER_FROM && (
            <FilterBox value={filter} onChange={setFilter} label={tx("Filter by repository, tag or app")} />
          )}
          <span className={styles.grow} />
          <SegmentedControl
            aria-label={tx("Group by")}
            value={grouping}
            onChange={setGrouping}
            options={[
              { value: "repository", label: "By Repository" },
              { value: "app", label: "By App" },
            ]}
          />
        </div>
        {rows.length === 0 ? (
          <Nothing>{tx("The registry has no tagged images.")}</Nothing>
        ) : shown.length === 0 ? (
          <Nothing>
            {filter ? tx("Nothing matches the filter.") : tx("No active revision runs an image of this registry.")}
          </Nothing>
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
              {[...groups].slice(0, groupsShown).map(([key, { label: groupLabel, rows: list }]) => (
                <div role="rowgroup" key={key}>
                  <div role="row" className={clsx(styles.row, styles.groupRow)}>
                    <span role="cell" className={styles.groupCell}>
                      <GroupHead
                        open={open.isOpen(key)}
                        onToggle={() => open.toggle(key)}
                        name={groupLabel}
                        count={list.length === 1 ? tx("one image") : tx`${count(list.length)} images`}
                      />
                    </span>
                  </div>
                  {open.isOpen(key) &&
                    list.map((row) => (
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
            <ShowMore left={groups.size - groupsShown} step={GROUPS} onMore={moreGroups} />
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
      {selected && <ImageDetail registry={registry.name} row={selected} rows={rows} envs={envs} />}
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
                  <Mark state={r.state} iconOnly tip={azStateWord(r.state)} />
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

function ImageDetail({
  registry,
  row,
  rows,
  envs,
}: {
  registry: string;
  row: Row;
  rows: readonly Row[];
  envs: readonly AzEnvOverview[];
}) {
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
          !!tag.digest && [
            tx("Attached"),
            <Referrers key={tag.digest} registry={registry} repository={row.repository} digest={tag.digest} />,
          ],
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
