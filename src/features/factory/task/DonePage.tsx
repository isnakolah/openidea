/** A finished task and its version; and a task whose place can't be shown now. */
import { useState } from "react";
import { executeAction, getAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { TaskDetail } from "@/platform/ipc";
import { Button, Icon } from "@/ui";
import { bytes, clock, money, when } from "../shared/format";
import { Avatar, CodeText, personLabel, SizeTag, StateTag, Tag } from "../shared/ui";
import { MessageText } from "../shared/Message";
import { recreateWorkspace, refreshFactory, useFactory } from "../store";
import { useCheckCount } from "./BriefPage";
import { openTask, showMessage, showTab } from "./open";
import { BackToWork, Card, ChecksCard, Facts, ProofPicture, Ways } from "./parts";
import { awayBecause, currentCandidate, pictureOf, proofOf, workerOf } from "./places";
import { PullRequestCards } from "./PullRequestCards";
import styles from "./task.module.css";

function People({ detail, role }: { detail: TaskDetail; role: "builder" | "tester" }) {
  const people = detail.people.filter((m) => m.role === role);
  if (!people.length) return null;
  return people.map((m) => (
    <span key={m.name} className={styles.person}>
      <Avatar name={m.name} member={m} size="small" /> {personLabel(m.name, m)}
    </span>
  ));
}

function WorkspaceCard({ detail }: { detail: TaskDetail }) {
  const tx = useTx();
  const host = useFactory((s) => s.factory?.host);
  const [busy, setBusy] = useState(false);
  const { workspace, cleanup, card, landing } = detail;
  const version = landing?.version ?? card.version;
  const recreate = async () => {
    setBusy(true);
    await recreateWorkspace(card.id).catch(() => false);
    setBusy(false);
  };
  if (workspace.state === "ready" && workspace.path)
    return (
      <Card icon={<Icon name="folder" size={14} />} title={tx("Its worktree is here")} side={workspace.branch}>
        <div className={styles.buttons}>
          <Button size="small" onClick={() => void executeAction("factory.task.worktree", { task: card.id })}>
            Go to the Worktree
          </Button>
        </div>
      </Card>
    );
  return (
    <Card
      icon={<Icon name="archive" size={14} />}
      title={workspace.state === "unavailable" ? tx("The worktree can’t be opened") : tx("The worktree was cleaned up")}
      side={cleanup ? tx`${bytes(cleanup.freedBytes)} freed` : null}
    >
      <p>
        {workspace.note ??
          tx`Recreating it gives you the branch and files as they were at Version ${version ?? 0}, in a worktree on ${host?.name ?? tx("this computer")} where you can run and edit them. Version ${version ?? 0} does not change.`}
      </p>
      <div className={styles.buttons}>
        <Button size="small" icon="restart" disabled={busy || !host?.connected} onClick={() => void recreate()}>
          {busy ? tx("Recreating…") : tx("Recreate the Workspace")}
        </Button>
      </div>
    </Card>
  );
}

export function DonePage({ detail }: { detail: TaskDetail }) {
  const tx = useTx();
  const count = useCheckCount();
  const { card, landing } = detail;
  const candidate = currentCandidate(detail);
  const letter = landing?.candidate ?? candidate?.letter;
  const picture = letter ? pictureOf(detail, letter) : undefined;
  const proofs = letter ? proofOf(detail, letter) : [];
  const first = detail.messages[0];
  const version = landing?.version ?? card.version;
  const passed = detail.checks.length > 0 && detail.checks.every((c) => c.state === "passed");
  return (
    <div className={styles.accepted}>
      {picture && (
        <figure>
          <ProofPicture proof={picture} />
          <figcaption>{version === null ? picture.title : tx`Version ${version}, from the proof`}</figcaption>
        </figure>
      )}
      <div className={styles.stack}>
        <div>
          <h1>{card.title}</h1>
          <div className={styles.tags}>
            <StateTag state={card.state} />
            {version !== null && <Tag tone="quiet">{tx`Version ${version}`}</Tag>}
            <SizeTag size={card.size} />
          </div>
        </div>
        <p>
          <CodeText>{detail.goal}</CodeText>
        </p>
        {detail.findings && (
          <section className={styles.lines}>
            <h3>{tx("What it found")}</h3>
            <MessageText text={detail.findings} />
          </section>
        )}
        <Facts
          rows={[
            [
              "Accepted",
              landing
                ? tx`Version ${landing.version}, ${when(landing.atMs)}, on \`${landing.branch}\``
                : when(card.sinceMs),
            ],
            ["Built by", <People key="b" detail={detail} role="builder" />],
            ["Verified by", <People key="t" detail={detail} role="tester" />],
            ["Cost", card.costUsd === null ? tx("not known") : money(card.costUsd)],
          ]}
        />
        <ChecksCard detail={detail} letter={letter} title={count(detail.checks.length, passed)} />
        <Ways
          rows={[
            ...(letter
              ? [
                  {
                    icon: "diff",
                    label: tx("What changed"),
                    detail: tx`candidate ${letter} to ${landing?.branch ?? "main"}`,
                    run: () => void showTab({ task: card.id, view: "changes", letter, against: null }, true),
                  },
                  {
                    icon: "run",
                    label: tx("Proof"),
                    detail: proofs.length === 1 ? tx("1 record") : tx`${proofs.length} records`,
                    run: () => void showTab({ task: card.id, view: "candidate" }, true),
                  },
                ]
              : []),
            {
              icon: "history",
              label: tx("Conversation from the start"),
              detail: tx("every message kept"),
              run: first && (() => void showMessage(first.id)),
            },
          ]}
        />
        <PullRequestCards detail={detail} />
        <WorkspaceCard detail={detail} />
      </div>
    </div>
  );
}

/** The place is on another machine, or gone: what this window has, and what still works. */
export function AwayPage({ detail }: { detail: TaskDetail }) {
  const tx = useTx();
  const host = useFactory((s) => s.factory?.host);
  const [busy, setBusy] = useState(false);
  const { card, workspace } = detail;
  const why = awayBecause(detail, host);
  const name = host?.name ?? "";
  const asOf = clock(host?.asOfMs ?? card.sinceMs);
  const worker = workerOf(detail);
  const letter = currentCandidate(detail)?.letter;
  const shots = detail.messages.filter((m) => m.proof.some((p) => p.kind === "screenshot"));
  const last = shots.at(-1);
  const picture = last?.proof.find((p) => p.kind === "screenshot");
  const again = async () => {
    setBusy(true);
    // A window opened on the server reconnects itself; elsewhere the factory's own link is asked.
    if (getAction("remote.reconnect")) await executeAction("remote.reconnect");
    await refreshFactory();
    if (useFactory.getState().factory?.host.connected) await openTask(card.id);
    setBusy(false);
  };
  const only = why === "host" ? tx`on ${name} only` : tx("not here");
  const upTo = why === "host" ? tx`up to ${asOf}` : tx("kept");
  return (
    <div className={styles.document}>
      <h1>{card.title}</h1>
      <div className={styles.tags}>
        <StateTag state={card.state} />
        <SizeTag size={card.size} />
        {why === "host" && <span>{tx`as of ${asOf}`}</span>}
      </div>
      <Card
        tone="warn"
        icon={<Icon name="warning" size={14} />}
        title={
          why === "host"
            ? tx`The worktree for #${card.id} is on ${name}, and ${name} is not answering`
            : why === "reclaimed"
              ? tx`The worktree for #${card.id} was cleaned up`
              : tx`The worktree for #${card.id} can’t be opened`
        }
      >
        <p>
          {why === "host"
            ? tx`This window did not switch. Below is what it last received, at ${asOf}. The team may still be working on ${name}; this window cannot see it until the connection is back.`
            : (workspace.note ??
              tx("This window did not switch. The conversation, the brief and the changes are kept."))}
        </p>
        <div className={styles.buttons}>
          {why === "host" ? (
            <Button size="small" variant="primary" icon="refresh" disabled={busy} onClick={() => void again()}>
              Reconnect
            </Button>
          ) : (
            <Button
              size="small"
              variant="primary"
              icon="restart"
              disabled={busy}
              onClick={() =>
                void recreateWorkspace(card.id).then(
                  (made) => (made ? openTask(card.id) : undefined),
                  () => undefined,
                )
              }
            >
              Recreate the Workspace
            </Button>
          )}
          <BackToWork />
        </div>
      </Card>
      <div className={styles.sides}>
        <div>
          {picture && last && (
            <section className={styles.lines}>
              <h3>{tx`Last picture from ${personLabel(last.author)} · ${clock(last.atMs)}`}</h3>
              <ProofPicture proof={picture} />
            </section>
          )}
          {worker?.activity && (
            <section className={styles.lines}>
              <h3>{tx`Last step received · ${asOf}`}</h3>
              <p className={styles.said}>
                <Avatar name={worker.name} member={worker} size="small" />
                <span>{worker.activity}</span>
              </p>
            </section>
          )}
        </div>
        <div>
          <section className={styles.lines}>
            <h3>{tx("What this window has, and what it does not")}</h3>
            <Ways
              rows={[
                {
                  icon: "comment-add",
                  label: tx("Conversation"),
                  detail: upTo,
                  run: () => void executeAction("factory.task.focusMessage"),
                },
                ...(letter
                  ? [
                      {
                        icon: "diff",
                        label: tx("Summary of changes"),
                        detail: upTo,
                        run: () => void showTab({ task: card.id, view: "changes", letter, against: null }, true),
                      },
                    ]
                  : []),
                {
                  icon: "history",
                  label: tx("History"),
                  detail: upTo,
                  run: () => void showTab({ task: card.id, view: "history" }, true),
                },
                { icon: "folder", label: tx("Files and editor"), detail: only, look: "warn" },
                { icon: "terminal", label: tx("Terminal and running app"), detail: only, look: "warn" },
              ]}
            />
          </section>
          {detail.checks.some((c) => c.state !== "notRun") ? (
            <ChecksCard detail={detail} letter={letter} title={tx("Checks")} />
          ) : (
            <Card title={tx("Checks")}>
              <p className={styles.quiet}>{tx`None run yet. #${card.id} has not reached Testing.`}</p>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
