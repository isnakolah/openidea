/** The repositories of a brief, one row each. A row opens on its sub-task, word for word, and on where that was found. */
import { useId, useState } from "react";
import { useTx } from "@/platform/i18n";
import type { FactorySnapshot } from "@/platform/ipc";
import { Button, Icon, IconButton, tooltipAttrs } from "@/ui";
import { accessMenu } from "../../manage/repositories/ask";
import { ConnectionMark } from "../../manage/repositories/marks";
import {
  fullPlace,
  repositoryIn,
  useNetwork,
} from "../../manage/repositories/model";
import { openInRepository } from "../../manage/repositories/places";
import type { CodePlace, Network } from "../../shared/networkTypes";
import type { RepositoryId } from "../../shared/repositoryTypes";
import { WrittenText } from "../../shared/MessageText";
import { CodeText, LinkedText, TaskRef, TicketRef } from "../../shared/ui";
import { changeBrief } from "./act";
import { ownerMenu, rowMenu } from "./menus";
import { isOpen } from "./model";
import type { BriefEvidence, BriefRow, Verdict } from "./types";
import { VERDICT_ICONS, VERDICT_WORDS } from "./words";
import styles from "./Brief.module.css";

export function VerdictMark({ verdict }: { verdict: Verdict }) {
  return verdict === "noOwner" ? (
    <ConnectionMark mark="none" />
  ) : (
    <Icon name={VERDICT_ICONS[verdict]} size={14} className={styles.mark} />
  );
}

/** The place of a folder has no line. */
const placeOf = (at: CodePlace) =>
  at.path.endsWith("/") ? at.path : fullPlace(at);

function Place({
  at,
  of,
  network,
}: {
  at: CodePlace;
  of: RepositoryId;
  network: Network | null;
}) {
  const where = network && repositoryIn(network, of);
  const words = placeOf(at);
  if (!where || at.path.endsWith("/"))
    return <code className={styles.at}>{words}</code>;
  return (
    <button
      type="button"
      className={styles.at}
      onClick={() => void openInRepository(where, at)}
    >
      {words}
    </button>
  );
}

const EVIDENCE_ICONS = {
  file: "file",
  jira: "ticket",
  past: "history",
} as const;

/** What the Architect went by, a line each. */
export function Evidence({
  id,
  row,
  network,
}: {
  id?: string;
  row: BriefRow;
  network: Network | null;
}) {
  const lines = row.evidence;
  const from = ({ at, ticket, task, repository }: BriefEvidence) =>
    at ? (
      <Place at={at} of={repository ?? row.repository} network={network} />
    ) : ticket ? (
      <TicketRef name={ticket} />
    ) : task !== null ? (
      <TaskRef id={task} />
    ) : null;
  return (
    <ul id={id} className={styles.evidence}>
      {lines.map((line, i) => (
        // oxlint-disable-next-line react/no-array-index-key -- the lines of one answer never change places
        <li key={i}>
          <Icon name={EVIDENCE_ICONS[line.kind]} size={12} />
          {from(line)}
          <span>
            <LinkedText>{line.text}</LinkedText>
          </span>
        </li>
      ))}
    </ul>
  );
}

/** What Jira gets for this row when the brief is approved. */
function SubTask({ id, row }: { id: string; row: BriefRow }) {
  return (
    <div className={styles.subTask} data-sub-task="">
      <b>{row.title}</b>
      {row.goal && <WrittenText id={id} text={row.goal} />}
    </div>
  );
}

interface RowProps {
  task: number;
  row: BriefRow;
  factory: FactorySnapshot;
  network: Network | null;
  /** Nothing in it can be changed. */
  fixed: boolean;
  /** Several change, so each that does becomes a sub-task. */
  divided: boolean;
  /** Something about `repository` was taken over; its button may be gone. */
  onChanged: (repository: RepositoryId) => void;
}

function Row({
  task,
  row,
  factory,
  network,
  fixed,
  divided,
  onChanged,
}: RowProps) {
  const tx = useTx();
  const { repository, name, verdict, without, evidence } = row;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const id = useId();
  const word = tx(VERDICT_WORDS[verdict]);
  const waits = isOpen(row);
  const known = network && repositoryIn(network, repository);
  const then = () => onChanged(repository);
  const goOn = async () => {
    if (busy) return;
    setBusy(true);
    const done = await changeBrief(task, repository, { type: "without" });
    setBusy(false);
    if (done) then();
  };
  const says = divided && verdict === "changes" && row.title !== null;
  const isFold = evidence.length > 0 || says;
  return (
    <li
      className={styles.row}
      data-brief-row={repository}
      data-verdict={verdict}
      data-waits={waits || undefined}
      data-open={open || undefined}
    >
      <div className={styles.line}>
        <VerdictMark verdict={verdict} />
        <span
          className={styles.verdict}
          {...tooltipAttrs(
            row.byYou ? tx("You said so.") : undefined,
            undefined,
            true,
          )}
        >
          {word}
        </span>
        <span className={styles.what}>
          {isFold ? (
            <button
              type="button"
              className={styles.toggle}
              data-toggle=""
              aria-expanded={open}
              aria-controls={open ? id : undefined}
              aria-label={tx`Why ${name}: ${word}`}
              onClick={() => setOpen(!open)}
            >
              {name}
            </button>
          ) : (
            <b>{name}</b>
          )}{" "}
          {without && `${tx("Goes on without it.")} `}
          <CodeText>{row.text}</CodeText>
        </span>
        {!fixed && waits && verdict === "unread" && known && (
          <Button
            size="small"
            aria-haspopup="menu"
            aria-label={tx`Access to ${name}`}
            onClick={(e) => accessMenu(e.currentTarget, known)}
          >
            Access…
          </Button>
        )}
        {!fixed && waits && verdict === "unread" && (
          <Button
            size="small"
            aria-disabled={busy || undefined}
            onClick={() => void goOn()}
          >
            Go On Without
          </Button>
        )}
        {!fixed && waits && verdict === "noOwner" && (
          <Button
            size="small"
            aria-haspopup="menu"
            aria-label={tx`Whose is ${name}?`}
            onClick={(e) =>
              ownerMenu(e.currentTarget, factory, task, row, then)
            }
          >
            Choose…
          </Button>
        )}
        {!fixed && (
          <span className={styles.quiet}>
            <IconButton
              icon="more-horizontal"
              size="small"
              iconSize={14}
              title="Change This"
              aria-label={tx`Change ${name}`}
              aria-haspopup="menu"
              onClick={(e) => rowMenu(e.currentTarget, task, row, then)}
            />
          </span>
        )}
        <span className={styles.chevron}>
          {isFold && (
            <Icon name={open ? "chevron-down" : "chevron-right"} size={12} />
          )}
        </span>
      </div>
      {open && isFold && (
        <div id={id}>
          {says && <SubTask id={`${task}/${repository}`} row={row} />}
          {evidence.length > 0 && <Evidence row={row} network={network} />}
        </div>
      )}
    </li>
  );
}

export function Rows({
  rows,
  ...props
}: Omit<RowProps, "row" | "network" | "divided"> & {
  rows: readonly BriefRow[];
}) {
  const tx = useTx();
  const network = useNetwork();
  const divided = rows.filter((r) => r.verdict === "changes").length > 1;
  return (
    <ul className={styles.rows} aria-label={tx("Repositories")}>
      {rows.map((row) => (
        <Row
          key={row.repository}
          row={row}
          network={network}
          divided={divided}
          {...props}
        />
      ))}
    </ul>
  );
}
