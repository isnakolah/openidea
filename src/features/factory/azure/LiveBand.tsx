/**
 * Under the board, for the task whose Azure chip was pressed: where its merged change runs, from the
 * merge through each environment in promotion order, with what runs there now and how it does.
 */
import { tx as txOf, useTx } from "@/platform/i18n";
import type { AzEnvOverview, FactorySnapshot, TaskCard } from "@/platform/ipc";
import { Button, IconButton } from "@/ui";
import { usePaneShown } from "@/workbench/contributions";
import { askLeadAbout } from "../board/leadAsk";
import { clockOrDay } from "../shared/format";
import { nameOf, titleBeside } from "../shared/names";
import { closeBand, setBandEnv, setBandTab, useBandEnv, useBandTab, useBandTask, type BandTab } from "./band";
import { BandChanged, BandConfig, BandMap, BandRequests, BandTest } from "./band/BandSections";
import { touchedApps } from "./band/changed";
import { furthestEnv, mergedPullRequest, type Delivery, type EnvDelivery } from "./delivery";
import { useDelivery, useDeliveryReady, type DeliveryRead } from "./deliveryStore";
import { openAzure, showRun } from "./open";
import { EnvChip, EnvSwitch, envChoice, envTone } from "./parts/EnvSwitch";
import { InLink } from "./parts/InLink";
import { appState, healthState, Mark, azStateWord, type AzState } from "./parts/Mark";
import { envLabel, firing, pickEnv, useAzure, useWantOverview } from "./store";
import { msOf } from "./timeline";
import sections from "./band/sections.module.css";
import styles from "./band.module.css";

/** The band, while a task is picked for it and Azure is set up. */
export function LiveBand({ factory }: { factory: FactorySnapshot }) {
  const task = useBandTask(factory.projectId);
  const ready = useDeliveryReady();
  const card = task === null ? undefined : factory.cards.find((c) => c.id === task);
  const pr = card && ready ? mergedPullRequest(card) : null;
  if (!card || !pr) return null;
  return <Band card={card} pr={pr.id} mergeCommit={pr.mergeCommit} />;
}

const MOST_APPS = 4;

/** "ca-api--r0f3a2" → "r0f3a2": what tells revisions apart. */
const revisionShort = (name: string): string => name.split("--").at(-1) || name;

/** "120 ms", "1.6 s". */
function msText(ms: number, tx: typeof txOf): string {
  if (ms < 1000) {
    const rounded = Math.round(ms);
    return tx`${rounded} ms`;
  }
  const seconds = (ms / 1000).toFixed(1);
  return tx`${seconds} s`;
}

/** "6 800 requests, 3.1% failed, p95 1.6 s": the last hour of an environment. */
function healthText(env: AzEnvOverview, tx: typeof txOf): string | null {
  const { health } = env;
  if (!health) return null;
  if (health.requests === 0) return tx("No requests in the last hour");
  const requests = health.requests.toLocaleString();
  const share = `${((health.failed / health.requests) * 100).toFixed(1)}%`;
  const p95 = msText(health.p95Ms ?? 0, tx);
  return tx`${requests} requests, ${share} failed, p95 ${p95}`;
}

function Band({ card, pr, mergeCommit }: { card: TaskCard; pr: number; mergeCommit: string | null }) {
  const tx = useTx();
  const shown = usePaneShown();
  useWantOverview("band", shown);
  const read = useDelivery({ id: pr, mergeCommit });
  const overviewAt = useAzure((s) => s.overview.at);
  const delivery = read?.delivery ?? null;
  const furthest = delivery?.envs.findLast((e) => e.state !== "notYet") ?? null;
  const close = () => {
    closeBand();
    // The keyboard goes back to the card the band was about.
    document.querySelector<HTMLElement>(`[data-card="${card.id}"] > button`)?.focus({ preventScroll: true });
  };
  const open = () => {
    if (furthest) {
      pickEnv(furthest.name);
      void openAzure({ tab: "environments" });
    } else void openAzure({ tab: "pipelines" });
  };
  return (
    <section
      className={styles.band}
      aria-label={tx("Live in Azure")}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
        e.preventDefault();
        e.stopPropagation();
        close();
      }}
    >
      <header className={styles.head}>
        <h2 className={styles.title}>{tx("Live in Azure")}</h2>
        <span className={styles.ref}>{nameOf(card)}</span>
        <span className={styles.name}>{titleBeside(card)}</span>
        <span className={styles.grow} />
        <ReadLine read={read} overviewAt={overviewAt} />
        <Button size="small" onClick={open}>
          Open in Azure
        </Button>
        <IconButton icon="close" size="small" title="Close Live in Azure" data-tooltip-focus="" onClick={close} />
      </header>
      {delivery ? (
        <>
          <Stages card={card} pr={pr} delivery={delivery} />
          {delivery.runs.length > 0 && <Sections card={card} pr={pr} mergeCommit={mergeCommit} delivery={delivery} />}
        </>
      ) : (
        <Waiting read={read} pr={pr} />
      )}
    </section>
  );
}

