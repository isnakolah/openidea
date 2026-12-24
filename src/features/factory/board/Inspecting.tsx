/** A project another tool runs: what isn't settled there, and what a move to this factory would bring. */
import { useState } from "react";
import { useTx } from "@/platform/i18n";
import type { FactorySnapshot, TaskCard } from "@/platform/ipc";
import { openExternalUrl } from "@/platform/openUrl";
import { Button, Dialog, Icon } from "@/ui";
import { factoryClient } from "../client";
import { clock } from "../shared/format";
import { nameOf, titleBeside } from "../shared/names";
import { LinkedText } from "../shared/ui";
import { refreshFactory, refused } from "../store";
import styles from "./lead.module.css";

const readAt = (factory: FactorySnapshot) => factory.sources[0]?.lastMs ?? factory.host.asOfMs;

/** When the other tool's board was read, and a way to read it again now. */
export function Synced({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const [busy, setBusy] = useState(false);
  const sync = async () => {
    setBusy(true);
    try {
      await factoryClient().refreshSources(null);
      await refreshFactory();
    } catch (e) {
      refused(tx("GitHub could not be read"), e);
    }
    setBusy(false);
  };
  return (
    <>
      <span className={styles.synced}>{tx`Read at ${clock(readAt(factory))}`}</span>
      <Button size="small" variant="ghost" icon="refresh" disabled={busy} onClick={() => void sync()}>
        Sync Now
      </Button>
    </>
  );
}

export function Inspecting({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const [moving, setMoving] = useState(false);
  const { now, watch } = factory.briefing;
  return (
    <>
      {now.map((l) => (
        <p key={l.text} className={styles.said}>
          <LinkedText>{tx(l.text)}</LinkedText>
        </p>
      ))}
      {watch.length > 0 && (
        <section className={styles.unsettled}>
          <header>
            <Icon name="clock" size={14} />
            <b>{watch.length === 1 ? tx("1 card is not settled") : tx`${watch.length} cards are not settled`}</b>
          </header>
          <ul>
            {watch.map((l) => (
              <li key={l.text}>
                <LinkedText>{l.text}</LinkedText>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className={styles.unsettled}>
        <header>
          <b>{tx("Move it to this factory?")}</b>
        </header>
        <p>{tx("The plan shows which Issues would come across. Looking at it changes nothing.")}</p>
        <Button size="small" onClick={() => setMoving(true)}>
          Plan a Move…
        </Button>
      </section>
      {moving && <Move factory={factory} onClose={() => setMoving(false)} />}
    </>
  );
}

function Move({ factory, onClose }: { factory: FactorySnapshot; onClose: () => void }) {
  const tx = useTx();
  const { cards } = factory;
  const working = cards.filter((c) => c.state === "building" || c.state === "testing");
  const open = cards.filter((c) => c.state !== "done" && !working.includes(c));
  const done = cards.length - open.length - working.length;
  const group = (title: string, detail: string, list: TaskCard[]) =>
    list.length > 0 && (
      <section>
        <b>{title}</b>
        <p>{detail}</p>
        <ul>
          {list.map((c) => (
            <li key={c.id}>
              {c.external?.url ? (
                <button type="button" className={styles.link} onClick={() => void openExternalUrl(c.external!.url!)}>
                  {nameOf(c)}
                </button>
              ) : (
                <span>{nameOf(c)}</span>
              )}
              <span>{titleBeside(c)}</span>
              <small>{c.external?.state}</small>
            </li>
          ))}
        </ul>
      </section>
    );
  return (
    <Dialog open title="Plan a Move" width={560} onClose={onClose} buttons={[{ label: "Close", role: "cancel" }]}>
      <div className={styles.move}>
        <p>{tx("Nothing has changed. This is what a move would mean for each Issue.")}</p>
        {group(
          tx("Would come across"),
          tx("Each becomes a card that keeps the link to its Issue. You review all of them before anything starts."),
          open,
        )}
        {group(
          tx("Finish these there first"),
          tx("The other tool is at work on them. A move now would leave their branches and proof behind."),
          working,
        )}
        {done > 0 && (
          <p>{done === 1 ? tx("1 finished Issue stays as it is.") : tx`${done} finished Issues stay as they are.`}</p>
        )}
        <section>
          <b>{tx("How to move")}</b>
          <ol>
            <li>{tx("Let the other tool finish its work, then stop it for this project.")}</li>
            <li>{tx("Remove its settings file from the project, so that two tools never run the same work.")}</li>
            <li>{tx`Choose Make ${factory.title} a Factory and review the plan.`}</li>
          </ol>
        </section>
      </div>
    </Dialog>
  );
}
