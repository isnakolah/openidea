/** While the neighbours are read for the first time: what is known so far can be used and corrected at once. */
import { useEffect, useRef } from "react";
import { t, useTx } from "@/platform/i18n";
import type { FactorySnapshot } from "@/platform/ipc";
import { Button, Icon, IconButton, mo, ProgressBar, StatusMark } from "@/ui";
import { isFixed } from "../../board/model";
import type { Network, NetworkRepository, ReadingRun } from "../../shared/networkTypes";
import { CodeText, LinkedText } from "../../shared/ui";
import { PageHead } from "../parts";
import { openSection } from "../state";
import { accessMenu, ask, fixMenu, readNow } from "./ask";
import { connectionsOf, homeOf, listed, runWords, withHome } from "./model";
import styles from "./repositories.module.css";

type Stage = "done" | "now" | "wait" | "noAccess" | "failed";

function stageOf(r: NetworkRepository, run: ReadingRun): Stage {
  if (r.state === "noAccess" || r.state === "failed") return r.state;
  if (run.now.includes(r.id) && !run.stopped) return "now";
  return r.state === "read" || r.readMs !== null ? "done" : "wait";
}

/** "Holds, charges and refunds card payments. `orders` uses 3 things of it." */
function Said({ r, stage, network }: { r: NetworkRepository; stage: Stage; network: Network }) {
  const tx = useTx();
  if (stage === "noAccess")
    return tx("You have no access. It stays in the list, and tickets that need it wait for you.");
  if (stage === "failed") return r.trouble ? <LinkedText>{r.trouble}</LinkedText> : tx("Could not be read");
  const what = r.what?.replace(/[.\s]+$/, "") ?? "";
  if (stage === "done") {
    const words = what && `${what}. `;
    if (r.home) {
      const count = (kind: "endpoint" | "event") => r.provides.filter((p) => p.kind === kind).length;
      const [addresses, events] = [count("endpoint"), count("event")];
      const has = [
        addresses > 0 && t("factory.repos.addresses", { count: addresses }),
        events > 0 && t("factory.repos.events", { count: events }),
      ].filter(Boolean);
      return `${words}${has.length ? `${has.join(t("factory.comma"))}.` : ""}`;
    }
    const { uses, usedBy } = withHome(network, r.id);
    const home = `\`${homeOf(network)?.name ?? ""}\``;
    const link = uses
      ? t("factory.repos.homeUses", { home, count: uses })
      : usedBy
        ? t("factory.repos.usesHome", { home, count: usedBy })
        : "";
    return <CodeText>{`${words}${link}`}</CodeText>;
  }
  if (stage === "now") return what || (r.why ? <LinkedText>{r.why}</LinkedText> : tx("Being read"));
  const { uses, usedBy } = connectionsOf(network, r.id);
  const found = uses.length + usedBy.length;
  return found > 0 ? t("factory.repos.foundSoFar", { count: found }) : tx("Not read yet");
}

function Mark({ stage }: { stage: Stage }) {
  const tx = useTx();
  switch (stage) {
    case "done":
      return <Icon name="check" size={14} label={tx("Read")} />;
    case "now":
      return <StatusMark kind="progress" iconOnly label={tx("Being read")} />;
    case "noAccess":
      return <Icon name="lock" size={14} label={tx("no access")} />;
    case "failed":
      return <Icon name="warning" size={14} label={tx("Could not be read")} />;
    default:
      return <StatusMark kind="todo" iconOnly label={tx("Not read yet")} />;
  }
}

interface RowProps {
  r: NetworkRepository;
  network: Network;
  run: ReadingRun;
  fixed: boolean;
}

function Row({ r, network, run, fixed }: RowProps) {
  const tx = useTx();
  const stage = stageOf(r, run);
  // The step is of the one that began first.
  const step = stage === "now" && run.now[0] === r.id ? run.step : "";
  return (
    <li className={styles.step} data-stage={stage} data-repository-row={r.id} {...mo(`repository:${r.id}`, "row")}>
      <span className={styles.stage}>
        <Mark stage={stage} />
      </span>
      {stage === "done" ? (
        <button type="button" className={styles.open} onClick={() => void openSection("repos", r.id)}>
          {r.name}
        </button>
      ) : (
        <b className={styles.name}>{r.name}</b>
      )}
      <span className={styles.said}>
        <span>
          <Said r={r} stage={stage} network={network} />
        </span>
        {step && (
          <small role="status">
            <LinkedText>{step}</LinkedText>
          </small>
        )}
      </span>
      <span className={styles.act}>
        {!fixed && stage === "done" && (
          <IconButton
            icon="edit"
            size="small"
            iconSize={14}
            className={styles.quiet}
            title="Not Right?"
            aria-label={tx`Not right: ${r.name}`}
            aria-haspopup="menu"
            onClick={(e) => fixMenu(e.currentTarget, r)}
          />
        )}
        {!fixed && stage === "failed" && (
          <IconButton
            icon="refresh"
            size="small"
            iconSize={14}
            title="Read It Again"
            aria-label={tx`Read ${r.name} again`}
            onClick={() => void readNow([r.id], true)}
          />
        )}
        {!fixed && stage === "noAccess" && (
          <Button
            size="small"
            aria-haspopup="menu"
            aria-label={tx`Access to ${r.name}`}
            onClick={(e) => accessMenu(e.currentTarget, r)}
          >
            Access…
          </Button>
        )}
      </span>
    </li>
  );
}

export function Reading({ factory, network }: { factory: FactorySnapshot; network: Network }) {
  const tx = useTx();
  const run = network.run!;
  const fixed = isFixed(factory);
  const name = homeOf(network)?.name ?? factory.title;
  const button = useRef<HTMLButtonElement>(null);
  // Start, Stop and Go On take one another's place: the keyboard stays there.
  useEffect(() => {
    const { activeElement, body } = document;
    if (!activeElement || activeElement === body) button.current?.focus({ preventScroll: true });
  }, [run.stopped]);
  const order = new Map(run.ids.map((id, i) => [id, i]));
  const at = (r: NetworkRepository) => (r.home ? -1 : (order.get(r.id) ?? run.ids.length));
  const rows = listed(network).sort((a, b) => at(a) - at(b));
  return (
    <>
      <PageHead title="Repositories" fact={runWords(run)}>
        {!fixed && (
          <Button
            ref={button}
            size="small"
            icon={run.stopped ? "resume" : "stop"}
            title={run.stopped ? undefined : "Keep what is read, and stop"}
            onClick={() => void ask({ type: run.stopped ? "goOnReading" : "stopReading" })}
          >
            {run.stopped ? tx("Go On") : tx("Stop")}
          </Button>
        )}
      </PageHead>
      <ProgressBar value={run.ids.length ? run.done / run.ids.length : 0} aria-label={tx("Repositories read")} />
      <ul className={styles.steps} aria-label={tx("Repositories being read")}>
        {rows.map((r) => (
          <Row key={r.id} r={r} network={network} run={run} fixed={fixed} />
        ))}
      </ul>
      {!run.stopped && (
        <p className={styles.foot}>
          {tx`You can leave this page. It goes on, and work in ${name} does not wait for it.`}
        </p>
      )}
    </>
  );
}
