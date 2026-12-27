/**
 * The registry page's deeper parts: the images the apps run when the registry itself cannot be read,
 * every repository past the first 50 and every tag past the first 20, what Defender for Cloud found
 * in the images, the SBOMs and signatures attached to one, and a cleanup that always lists what it
 * would delete first.
 */
import clsx from "clsx";
import { useEffect, useEffectEvent, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useTx } from "@/platform/i18n";
import type { AzEnvOverview, AzImageScans, AzRegistry, AzTag } from "@/platform/ipc";
import { Button, Checkbox, Dialog, Icon, Input, SegmentedControl, Select, tooltipAttrs } from "@/ui";
import { bytes, clockOrDay } from "../../shared/format";
import { readError } from "../api";
import { FILTER_FROM, FilterBox, filtered, ShowMore, useListFilter, usePaged } from "../band/ListTools";
import { askFirst } from "../parts/Confirm";
import { InLink } from "../parts/InLink";
import { Mark, azStateWord } from "../parts/Mark";
import { timeOf } from "../pages/numbers";
import { Card, Nothing, Pill, ReadState, useRead, type Read } from "../pages/ResourceFrame";
import { shortDigest } from "../pages/resourceModel";
import { useAzureRead } from "../pages/useAzureRead";
import type { AzPlan } from "../plans";
import { envLabel } from "../store";
import { resources } from "./api";
import { byApp, byRepository, compact, filterImages, imagesInUse, type ImageGroup, type ImageInUse } from "./images";
import { isPurgeFilter, purgeSteps } from "./plans";
import styles from "./resources.module.css";

const GROUPS = 20;
const ROWS = 25;

const at = (text: string | null | undefined) => {
  const ms = timeOf(text ?? null);
  return ms === null ? "" : clockOrDay(ms);
};

/** A group head that opens and closes, with what it holds. */
export function GroupHead({
  open,
  onToggle,
  name,
  count,
  mark,
}: {
  open: boolean;
  onToggle: () => void;
  name: string;
  count: ReactNode;
  mark?: ReactNode;
}) {
  return (
    <button type="button" className={styles.groupHead} aria-expanded={open} onClick={onToggle}>
      <Icon name="chevron-right" size={12} className={clsx(styles.chevron, open && styles.chevronOpen)} />
      {mark}
      <span className={styles.groupName} {...tooltipAttrs(name, undefined, true)}>
        {name}
      </span>
      <span className={styles.groupCount}>{count}</span>
    </button>
  );
}

/** Which groups are open: the first few, until someone opens or closes one. */
export function useOpenGroups(keys: readonly string[], firstOpen: number) {
  const [toggled, setToggled] = useState<ReadonlySet<string>>(() => new Set());
  const first = new Set(keys.slice(0, firstOpen));
  const isOpen = (key: string) => first.has(key) !== toggled.has(key);
  const toggle = (key: string) => {
    const next = new Set(toggled);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setToggled(next);
  };
  return { isOpen, toggle };
}

type Grouping = "repository" | "app";

/**
 * The images the active revisions run from `registry`, worked out from the revisions alone: what
 * the page shows when the registry cannot be read with this sign-in.
 */
