/** The conversation with the Lead about the whole work, and what stands above it after a time away. */
import { useState } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { FactorySnapshot } from "@/platform/ipc";
import { Button, Icon } from "@/ui";
import { WorkTalk } from "../place/Conversation";
import { clock } from "../shared/format";
import { Unread } from "../shared/Unread";
import { act, useFactory } from "../store";
import { Inspecting } from "./Inspecting";
import { isFixed, lead, leadAway } from "./model";
import { AwayRecap } from "./Update";
import styles from "./lead.module.css";

export function LeadHeader() {
  const factory = useFactory((s) => s.factory);
  if (!factory || isFixed(factory)) return null;
  return (
    <Button
      size="small"
      variant="ghost"
      icon={factory.paused ? "resume" : "pause"}
      title={factory.paused ? "Resume the Factory" : "Pause the Factory"}
      onClick={() => void executeAction(factory.paused ? "factory.resume" : "factory.pause")}
    >
      {factory.paused ? "Go On" : "Pause"}
    </Button>
  );
}

export function LeadPanel() {
  const tx = useTx();
  const factory = useFactory((s) => s.factory);
  const unread = useFactory((s) => s.unread !== null);
  if (!factory)
    return (
      <div className={styles.none}>
        {factory === undefined && unread && <Unread />}
        {factory === null && (
          <>
            <p>{tx("This project has no software factory.")}</p>
            <Button onClick={() => void executeAction("factory.setup.enable")}>Set Up a Software Factory…</Button>
          </>
        )}
      </div>
    );
  const { recap } = factory;
  if (factory.external === "inspect")
    return (
      <div className={styles.inspecting}>
        <Inspecting factory={factory} />
        <p className={styles.hint}>{tx("Another tool runs this project, so there is no Lead to write to.")}</p>
      </div>
    );
  const news = leadAway(factory)
    ? { atMs: lead(factory)?.sinceMs ?? Infinity, node: <LeadAway factory={factory} /> }
    : recap
      ? { atMs: recap.toMs, node: <AwayRecap factory={factory} recap={recap} /> }
      : undefined;
  return <WorkTalk factory={factory} news={news} />;
}

function LeadAway({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const [busy, setBusy] = useState(false);
  const who = lead(factory)!;
  const fallback = factory.team.find((r) => r.role === "lead")?.fallback.find((m) => m !== who.model);
  const requests = factory.leadTalk.flatMap((m) => m.deliveries).filter((d) => d.state === "queued").length;
  const rows = [
    [tx("Continues"), tx("Work that needs no decision")],
    [
      tx("Waits"),
      requests === 0
        ? tx("Nothing yet")
        : requests === 1
          ? tx("1 request")
          : tx`${requests} requests, in the order they came`,
    ],
    [tx("Starts"), tx("Nothing new")],
    [tx("Approved"), tx("Nothing. Nobody decides in the Lead's place.")],
  ];
  return (
    <section className={styles.away} aria-label={tx("The Lead is not answering")}>
      <header>
        <Icon name="clock" size={14} />
        <b>{tx("The Lead is not answering")}</b>
      </header>
      <p>
        {who.activity ??
          (who.sinceMs === null
            ? tx("It has not answered yet.")
            : tx`It has not answered since ${clock(who.sinceMs)}.`)}{" "}
        {tx("It is tried again by itself, so you can simply wait.")}
      </p>
      <dl>
        {rows.map(([name, text]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{text}</dd>
          </div>
        ))}
      </dl>
      {fallback && (
        <Button
          size="small"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await act({
              type: "setModel",
              member: who.name,
              model: fallback,
              effort: null,
              reason: "The Lead was not answering",
            });
            setBusy(false);
          }}
        >
          {tx`Restart the Lead on ${fallback}`}
        </Button>
      )}
    </section>
  );
}
