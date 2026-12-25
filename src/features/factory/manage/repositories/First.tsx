/** The first time: what home leads to, to tick once before anything of it is read. */
import { useState } from "react";
import { t, tx as translate, useTx } from "@/platform/i18n";
import type { FactorySnapshot } from "@/platform/ipc";
import { Button, Checkbox, Icon, tooltipAttrs } from "@/ui";
import { isFixed } from "../../board/model";
import type { Network, NetworkRepository } from "../../shared/networkTypes";
import { LinkedText } from "../../shared/ui";
import { PageHead } from "../parts";
import { tell } from "../records";
import { openSection } from "../state";
import { addMenu, readNow } from "./ask";
import { estimateWords, fullPlace, homeOf, leadsTo, listed, placeText, whereWords } from "./model";
import { answerNotice } from "./notice";
import styles from "./repositories.module.css";

interface RowProps {
  factory: FactorySnapshot;
  network: Network;
  repository: NetworkRepository;
  on: boolean;
  onFlip: (on: boolean) => void;
  fixed: boolean;
}

function Row({ factory, network, repository: r, on, onFlip, fixed }: RowProps) {
  const tx = useTx();
  const place = leadsTo(network, r.id);
  return (
    <li className={styles.found} data-off={on ? undefined : ""} data-repository-row={r.id}>
      <Checkbox
        checked={on}
        disabled={fixed || r.state === "noAccess"}
        onChange={onFlip}
        className={styles.tick}
        label={
          <span className={styles.foundName} {...tooltipAttrs(r.name, undefined, true)}>
            <Icon name="repository" size={16} />
            <b>{r.name}</b>
          </span>
        }
      />
      <span className={styles.why}>{r.why ? <LinkedText>{r.why}</LinkedText> : tx("You added it")}</span>
      <code className={styles.at} {...tooltipAttrs(place ? fullPlace(place) : undefined, undefined, true)}>
        {place && placeText(place)}
      </code>
      <span className={styles.where}>{whereWords(r, factory)}</span>
    </li>
  );
}

export function First({ factory, network }: { factory: FactorySnapshot; network: Network }) {
  const tx = useTx();
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const fixed = isFixed(factory);
  const name = homeOf(network)?.name ?? factory.title;
  const others = listed(network).filter((r) => !r.home);
  const ticked = others.filter((r) => r.state !== "noAccess" && !off.has(r.id));
  const flip = (id: string, on: boolean) =>
    setOff((before) => {
      const next = new Set(before);
      if (on) next.delete(id);
      else next.add(id);
      return next;
    });
  const start = async () => {
    setBusy(true);
    // What was asked once above the board is answered by this, too.
    if (await readNow(ticked.map((r) => r.id))) await answerNotice(factory);
    setBusy(false);
  };
  const later = async () => {
    await answerNotice(factory);
    tell(translate`The team works in ${name} only. You find this again under Repositories.`);
    await openSection("health");
  };
  return (
    <>
      <PageHead
        title="Repositories"
        fact={tx`${name} is read. ${t("factory.repos.worksWith", { count: others.length })}`}
      />
      <section className={styles.box} aria-label={tx`Repositories that ${name} works with`}>
        <ul>
          {others.map((r) => (
            <Row
              key={r.id}
              factory={factory}
              network={network}
              repository={r}
              on={r.state !== "noAccess" && !off.has(r.id)}
              onFlip={(on) => flip(r.id, on)}
              fixed={fixed}
            />
          ))}
        </ul>
        {!fixed && (
          <div className={styles.go}>
            <Button variant="primary" size="small" disabled={busy || ticked.length === 0} onClick={() => void start()}>
              {t("factory.repos.read", { count: ticked.length })}
            </Button>
            <Button size="small" disabled={busy} onClick={() => void later()}>
              Not Now
            </Button>
            <span className={styles.estimate}>
              {network.estimate && estimateWords(network.estimate, ticked.length, factory.usage.spendUsd)}
            </span>
            <Button
              size="small"
              variant="ghost"
              icon="plus"
              aria-haspopup="menu"
              onClick={(e) => addMenu(e.currentTarget, false)}
            >
              Add One by Name
            </Button>
          </div>
        )}
      </section>
      <p className={styles.foot}>{tx("They are read, never changed. Your own folders stay as they are.")}</p>
    </>
  );
}
