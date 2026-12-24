/** Above a console in a project with a factory: where the run belongs, whose it is, and how to change that. */
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import { Button, tooltipAttrs } from "@/ui";
import { placeOfRoot, useWorkPlaces } from "@/workbench/contributions";
import { agentTaskLabel } from "./agentConfig";
import { readyLineOf, useAgentTabs } from "./agentRuns";
import { endText, handOverOf, ownerOf, ownerText, type PlacedSession } from "./owner";
import { refOf } from "./placed";
import { useMinuteClock } from "./ProcessRow";
import { RunFace } from "./RunFace";
import { isLive } from "./store";
import styles from "./Run.module.css";

export function RunOwner({ session }: { session: PlacedSession }) {
  const factory = useWorkPlaces((s) => s.factory);
  if (!factory || session.backgroundCheck) return null;
  return <OwnerHeader session={session} />;
}

function OwnerHeader({ session }: { session: PlacedSession }) {
  const tx = useTx();
  // Read again when a place comes, goes or gets another name.
  useWorkPlaces((s) => s.places);
  const now = useMinuteClock();
  const ready = useAgentTabs((s) => readyLineOf(session, s.ready) !== null);
  const place = placeOfRoot(session.root);
  const owner = ownerOf(session);
  const live = isLive(session);
  const said = ownerText(owner, session.startedAt, now);
  const handOver = handOverOf(session);
  const name = agentTaskLabel(session.config, session.config.name);
  return (
    <div className={styles.owner} role="group" aria-label={tx("Whose run it is")}>
      {place && (
        <span
          className={clsx(styles.ownerPlace, !place.isProject && styles.mono)}
          {...tooltipAttrs(place.isProject ? refOf(place) : `${place.ref} ${place.title}`, undefined, true)}
        >
          {refOf(place)}
        </span>
      )}
      <span className={styles.ownerName} title={name}>
        {name}
      </span>
      <RunFace owner={owner} />
      <span className={styles.ownerSaid} title={said}>
        {said}
      </span>
      {(!live || ready) && (
        <span className={styles.agentRunStatus} data-state={live ? "running" : undefined}>
          {live ? tx("Running · ready") : endText(session)}
        </span>
      )}
      {handOver && (
        <Button size="small" title={handOver.hint} onClick={handOver.run}>
          {handOver.label}
        </Button>
      )}
    </div>
  );
}