export function ImagesInUse({ envs, registry }: { envs: readonly AzEnvOverview[]; registry: string }) {
  const tx = useTx();
  const all = imagesInUse(envs, registry);
  const [filter, setFilter] = useListFilter(`registry-images:${registry}`);
  const [grouping, setGrouping] = useState<Grouping>("repository");
  const images = filterImages(all, filter);
  const groups =
    grouping === "repository"
      ? byRepository(images)
      : byApp(
          images,
          envs.map((e) => e.name),
        );
  const [shown, more] = usePaged(GROUPS, `${filter}\u0000${grouping}`);
  const open = useOpenGroups(
    groups.map((g) => g.key),
    groups.length <= 8 ? groups.length : 3,
  );
  const envName = (name: string) => {
    const found = envs.find((e) => e.name === name);
    return found ? envLabel(found) : name;
  };
  return (
    <Card title={tx("Images the apps run")} sub={tx("from the active revisions, as each names its image")}>
      <div className={styles.tools}>
        {all.length > FILTER_FROM / 2 && (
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
      {all.length === 0 ? (
        <Nothing>{tx`No active revision runs an image of ${registry}.`}</Nothing>
      ) : groups.length === 0 ? (
        <Nothing>{tx("Nothing matches the filter.")}</Nothing>
      ) : (
        <>
          {groups.slice(0, shown).map((g) => (
            <div key={g.key} role="group" aria-label={g.label}>
              <GroupHead
                open={open.isOpen(g.key)}
                onToggle={() => open.toggle(g.key)}
                name={g.label}
                count={g.images.length === 1 ? tx("one image") : tx`${compact(g.images.length)} images`}
              />
              {open.isOpen(g.key) && <ImageRows group={g} envName={envName} />}
            </div>
          ))}
          <ShowMore left={groups.length - shown} step={GROUPS} onMore={more} />
        </>
      )}
    </Card>
  );
}

const IMAGE_COLUMNS = { "--columns": "minmax(0, 1fr) minmax(0, 1.6fr)" } as CSSProperties;

function ImageRows({ group, envName }: { group: ImageGroup; envName: (env: string) => string }) {
  const [shown, more] = usePaged(ROWS, group.key);
  return (
    <>
      {group.images.slice(0, shown).map((i) => (
        <ImageInUseRow key={i.image} image={i} envName={envName} />
      ))}
      <ShowMore left={group.images.length - shown} step={ROWS} onMore={more} />
    </>
  );
}

function ImageInUseRow({ image: i, envName }: { image: ImageInUse; envName: (env: string) => string }) {
  const tx = useTx();
  const name = `${i.repository}${i.tag ? `:${i.tag}` : ""}`;
  return (
    <div className={styles.row} style={IMAGE_COLUMNS}>
      <span className={styles.cell}>
        <span className={styles.mono} {...tooltipAttrs(i.image, undefined, true)}>
          {name}
        </span>
        {i.digest && <span className={styles.muted}>{shortDigest(i.digest)}</span>}
      </span>
      <ul className={styles.plain}>
        {i.runs.map((r) => {
          const since = at(r.since);
          return (
            <li key={`${r.env}/${r.revision}`} className={styles.cell}>
              <Mark state={r.state} iconOnly tip={azStateWord(r.state)} />
              <InLink to={{ page: "app", env: r.env, name: r.app }}>{`${envName(r.env)} · ${r.app}`}</InLink>
              <span className={styles.muted}>{since ? tx`${r.traffic}% · since ${since}` : tx`${r.traffic}%`}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * Every repository of the registry, a page of 100 at a time after the 50 the page read first, each
 * opening its tags; a repository with a full page of tags reads the next page on request.
 */
export function Repositories({ registry }: { registry: AzRegistry }) {
  const tx = useTx();
  const first = registry.repositories;
  const [extra, setExtra] = useState<string[]>([]);
  const [next, setNext] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useListFilter(`registry-repos:${registry.name}`);
  const [openRepo, setOpenRepo] = useState<string | null>(null);
  const known = new Set(first.map((r) => r.name));
  const names = [...first.map((r) => r.name), ...extra.filter((n) => !known.has(n))];
  const rows = filtered(names, filter, (n) => n);
  const [shown, more] = usePaged(ROWS, filter);
  // The first read stops at 50; past that, the registry lists the rest.
  const mayHaveMore = next === undefined ? first.length >= 50 : next !== null;

  const readMore = async () => {
    setBusy(true);
    setError(null);
    try {
      const last = names.at(-1) ?? null;
      const page = await resources.repositories(registry.name, next ?? last);
      setExtra((was) => [...was, ...page.names]);
      setNext(page.next);
    } catch (e) {
      setError(readError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card
      title={tx("Repositories")}
      sub={mayHaveMore ? tx`the first ${compact(names.length)}` : tx`${compact(names.length)} repositories`}
      actions={
        mayHaveMore && (
          <Button size="small" variant="ghost" disabled={busy} onClick={() => void readMore()}>
            More Repositories
          </Button>
        )
      }
    >
      {names.length > FILTER_FROM && (
        <div className={styles.tools}>
          <FilterBox value={filter} onChange={setFilter} label={tx("Filter the repositories")} />
          {filter && mayHaveMore && <span className={styles.muted}>{tx("Only the repositories read so far.")}</span>}
        </div>
      )}
      {error && <p className={styles.warnNote}>{error}</p>}
      {names.length === 0 ? (
        <Nothing>{tx("The registry has no repositories.")}</Nothing>
      ) : rows.length === 0 ? (
        <Nothing>{tx("Nothing matches the filter.")}</Nothing>
      ) : (
        <>
          {rows.slice(0, shown).map((name) => {
            const read = first.find((r) => r.name === name);
            const open = openRepo === name;
            return (
              <div key={name} role="group" aria-label={name}>
                <GroupHead
                  open={open}
                  onToggle={() => setOpenRepo(open ? null : name)}
                  name={name}
                  count={
                    read
                      ? read.tags.length >= 20
                        ? tx("20 tags or more")
                        : read.tags.length === 1
                          ? tx("one tag")
                          : tx`${read.tags.length} tags`
                      : ""
                  }
                />
                {open && <Tags registry={registry.name} repository={name} first={read?.tags ?? null} />}
              </div>
            );
          })}
          <ShowMore left={rows.length - shown} step={ROWS} onMore={more} />
        </>
      )}
    </Card>
  );
}

const TAG_COLUMNS = { "--columns": "minmax(0, 1fr) minmax(0, 1fr) 96px" } as CSSProperties;

/** A repository's tags, newest first: those read already, then a page of 50 at a time. */
function Tags({ registry, repository, first }: { registry: string; repository: string; first: AzTag[] | null }) {
  const tx = useTx();
  const [tags, setTags] = useState<AzTag[]>(first ?? []);
  const [next, setNext] = useState<string | null | undefined>(
    first ? (first.length >= 20 ? undefined : null) : undefined,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  const readMore = async () => {
    setBusy(true);
    setError(null);
    try {
      const page = await resources.tags(registry, repository, next ?? tags.at(-1)?.name ?? null);
      setTags((was) => {
        const seen = new Set(was.map((t) => t.name));
        return [...was, ...page.tags.filter((t) => !seen.has(t.name))];
      });
      setNext(page.next);
    } catch (e) {
      setError(readError(e));
    } finally {
      setBusy(false);
    }
  };
  // A repository past the first 50 has no tags read yet: read its first page when it opens.
  const readFirst = useEffectEvent(() => {
    if (first || started.current) return;
    started.current = true;
    void readMore();
  });
  useEffect(() => {
    readFirst();
  }, []);

  const mayHaveMore = next !== null;
  return (
    <div>
      {tags.map((t) => (
        <div key={t.name} className={styles.row} style={TAG_COLUMNS}>
          <span className={styles.mono}>{t.name}</span>
          <span className={styles.muted} {...tooltipAttrs(t.digest, undefined, true)}>
            {t.digest ? shortDigest(t.digest) : ""}
          </span>
          <span className={styles.muted}>{at(t.updatedTime || t.createdTime)}</span>
        </div>
      ))}
      {error && <p className={styles.warnNote}>{error}</p>}
      {busy && tags.length === 0 && <Nothing>{tx("Reading the tags…")}</Nothing>}
      {!busy && !error && tags.length === 0 && !mayHaveMore && <Nothing>{tx("No tags.")}</Nothing>}
      {mayHaveMore && (
        <div className={styles.more}>
          <Button size="small" variant="ghost" disabled={busy} onClick={() => void readMore()}>
            More Tags
          </Button>
          <span>{tx`${compact(tags.length)} read so far`}</span>
        </div>
      )}
    </div>
  );
}

const SCAN_COLUMNS = { "--columns": "minmax(0, 1fr) auto 96px" } as CSSProperties;

/** What Defender for Cloud found in the registry's images, the worst first. */
export function Scans({ name }: { name: string }) {
  const tx = useTx();
  const fresh = useRef(false);
  const page = useAzureRead(`registry-scans:${name}`, () => {
    const refresh = fresh.current;
    fresh.current = false;
    return resources.scans(name, refresh);
  });
  const read: Read<AzImageScans> = {
    value: page.value,
    error: page.error,
    busy: page.busy,
    reload: () => {
      fresh.current = true;
      page.retry();
    },
  };
  const [filter, setFilter] = useListFilter(`registry-scans:${name}`);
  const [picked, setPicked] = useState<string | null>(null);
  const [shown, more] = usePaged(ROWS, filter);
  return (
    <Card
      title={tx("Image scans")}
      sub={tx("from Microsoft Defender for Cloud")}
      actions={
        <Button size="small" variant="ghost" icon="refresh" disabled={page.busy} onClick={read.reload}>
          Read Again
        </Button>
      }
    >
      {page.error && page.value === null ? (
        <p className={styles.note}>
          {tx`Defender for Cloud's scans are not readable with this sign-in, or Defender for Containers is off: ${page.error}`}
        </p>
      ) : (
        <ReadState read={read} reading={tx("Reading the scans…")}>
          {({ images, more: truncated }) => {
            if (!images.length)
              return <Nothing>{tx("Defender for Cloud reports nothing to fix in these images.")}</Nothing>;
            const rows = filtered(images, filter, (i) =>
              [i.repository, i.digest, ...i.findings.map((f) => `${f.id} ${f.title} ${f.package ?? ""}`)].join(" "),
            );
            return (
              <>
                {images.length > FILTER_FROM && (
                  <div className={styles.tools}>
                    <FilterBox value={filter} onChange={setFilter} label={tx("Filter by repository or finding")} />
                  </div>
                )}
                {rows.slice(0, shown).map((i) => {
                  const key = `${i.repository}@${i.digest}`;
                  const open = picked === key;
                  return (
                    <div key={key} role="group" aria-label={i.repository}>
                      <button
                        type="button"
                        className={styles.rowPick}
                        style={SCAN_COLUMNS}
                        aria-pressed={open}
                        onClick={() => setPicked(open ? null : key)}
                      >
                        <span className={styles.cell}>
                          <span className={styles.mono}>{i.repository}</span>
                          <span className={styles.muted}>{shortDigest(i.digest)}</span>
                        </span>
                        <span className={styles.severities}>
                          {i.critical > 0 && (
                            <span className={styles.severityBad}>{tx`${compact(i.critical)} critical`}</span>
                          )}
                          {i.high > 0 && <span className={styles.severityBad}>{tx`${compact(i.high)} high`}</span>}
                          {i.medium > 0 && (
                            <span className={styles.severityWarn}>{tx`${compact(i.medium)} medium`}</span>
                          )}
                          {i.low > 0 && <span className={styles.severity}>{tx`${compact(i.low)} low`}</span>}
                        </span>
                        <span className={styles.muted}>{at(i.scannedAt)}</span>
                      </button>
                      {open && (
                        <ul className={clsx(styles.plain, styles.detail)}>
                          {i.findings.map((f) => (
                            <li key={f.id} className={styles.cell}>
                              <Pill tone={f.severity === "critical" || f.severity === "high" ? "warning" : "quiet"}>
                                {f.severity}
                              </Pill>
                              <span className={styles.mono}>{f.id}</span>
                              <span className={styles.muted} {...tooltipAttrs(f.title, undefined, true)}>
                                {[f.title, f.package, f.fixedIn && tx`fixed in ${f.fixedIn}`]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  );
                })}
                <ShowMore left={rows.length - shown} step={ROWS} onMore={more} />
                {truncated && <p className={styles.note}>{tx("Defender reported more findings than were read.")}</p>}
              </>
            );
          }}
        </ReadState>
      )}
    </Card>
  );
}

/** The SBOMs, signatures and reports attached to one image. */
export function Referrers({ registry, repository, digest }: { registry: string; repository: string; digest: string }) {
  const tx = useTx();
  const read = useRead(
    () => resources.referrers(registry, repository, digest),
    `referrers:${registry}:${repository}@${digest}`,
  );
  if (read.error) return <span className={styles.muted}>{tx`Could not be read: ${read.error}`}</span>;
  if (read.value === null) return <span className={styles.muted}>{tx("Reading…")}</span>;
  if (!read.value.length) return <span className={styles.muted}>{tx("No SBOM or signature is attached.")}</span>;
  return (
    <ul className={styles.plain}>
      {read.value.map((r) => (
        <li key={r.digest} className={styles.cell}>
          {r.sbom ? <Pill>{tx("SBOM")}</Pill> : <Pill tone="quiet">{tx("Artifact")}</Pill>}
          <span className={styles.mono} {...tooltipAttrs(r.artifactType, undefined, true)}>
            {r.artifactType}
          </span>
          <span className={styles.muted}>{[bytes(r.size), at(r.created)].filter(Boolean).join(" · ")}</span>
        </li>
      ))}
    </ul>
  );
}

const AGO = /^(?=\d)(\d+d)?(\d+h)?(\d+m)?$/;

/**
 * The repository and age of a cleanup. Continue runs the dry run in the terminal; the page then
 * offers the purge with the same filter.
 */
export function CleanUpDialog({
  registry,
  repositories,
  subscription,
  onClose,
  onListed,
}: {
  registry: string;
  repositories: readonly string[];
  subscription: string | null;
  onClose: () => void;
  onListed: (purge: AzPlan, repository: string) => void;
}) {
  const tx = useTx();
  const [repository, setRepository] = useState(repositories[0] ?? "");
  const [ago, setAgo] = useState("30d");
  const [keep, setKeep] = useState("5");
  const [untagged, setUntagged] = useState(false);
  const keepNumber = Number(keep);
  const hint = useId();
  const ok =
    isPurgeFilter(repository) && AGO.test(ago) && Number.isInteger(keepNumber) && keepNumber >= 0 && keepNumber <= 1000;
  const go = async () => {
    const steps = purgeSteps({ registry, repository, ago, keep: keepNumber, untagged, subscription });
    onClose();
    if (await askFirst(steps.dryRun)) onListed(steps.purge, repository);
  };
  return (
    <Dialog
      open
      title={tx`Clean up ${registry}`}
      width={520}
      onClose={onClose}
      primaryEnter
      buttons={[
        { label: "Cancel", role: "cancel" },
        { label: "List What Would Go…", role: "default", disabled: !ok, onClick: () => void go() },
      ]}
    >
      <div className={styles.dialog}>
        <p className={styles.dialogText}>
          {tx(
            "First a dry run lists the images that would be deleted, in a terminal tab. Only then can the purge itself run, with the same filter.",
          )}
        </p>
        <label className={styles.field}>
          <span>{tx("Repository")}</span>
          {repositories.length > 0 && repositories.length <= 200 ? (
            <Select
              aria-label={tx("Repository")}
              value={repository}
              onChange={setRepository}
              searchable={repositories.length > 10}
              options={repositories.map((r) => ({ value: r, label: r, verbatim: true }))}
            />
          ) : (
            <Input value={repository} onChange={(e) => setRepository(e.target.value.trim())} />
          )}
        </label>
        <label className={styles.field}>
          <span>{tx("Older than")}</span>
          <Input value={ago} onChange={(e) => setAgo(e.target.value.trim())} aria-describedby={hint} />
        </label>
        <label className={styles.field}>
          <span>{tx("Always keep the newest")}</span>
          <Input type="number" min={0} max={1000} step={1} value={keep} onChange={(e) => setKeep(e.target.value)} />
        </label>
        <Checkbox checked={untagged} onChange={setUntagged} label={tx("Also delete manifests without a tag")} />
        <p id={hint} className={styles.dialogText}>
          {tx("Ages as acr purge reads them: 30d, 2d3h, 90m.")}
        </p>
      </div>
    </Dialog>
  );
}