function ReadLine({ read, overviewAt }: { read: DeliveryRead | null; overviewAt: number | null }) {
  const tx = useTx();
  if (read?.error) return <span className={styles.problem}>{tx`Azure DevOps could not be read: ${read.error}`}</span>;
  const at = read?.at ?? overviewAt;
  if (at === null) return null;
  const time = clockOrDay(at);
  return <span className={styles.read}>{tx`Read at ${time}`}</span>;
}

function Waiting({ read, pr }: { read: DeliveryRead | null; pr: number }) {
  const tx = useTx();
  if (read?.error) return null;
  return (
    <p className={styles.say} role="status">
      {read?.busy || !read ? tx("Reading where it runs…") : tx`No run on main comes from pull request ${pr} yet`}
    </p>
  );
}

function Stages({ card, pr, delivery }: { card: TaskCard; pr: number; delivery: Delivery }) {
  const tx = useTx();
  const overview = useAzure((s) => s.overview.value);
  if (!delivery.runs.length)
    return <p className={styles.say}>{tx`No run on main comes from pull request ${pr} yet`}</p>;
  const merged = card.state === "done" && card.sinceMs > 0 ? clockOrDay(card.sinceMs) : null;
  const checks = card.checksTotal > 0 ? { passed: card.checksPassed, total: card.checksTotal } : null;
  return (
    <ol className={styles.stages} aria-label={tx("Where this change runs")}>
      <li className={styles.stage}>
        <span className={styles.stageHead}>
          <b>{tx("Merged")}</b>
          <Mark state="healthy" iconOnly size={12} label={tx("Merged")} />
          {merged && <time className={styles.time}>{merged}</time>}
        </span>
        <span className={styles.detail}>
          {tx`Pull request ${pr}`}
          {checks && ` · ${tx`${checks.passed} of ${checks.total} checks pass`}`}
        </span>
      </li>
      {delivery.envs.map((env, i) => (
        <EnvStage key={env.name} env={env} index={i} live={overview?.environments.find((e) => e.name === env.name)} />
      ))}
    </ol>
  );
}

function EnvStage({ env, index, live }: { env: EnvDelivery; index: number; live: AzEnvOverview | undefined }) {
  const tx = useTx();
  const ms = msOf(env.at);
  const health = live ? healthText(live, tx) : null;
  const apps = live?.apps ?? [];
  const { run } = env;
  const gates = env.gates.length;
  const rest = apps.length - MOST_APPS;
  return (
    <li className={styles.stage} data-state={env.state}>
      <span className={styles.stageHead}>
        <EnvChip label={env.label} tone={envTone(index, env.prod)} />
        <Mark state={env.state} size={12} />
        {ms !== null && <time className={styles.time}>{clockOrDay(ms)}</time>}
      </span>
      {run && (
        <span className={styles.detail}>
          <InLink onOpen={() => void showRun(run.id)} opens={tx`Opens run ${run.id} in Pipelines`}>
            {`${run.definitionName} #${run.id}`}
          </InLink>
          {env.state === "waits" && ` · ${gates > 1 ? tx`${gates} approvals wait` : tx("An approval waits")}`}
        </span>
      )}
      {env.issues[0] && <span className={styles.issue}>{env.issues[0]}</span>}
      {apps.length > 0 && (
        <ul className={styles.apps} aria-label={tx`Apps in ${env.label}`}>
          {apps.slice(0, MOST_APPS).map((app) => {
            const state = appState(app);
            const serving = app.revisions.find((r) => r.trafficWeight > 0) ?? app.revisions[0];
            return (
              <li key={app.id}>
                <Mark state={state} iconOnly size={12} label={tx`${app.role}: ${azStateWord(state)}`} />
                <span className={styles.role}>{app.role}</span>
                {serving && <code className={styles.revision}>{revisionShort(serving.name)}</code>}
              </li>
            );
          })}
          {rest > 0 && <li className={styles.more}>{tx`+${rest} more`}</li>}
        </ul>
      )}
      {live && health && (
        <span className={styles.health}>
          <Mark state={healthState(live.health)} iconOnly size={12} label={azStateWord(healthState(live.health))} />
          <span>{health}</span>
        </span>
      )}
    </li>
  );
}

const TABS: readonly (readonly [BandTab, string])[] = [
  ["map", "Map"],
  ["requests", "Requests"],
  ["changed", "What it changed"],
  ["test", "Test it here"],
  ["config", "Config and secrets"],
];

interface SectionsProps {
  card: TaskCard;
  pr: number;
  mergeCommit: string | null;
  delivery: Delivery;
}

