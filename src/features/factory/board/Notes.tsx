/** Lines above the board about the factory as a whole. */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { reconnectRemote, useRemote } from "@/platform/remote";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { FactorySnapshot } from "@/platform/ipc";
import { Button, IconButton } from "@/ui";
import { clock, restartedName } from "../shared/format";
import { worded } from "../shared/hostWords";
import { leadNeedsModel, refusedIn, troubleOf, useModels, wantModels } from "../shared/models";
import { taskName, withNames } from "../shared/names";
import { troubleSaid } from "../manage/troubleSaid";
import { Note } from "../shared/ui";
import { act, refreshFactory, refused, useFactory } from "../store";
import { Synced } from "./Inspecting";
import { leadAway } from "./model";
import { RestartLead } from "./Restart";
import { setView } from "./view";
import styles from "./board.module.css";

export function BoardNotes({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const { host, resumed, projectId } = factory;
  const lost = !host.connected;
  const heldTask = resumed?.held[0];
  // The button that was pressed goes with its note: the keyboard goes on in what the tab shows.
  const inside = useRef(false);
  useLayoutEffect(() => {
    if (!inside.current || document.activeElement !== document.body) return;
    inside.current = false;
    const next =
      document.querySelector<HTMLElement>('[data-factory-board] [data-card] > button[tabindex="0"]') ??
      document.querySelector<HTMLElement>('[data-work-view][aria-current="page"]');
    next?.focus({ preventScroll: true });
  });
  return (
    <div
      className={styles.notes}
      onFocus={() => (inside.current = true)}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) inside.current = false;
      }}
    >
      {lost ? <Lost host={host.name} /> : <Back factory={factory} />}
      {factory.external === "inspect" && (
        <Note tone="info" action={lost ? undefined : <Synced factory={factory} />}>
          <b>{tx("Another tool runs this project.")}</b> {tx("This board shows its work and changes nothing.")}
        </Note>
      )}
      {resumed && !lost && (
        <Note
          tone={resumed.held.length ? "warning" : "success"}
          action={
            <>
              <Button size="small" variant="ghost" onClick={() => setView(projectId, { resume: true })}>
                Show What Happened
              </Button>
              <IconButton
                icon="close"
                size="small"
                title="Dismiss"
                onClick={() => void act({ type: "dismissResumed" })}
              />
            </>
          }
        >
          <b>{tx`${restartedName(host)} restarted at ${clock(resumed.upMs)} and the work resumed by itself.`}</b>{" "}
          {resumed.held.length === 0
            ? tx("Nothing finished was lost.")
            : resumed.held.length === 1
              ? tx`${taskName(heldTask!)} is held: it could not go on safely.`
              : tx`${resumed.held.length} tasks are held: they could not go on safely.`}
        </Note>
      )}
      {!lost && <ModelNote factory={factory} />}
      {leadAway(factory) && !leadNeedsModel(factory) && !lost && (
        <Note tone="warning" action={<RestartLead factory={factory} />}>
          <b>{tx("The Lead is not answering.")}</b> {tx("It is tried again by itself, so you can simply wait.")}
        </Note>
      )}
      {factory.paused && !lost && (
        <Note
          tone="info"
          action={
            <Button size="small" onClick={() => void executeAction("factory.resume")}>
              Resume
            </Button>
          }
        >
          <b>{tx("The factory is paused.")}</b>{" "}
          {factory.pausedReason ? withNames(worded(factory.pausedReason)) : tx("Every step so far is saved.")}
        </Note>
      )}
    </div>
  );
}

/** Roles that can't work on the model the team names for them. */
function ModelNote({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const offers = useModels((s) => s.offers);
  const own = factory.external !== "inspect";
  const refused = refusedIn(factory);
  useEffect(() => {
    if (own) wantModels(refused);
  }, [own, refused]);
  const trouble = own ? troubleOf(factory, offers) : [];
  const said = troubleSaid(trouble);
  if (!said) return null;
  return (
    <Note
      tone="warning"
      action={
        <Button size="small" onClick={() => void executeAction("factory.manage.open", { section: "team" })}>
          Choose a Model
        </Button>
      }
    >
      <b>{said}</b>{" "}
      {trouble.some((t) => t.instead === null)
        ? tx("Work without a model waits until you choose another one.")
        : tx("The next choice of the role is used instead.")}
    </Note>
  );
}

function Lost({ host }: { host: string }) {
  const tx = useTx();
  const { lost, takenOver, reconnecting } = useRemote();
  const [asking, setAsking] = useState(false);
  const busy = reconnecting || asking;
  const reconnect = async () => {
    setAsking(true);
    try {
      await (lost ? reconnectRemote() : refreshFactory());
    } catch (e) {
      refused("Could not reconnect", e);
    }
    setAsking(false);
  };
  return (
    <Note
      tone="warning"
      action={
        <Button size="small" variant="primary" disabled={busy} onClick={() => void reconnect()}>
          {busy ? tx`Reconnecting to ${host}…` : takenOver ? tx("Use It Here") : tx("Reconnect")}
        </Button>
      }
    >
      <b>{takenOver ? tx("Another window took over this remote session.") : tx`Lost the connection to ${host}.`}</b>{" "}
      {takenOver
        ? tx("This one keeps its copy, for reading.")
        : tx("The factory keeps working there. This window does not start a second one.")}
    </Note>
  );
}

/** Says for a moment that a lost connection came back, and how much happened meanwhile. */
function Back({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const lostAt = useFactory((s) => s.lostAt);
  const [caught, setCaught] = useState<number | null>(null);
  if (lostAt !== null && caught === null) setCaught(Math.max(0, factory.revision - lostAt));
  useEffect(() => {
    if (caught === null) return;
    useFactory.setState({ lostAt: null });
    const timer = setTimeout(() => setCaught(null), 12_000);
    return () => clearTimeout(timer);
  }, [caught]);
  if (caught === null) return null;
  return (
    <Note
      tone="success"
      action={
        <Button size="small" variant="ghost" onClick={() => void executeAction("factory.lead.open")}>
          Show the Update
        </Button>
      }
    >
      <b>
        {caught === 1 ? tx("Reconnected. Caught up on 1 change.") : tx`Reconnected. Caught up on ${caught} changes.`}
      </b>{" "}
      {tx("The board is current again. Your drafts are ready to send.")}
    </Note>
  );
}
