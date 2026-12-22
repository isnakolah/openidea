/**
 * The page of a task, the same in every state: how far it is, what it is, how it stands, the thing
 * itself, what will work when it is done, and a few facts.
 */
import clsx from "clsx";
import { createElement, useState, type ReactNode } from "react";
import { executeAction, getAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import { openExternalUrl } from "@/platform/openUrl";
import type { CheckState, Decision, FactorySnapshot, PullRequest, TaskDetail } from "@/platform/ipc";
import { Button, Icon, Spinner, tooltipAttrs } from "@/ui";
import { showAgentView, useAgentPlace } from "@/workbench/contributions";
import { inOrder } from "../shared/decide";
import { clock, day, duration, money, useNow } from "../shared/format";
import { MessageText } from "../shared/MessageText";
import { CodeText, LinkedText, PriorityTag, SizeTag, TaskRef } from "../shared/ui";
import { act, refreshFactory, useFactory } from "../store";
import { writeToLead } from "../place/Conversation";
import { taskRow } from "../place/rows";
import { liveOf } from "../place/views";
import { showTab } from "./open";
import { ProofPicture } from "./parts";
import { currentCandidate, pictureOf, proofOf, waitingDecision } from "./places";
import { playsCandidates } from "./surface";
import { lineOf, meaningOf, wayOf, worksOf, type WayStep } from "./standing";
import styles from "./Overview.module.css";

const NAMES: Record<WayStep["id"], { now: string; was: string }> = {
  planned: { now: "Planned", was: "Planned" },
  building: { now: "Building", was: "Built" },
  testing: { now: "Trying it out", was: "Tried" },
  review: { now: "In review", was: "Reviewed" },
  done: { now: "Done", was: "Done" },
};

function Way({ detail }: { detail: TaskDetail }) {
  const tx = useTx();
  const now = useNow();
  const moment = (ms: number) => (day(ms) === day(now) ? clock(ms) : day(ms));
  return (
    <ol className={styles.way} aria-label={tx("How far it is")}>
      {wayOf(detail).map(({ id, state, atMs }) => (
        <li key={id} data-state={state} aria-current={state === "now" || state === "asks" ? "step" : undefined}>
          {state === "done" ? (
            <Icon name="check" size={14} />
          ) : state === "asks" ? (
            <Icon name="warning" size={14} />
          ) : state === "now" && id !== "planned" ? (
            <Spinner size={12} />
          ) : (
            <i />
          )}
          <span>{tx(state === "asks" ? "Waits for you" : NAMES[id][state === "done" ? "was" : "now"])}</span>
          {atMs !== null && id === "planned" && state === "now"
            ? null
            : atMs !== null && <time>{state === "done" ? moment(atMs) : duration(now - atMs)}</time>}
        </li>
      ))}
    </ol>
  );
}

const WORKS: Record<CheckState, string> = {
  passed: "check",
  failed: "close",
  running: "",
  notRun: "",
  noRunner: "warning",
};

function Works({ detail }: { detail: TaskDetail }) {
  const tx = useTx();
  const works = worksOf(detail);
  if (!works.length) return null;
  const passed = works.filter((w) => w.state === "passed").length;
  const tried = works.some((w) => w.state !== "notRun");
  const done = detail.card.state === "done" && passed === works.length;
  return (
    <section>
      <h2>
        {done ? tx("What works now") : tx("When this is done")}
        {tried && !done && <small>{tx`${passed} of ${works.length} work`}</small>}
      </h2>
      <ul className={styles.works}>
        {works.map(({ check, state }) => {
          const proof = check.proof.find((p) => p.available);
          return (
            <li key={check.id} data-check={state}>
              {state === "running" ? (
                <Spinner size={12} />
              ) : state === "notRun" ? (
                <i />
              ) : (
                <Icon name={WORKS[state]} size={14} />
              )}
              <span>
                <CodeText>{check.text}</CodeText>
                {(state === "failed" || state === "noRunner") && check.note && (
                  <small className={styles.why} {...tooltipAttrs(check.note, undefined, true)}>
                    <CodeText>{check.note}</CodeText>
                  </small>
                )}
              </span>
              {proof && state !== "notRun" && (
                <button
                  type="button"
                  className={styles.link}
                  onClick={() => void executeAction("factory.task.proof", { proof })}
                >
                  {tx("Show")}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Fact({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div>
      <dt>{name}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** Something that lives elsewhere; it opens in the browser where its address is known. */
function Outside({ url, tip, children }: { url: string | null; tip: string; children: string }) {
  if (!url) return children;
  return (
    <button
      type="button"
      className={styles.link}
      onClick={() => void openExternalUrl(url)}
      {...tooltipAttrs(tip, undefined, true)}
    >
      {children}
    </button>
  );
}

/** Where the work waits when it lands by pull request, and what its reviewers said. */
function InReview({ pr }: { pr: PullRequest }) {
  const tx = useTx();
  const open = pr.state === "open";
  return (
    <section>
      <h2>
        {tx`Pull request ${pr.id}`}
        <small>{open ? tx("Open") : pr.state === "merged" ? tx("Merged") : tx("Abandoned")}</small>
      </h2>
      <dl className={styles.facts}>
        <Fact name={tx("Into")}>{pr.target}</Fact>
        {open && (
          <Fact name={tx("Approvals")}>
            {pr.rejections > 0 ? tx`${pr.approvals}, ${pr.rejections} rejected` : pr.approvals}
          </Fact>
        )}
        {open && <Fact name={tx("Open comments")}>{pr.threads}</Fact>}
        {open && pr.checks && <Fact name={tx("Checks")}>{pr.checks}</Fact>}
      </dl>
      {open && pr.threads > 0 && (
        <p className={styles.said}>{tx("I fix what reviewers ask for. Replies in the pull request are yours.")}</p>
      )}
      {pr.url && (
        <Button size="small" onClick={() => void openExternalUrl(pr.url!)}>
          Open the Pull Request
        </Button>
      )}
    </section>
  );
}

function Facts({ detail, factory }: { detail: TaskDetail; factory: FactorySnapshot }) {
  const tx = useTx();
  const { card, landing, timeMs, links } = detail;
  const made = currentCandidate(detail);
  const done = card.state === "done";
  const version = landing?.version ?? card.version;
  const title = (id: number) => factory.cards.find((c) => c.id === id)?.title;
  const first = card.after.filter((id) => factory.cards.find((c) => c.id === id)?.state !== "done" || !done);
  const next = factory.cards.filter((c) => c.after.includes(card.id) && c.state !== "done").map((c) => c.id);
  const linked = links.filter((l) => !l.removed).length;
  const tasks = (ids: readonly number[]) => ids.map((id) => <TaskRef key={id} id={id} title={title(id)} />);
  return (
    <section>
      <h2>{tx("About it")}</h2>
      <dl className={styles.facts}>
        {done && version !== null && <Fact name={tx("Version")}>{version}</Fact>}
        {done && timeMs !== null && <Fact name={tx("Took")}>{duration(timeMs)}</Fact>}
        {done && card.costUsd !== null && <Fact name={tx("Cost")}>{money(card.costUsd)}</Fact>}
        {!done && (
          <Fact name={tx("Size")}>
            <SizeTag size={card.size} />
          </Fact>
        )}
        {!done && card.priority !== "normal" && (
          <Fact name={tx("Priority")}>
            <PriorityTag priority={card.priority} />
          </Fact>
        )}
        {made && (
          <Fact name={done ? tx("Changed") : tx("Changed so far")}>
            <button
              type="button"
              className={styles.link}
              onClick={() => showAgentView(taskRow(card.id), "changes")}
              {...tooltipAttrs(`+${made.added} −${made.removed}`, undefined, true)}
            >
              {made.files === 1 ? tx("1 file") : tx`${made.files} files`}
            </button>
          </Fact>
        )}
        {detail.ticket && (
          <Fact name={tx("Ticket")}>
            <Outside url={detail.ticket.url} tip={detail.ticket.title}>
              {detail.ticket.key}
            </Outside>
          </Fact>
        )}
        {!done && first.length > 0 && <Fact name={tx("Needs first")}>{tasks(first)}</Fact>}
        {next.length > 0 && <Fact name={done ? tx("Makes room for") : tx("Waiting for it")}>{tasks(next)}</Fact>}
        {!done && detail.excludes.length > 0 && <Fact name={tx("Not part of it")}>{detail.excludes.join(", ")}</Fact>}
        {!done && detail.personJudges.length > 0 && (
          <Fact name={tx("Only you can judge")}>{detail.personJudges.join(" ")}</Fact>
        )}
        {linked > 0 && (
          <Fact name={tx("Linked work")}>
            <button
              type="button"
              className={styles.link}
              onClick={() => void executeAction("factory.task.links", { task: card.id })}
            >
              {linked === 1 ? tx("1 task") : tx`${linked} tasks`}
            </button>
          </Fact>
        )}
      </dl>
    </section>
  );
}

/** What else an answer touches, in place of the facts while it waits. */
function Touches({ decision, factory, task }: { decision: Decision; factory: FactorySnapshot; task: number }) {
  const tx = useTx();
  const meaning = meaningOf(decision);
  const { about } = meaning;
  // One side alone is no choice, but a fact.
  const rest =
    meaning.sides.length === 1 ? [...meaning.sides.map((s) => `${s.title}: ${s.text}`), ...meaning.rest] : meaning.rest;
  const waits = decision.blocks.filter((id) => id !== task && !about.some((a) => a.task === id));
  const files = decision.diff?.match(/^\+\+\+ /gm)?.length ?? 0;
  if (!about.length && !rest.length && !waits.length && !files) return null;
  const title = (id: number) => factory.cards.find((c) => c.id === id)?.title;
  return (
    <section>
      <h2>{tx("What else it touches")}</h2>
      <ul className={styles.touches}>
        {about.map((a) => (
          <li key={a.task}>
            <TaskRef id={a.task} title={title(a.task)} />
            <small>{a.text}</small>
          </li>
        ))}
        {waits.map((id) => (
          <li key={id}>
            <TaskRef id={id} title={title(id)} />
            <small>{tx("Waits for the answer")}</small>
          </li>
        ))}
        {rest.map((l) => (
          <li key={l}>
            <LinkedText>{l}</LinkedText>
          </li>
        ))}
        {files > 0 && (
          <li>
            <button type="button" className={styles.link} onClick={() => showAgentView(taskRow(task), "changes")}>
              {tx("See the Proposed Change")}
            </button>
            <small>{files === 1 ? tx("1 file") : tx`${files} files`}</small>
          </li>
        )}
      </ul>
    </section>
  );
}

/** The thing itself: what each answer means, the work as it goes on, the result, or its design. */
function Stage({
  detail,
  factory,
  decision,
}: {
  detail: TaskDetail;
  factory: FactorySnapshot;
  decision: Decision | undefined;
}): ReactNode {
  const tx = useTx();
  const Tile = useAgentPlace((s) => s.live?.Tile);
  const now = useNow();
  const { card, landing } = detail;
  if (decision) {
    const { sides } = meaningOf(decision);
    const shown = sides.length
      ? sides
      : inOrder(decision.options).flatMap((o) => (o.detail ? [{ title: "", text: o.label, more: [o.detail] }] : []));
    if (shown.length > 1)
      return (
        <div className={styles.sides}>
          {shown.map((s) => (
            <section key={s.title + s.text}>
              {s.title && <b>{s.title}</b>}
              <h3>{s.text}</h3>
              {s.more.map((p) => (
                <p key={p}>{p}</p>
              ))}
            </section>
          ))}
        </div>
      );
  }
  const letter = landing?.candidate ?? currentCandidate(detail)?.letter;
  const asked = decision?.proof.find((p) => p.kind === "screenshot" && p.available);
  const live = liveOf(factory, card);
  const made = letter && card.state !== "building" ? pictureOf(detail, letter) : undefined;
  const picture = asked ?? made;
  if (!picture && live?.session && Tile && factory.host.connected)
    return (
      <button
        type="button"
        className={clsx(styles.stage, styles.live)}
        onClick={() => showAgentView(taskRow(card.id), "live")}
        aria-label={tx("Watch it live")}
      >
        <span className={styles.tile}>{createElement(Tile, { session: live.session })}</span>
      </button>
    );
  const design = detail.messages.flatMap((m) => m.proof).find((p) => p.kind === "screenshot" && p.available);
  const shown = picture ?? (letter ? pictureOf(detail, letter) : undefined) ?? design;
  if (!shown) return null;
  const from = detail.messages.findLast((m) => m.proof.some((p) => p.digest === shown.digest));
  const age = from && duration(now - from.atMs);
  const version = landing?.version ?? card.version;
  return (
    <figure className={styles.stage}>
      <ProofPicture proof={shown} />
      <figcaption>
        {shown === design && !made
          ? tx("The design")
          : card.state === "done" && version !== null
            ? tx`From Version ${version}`
            : age && tx`${age} ago`}
      </figcaption>
    </figure>
  );
}

function Actions({ detail, factory }: { detail: TaskDetail; factory: FactorySnapshot }): ReactNode {
  const tx = useTx();
  const [busy, setBusy] = useState(false);
  const { card, workspace, landing } = detail;
  const made = currentCandidate(detail);
  if (!factory.host.connected)
    return (
      <Button
        size="small"
        icon="refresh"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          // A window opened on the server reconnects itself; elsewhere the factory's own link is asked.
          if (getAction("remote.reconnect")) await executeAction("remote.reconnect");
          await refreshFactory();
          setBusy(false);
        }}
      >
        Reconnect
      </Button>
    );
  if (card.state === "planned" || card.hold?.reason === "setAside") {
    const aside = card.hold?.reason === "setAside";
    return (
      <>
        <Button
          size="small"
          variant={aside ? "secondary" : "ghost"}
          onClick={() =>
            void act(
              aside
                ? { type: "takeBack", task: card.id }
                : { type: "setAside", task: card.id, reason: tx("Not now, you said.") },
            )
          }
        >
          {aside ? "Go On with It" : "Not Now"}
        </Button>
        <Button size="small" onClick={() => writeToLead(card.id)}>
          Change It
        </Button>
      </>
    );
  }
  const letter = landing?.candidate ?? made?.letter;
  const recording = letter && proofOf(detail, letter).find((p) => p.kind === "recording" && p.available);
  const plays = playsCandidates();
  const web = workspace.running && /^https?:\/\//.test(workspace.running) ? workspace.running : null;
  return (
    <>
      {recording && (
        <Button size="small" onClick={() => void executeAction("factory.task.proof", { proof: recording })}>
          Play the Recording
        </Button>
      )}
      {letter && plays ? (
        <Button
          size="small"
          variant="primary"
          icon="run"
          onClick={() => void executeAction(plays, { task: card.id, letter })}
        >
          Play It Yourself
        </Button>
      ) : (
        web && (
          <Button
            size="small"
            variant="primary"
            icon="run"
            onClick={() => void executeAction("browser.openUrl", { url: web, focus: true })}
          >
            Try It Yourself
          </Button>
        )
      )}
    </>
  );
}

export function Overview({ detail, factory }: { detail: TaskDetail; factory: FactorySnapshot }) {
  const tx = useTx();
  const all = useFactory((s) => s.factory?.decisions);
  const decision = waitingDecision(detail, all ?? []);
  const { card } = detail;
  const line = lineOf(detail, factory, decision, factory.host);
  const passed = detail.landing?.suitePassed ?? null;
  const total = detail.landing?.suiteTotal ?? passed;
  return (
    <article className={styles.page}>
      <Way detail={detail} />
      <header className={styles.head}>
        <h1>
          {card.title} <span>#{card.id}</span>
        </h1>
        <div className={styles.actions}>
          <Actions detail={detail} factory={factory} />
        </div>
        <p>
          <LinkedText>{line}</LinkedText>
        </p>
        {card.state === "planned" && detail.goal !== line && (
          <p className={styles.goal}>
            <LinkedText>{detail.goal}</LinkedText>
          </p>
        )}
      </header>
      <Stage detail={detail} factory={factory} decision={decision} />
      {detail.findings && (
        <section>
          <h2>{tx("What it found")}</h2>
          <MessageText text={detail.findings} />
        </section>
      )}
      <div className={styles.below}>
        <Works detail={detail} />
        <div className={styles.beside}>
          {decision && <Touches decision={decision} factory={factory} task={card.id} />}
          {(!decision || decision.kind === "pullRequest") && <Facts detail={detail} factory={factory} />}
          {card.pullRequest && <InReview pr={card.pullRequest} />}
        </div>
      </div>
      {passed !== null && (
        <button
          type="button"
          className={styles.link}
          onClick={() => void showTab({ task: card.id, view: "history" }, true)}
        >
          {tx`Tried again with everything else: ${passed} of ${total} passed`}
        </button>
      )}
    </article>
  );
}