/** The band's sections about the environment picked (the furthest the change reached, at first), and Right now. */
function Sections({ card, pr, mergeCommit, delivery }: SectionsProps) {
  const tx = useTx();
  const tab = useBandTab();
  const picked = useBandEnv();
  const overview = useAzure((s) => s.overview.value);
  const envs = overview?.environments ?? [];
  const furthest = furthestEnv(delivery);
  const name = picked && envs.some((e) => e.name === picked) ? picked : (furthest?.name ?? envs[0]?.name ?? null);
  const env = envs.find((e) => e.name === name);
  const roles = env ? touchedApps(delivery, env).map((a) => a.name) : [];
  const perEnv = tab === "map" || tab === "requests" || tab === "test";
  return (
    <div className={sections.body}>
      <div className={sections.content}>
        <div className={sections.bar}>
          <nav className={sections.tabs} aria-label={tx("Live sections")}>
            {TABS.map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={sections.tab}
                aria-pressed={tab === id}
                onClick={() => setBandTab(id)}
              >
                {tx(label)}
              </button>
            ))}
          </nav>
          <span className={sections.grow} />
          {perEnv && envs.length > 1 && (
            <EnvSwitch compact envs={envs.map(envChoice)} value={name} onChange={setBandEnv} />
          )}
        </div>
        {!env ? (
          <p className={sections.say}>
            {overview ? tx("The settings name no environment yet.") : tx("Reading Azure…")}
          </p>
        ) : tab === "map" ? (
          <BandMap env={env} roles={roles} />
        ) : tab === "requests" ? (
          <BandRequests env={env} roles={roles} />
        ) : tab === "changed" ? (
          <BandChanged card={card} pr={pr} mergeCommit={mergeCommit} delivery={delivery} envs={envs} />
        ) : tab === "test" ? (
          <BandTest card={card} delivery={delivery} envs={envs} roles={roles} env={env} />
        ) : (
          <BandConfig pr={pr} card={card} delivery={delivery} />
        )}
      </div>
      <RightNow card={card} delivery={delivery} envs={envs} />
    </div>
  );
}

interface Fact {
  state: AzState;
  text: string;
}

/** The most facts Right now says; what hurts first comes first. */
const MOST_FACTS = 5;

/** What is true of the change where it runs: failed stages, approvals, alerts and health. */
function factsOf(
  delivery: Delivery,
  envs: readonly AzEnvOverview[],
  fires: readonly { environment: string | null }[],
  tx: typeof txOf,
): Fact[] {
  const facts: Fact[] = [];
  for (const d of delivery.envs) {
    const label = d.label;
    if (d.state === "failing")
      facts.push({
        state: "failing",
        text: d.issues[0] ? tx`${label}: ${d.issues[0]}` : tx`${label}: its stage failed`,
      });
    if (d.state === "waits") {
      const gates = d.gates.length;
      facts.push({
        state: "waits",
        text: gates > 1 ? tx`${label}: ${gates} approvals wait` : tx`${label}: an approval waits`,
      });
    }
    if (d.state === "notYet") continue;
    const alerts = fires.filter((a) => a.environment === d.name).length;
    if (alerts)
      facts.push({
        state: "failing",
        text: alerts === 1 ? tx`${label}: 1 alert fires` : tx`${label}: ${alerts} alerts fire`,
      });
    const live = envs.find((e) => e.name === d.name);
    const health = live ? healthText(live, tx) : null;
    if (live && health) {
      const state = healthState(live.health);
      if (state !== "healthy" || d === furthestEnv(delivery)) facts.push({ state, text: `${label}: ${health}` });
    }
  }
  const rank: readonly AzState[] = ["failing", "waits", "watch", "deploying", "healthy", "notYet"];
  facts.sort((a, b) => rank.indexOf(a.state) - rank.indexOf(b.state));
  return facts.length
    ? facts.slice(0, MOST_FACTS)
    : [{ state: "healthy", text: tx("Nothing is wrong where it runs.") }];
}

function RightNow({ card, delivery, envs }: { card: TaskCard; delivery: Delivery; envs: readonly AzEnvOverview[] }) {
  const tx = useTx();
  const alerts = useAzure((s) => s.alerts.value);
  const config = useAzure((s) => s.config);
  const facts = factsOf(delivery, envs, firing(alerts), tx);
  const stages = delivery.envs
    .map((e) => {
      const env = config?.environments.find((x) => x.name === e.name);
      return `${env ? envLabel(env) : e.label}: ${azStateWord(e.state)}`;
    })
    .join(" · ");
  return (
    <aside className={sections.aside} aria-label={tx("Right now")}>
      <h3 className={sections.asideTitle}>{tx("Right now")}</h3>
      {facts.map((f) => (
        <div key={f.text} className={sections.fact}>
          <Mark state={f.state} iconOnly size={12} />
          <span className={sections.factText}>{f.text}</span>
        </div>
      ))}
      <div className={sections.actions}>
        <Button
          size="small"
          variant="ghost"
          onClick={() =>
            askLeadAbout({
              label: tx`${nameOf(card)} in Azure`,
              text: [stages, ...facts.map((f) => `· ${f.text}`)].join("\n"),
              task: card.id,
            })
          }
        >
          Ask the Lead about this
        </Button>
      </div>
    </aside>
  );
}
