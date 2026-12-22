/** The exact candidate under test, with its checks: running, failed, interrupted, sent back or proven. */
import clsx from "clsx";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { Candidate, Proof, TaskCheck, TaskDetail } from "@/platform/ipc";
import { Button, Icon, tooltipAttrs } from "@/ui";
import { MessageText } from "../shared/Message";
import { clock, when } from "../shared/format";
import { personLabel, Tag } from "../shared/ui";
import { useFactory } from "../store";
import { openTask, showTab } from "./open";
import { BackToWork, Card, ChecksCard, Facts, ProofPicture } from "./parts";
import { currentCandidate, pictureOf, proofOf, workerOf } from "./places";
import { hasPlace, showInPlace } from "./surface";
import styles from "./task.module.css";

const short = (commit: string) => commit.slice(0, 7);

/** Where the result runs, which candidate it is, and what this view is of. */
function PlaceBar({ detail, candidate, children }: { detail: TaskDetail; candidate?: Candidate; children: ReactNode }) {
  const done = detail.card.state === "done";
  const tx = useTx();
  const kind = useFactory((s) => s.factory?.kind);
  const { running } = detail.workspace;
  const address = running?.replace(/^https?:\/\//, "");
  const web = !!running && /^https?:\/\//.test(running);
  const place = hasPlace();
  return (
    <div className={styles.bar}>
      {address && (
        <button
          type="button"
          className={styles.address}
          disabled={!web && !place}
          aria-label={tx`Open ${address} in ${kind?.surfaceTitle ?? tx("Browser")}`}
          onClick={() =>
            showInPlace(detail.card.id) || void executeAction("browser.openUrl", { url: running, focus: true })
          }
        >
          <Icon name="web" size={14} />
          <span>{address}</span>
        </button>
      )}
      {candidate && (
        <span className={styles.exact}>
          <Icon name="lock" size={12} />
          {tx`Candidate ${candidate.letter}`} · {short(candidate.commit)}
        </span>
      )}
      <span className={clsx(styles.arrival, done && styles.arrivalDone)}>{children}</span>
      <BackToWork />
    </div>
  );
}

const momentIn = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;

const openProof = (proof: Proof) => void executeAction("factory.task.proof", { proof });

function FailedCheck({
  check,
  number,
  detail,
  letter,
}: {
  check: TaskCheck;
  number: number;
  detail: TaskDetail;
  letter: string;
}) {
  const tx = useTx();
  const recording = check.proof.find((p) => p.available);
  const { path, state } = detail.workspace;
  const moment = recording?.momentMs == null ? null : tx`${momentIn(recording.momentMs)} in the recording`;
  return (
    <Card tone="bad" icon={<Icon name="close" size={12} />} title={tx`Check ${number} failed on candidate ${letter}`}>
      <Facts
        rows={[
          ["Check", check.text],
          ["Expected", check.expected],
          ["Seen", check.note],
          ["Where", [recording?.detail, moment].filter(Boolean).join(" · ")],
        ]}
      />
      <div className={styles.buttons}>
        {recording && (
          <Button size="small" icon="run" onClick={() => openProof(recording)}>
            Play the Recording
          </Button>
        )}
        {state === "ready" && path && (
          <Button
            size="small"
            variant="ghost"
            onClick={() => void executeAction("factory.task.worktree", { task: detail.card.id })}
          >
            Open the Builder’s Worktree
          </Button>
        )}
      </div>
    </Card>
  );
}

/** What was seen, up to the end of its first sentence. */
const inShort = (text: string) => /^.*?[.!?](?=\s|$)/s.exec(text)?.[0] ?? text;

/** The failed checks in a line each, where there is no room for their cards. */
function FailedLines({
  failed,
  detail,
  letter,
  open,
  onOpen,
}: {
  failed: readonly TaskCheck[];
  detail: TaskDetail;
  letter: string;
  open: boolean;
  onOpen: () => void;
}) {
  const tx = useTx();
  return (
    <div className={styles.failedLines}>
      {failed.map((c, i) => {
        const why = c.note ?? c.text;
        return (
          <div key={c.id} role="status">
            <Icon name="warning" size={14} />
            <b>{tx`Check ${detail.checks.indexOf(c) + 1} failed on candidate ${letter}.`}</b>
            <span {...tooltipAttrs(why, undefined, true)}>{inShort(why)}</span>
            {i === 0 && (
              <button type="button" className={styles.link} aria-expanded={open} onClick={onOpen}>
                {open ? tx("Hide Details") : tx("Details")}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Below this width of the page a failed check is a line; `task.module.css` stacks the page there too. */
const NARROW = 640;

function useNarrow() {
  const page = useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = useState(false);
  useLayoutEffect(() => {
    const el = page.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(([entry]) => setNarrow(entry!.contentRect.width <= NARROW));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return [page, narrow] as const;
}

/** The host stopped in the middle of the run and went on from what was saved. */
function Interrupted({ detail }: { detail: TaskDetail }) {
  const tx = useTx();
  const resumed = useFactory((s) => s.factory?.resumed);
  const line = resumed?.tasks.find((t) => t.task === detail.card.id);
  if (!resumed || !line) return null;
  return (
    <Card
      tone="warn"
      icon={<Icon name="refresh" size={14} />}
      title={tx`The run was interrupted at ${line.cutOff} and has resumed`}
    >
      <dl className={styles.facts}>
        <div>
          <dt>{clock(resumed.downMs)}</dt>
          <dd>
            <b>{tx("Interrupted.")}</b> {resumed.reason}
          </dd>
        </div>
        <div>
          <dt>{clock(resumed.upMs)}</dt>
          <dd>
            <b>{tx("Resumed by itself")}</b> {line.resumedAt}
          </dd>
        </div>
        <div>
          <dt>{tx("Kept")}</dt>
          <dd>{line.saved}</dd>
        </div>
      </dl>
    </Card>
  );
}

function LastWorking({ detail }: { detail: TaskDetail }) {
  const tx = useTx();
  const version = useFactory((s) => s.factory?.versions.find((v) => v.current));
  if (!version || version.task === null || version.task === detail.card.id) return null;
  return (
    <Card icon={<Icon name="check" size={14} />} title={tx`Last working result: Version ${version.number}`}>
      <p className={styles.quiet}>{tx`Accepted ${when(version.atMs)}. It does not include #${detail.card.id} yet.`}</p>
      <div className={styles.buttons}>
        <Button size="small" onClick={() => void openTask(version.task!)}>
          {tx`Open Version ${version.number}`}
        </Button>
      </div>
    </Card>
  );
}

/** What the factory proved again once the candidate joined everyone else's work. */
function Integrated({ detail }: { detail: TaskDetail }) {
  const tx = useTx();
  const { landing } = detail;
  const replaced = useFactory((s) => s.factory?.versions.some((v) => v.number === landing?.version && !v.current));
  if (!landing) return null;
  const { branch, version, rechecked, suitePassed, suiteTotal } = landing;
  const rows: [string, string][] = [
    [tx`The same checks, run again on ${branch}`, tx`${rechecked} passed`],
    ...(suitePassed === null
      ? []
      : [
          [
            tx("The whole test suite"),
            suiteTotal !== null && suitePassed < suiteTotal
              ? tx`${suitePassed} of ${suiteTotal} passed`
              : tx`${suitePassed} passed`,
          ] as [string, string],
        ]),
    [tx`Saved as Version ${version}`, replaced ? tx("kept") : tx("current")],
    ...(landing.recoveryKept ? [[tx("Recovery point"), tx("kept")] as [string, string]] : []),
  ];
  return (
    <>
      <p className={styles.joined}>
        <Icon name="chevron-down" size={12} />
        {tx`Candidate ${landing.candidate} was integrated on ${branch}`}
      </p>
      <Card
        tone="good"
        title={tx("The factory proved the integrated result")}
        side={`${short(landing.commit)} · ${clock(landing.atMs)}`}
      >
        <ul className={styles.checks}>
          {rows.map(([what, result]) => (
            <li key={what} className={`${styles.check} ${styles.passed}`}>
              <Icon name="check" size={12} />
              <span>{what}</span>
              <em>{result}</em>
            </li>
          ))}
        </ul>
        <p className={styles.quiet}>{tx`Run again because ${branch} also holds everyone else’s work.`}</p>
      </Card>
    </>
  );
}

export function CandidatePage({ detail }: { detail: TaskDetail }) {
  const tx = useTx();
  const candidate = currentCandidate(detail);
  const tester = detail.people.find((m) => m.role === "tester" && m.state !== "gone");
  const done = detail.card.state === "done";
  const proven = detail.rounds.find((r) => r.number === candidate?.round)?.readyMs;
  const interrupted = useFactory((s) => !!s.factory?.resumed?.tasks.some((t) => t.task === detail.card.id));
  const [page, narrow] = useNarrow();
  /** In a narrow page a failed check is a line until its details are asked for. */
  const [details, setDetails] = useState(false);
  if (!candidate) return <p className={styles.lost}>{tx("No candidate was handed over yet.")}</p>;
  const { letter } = candidate;
  const picture = pictureOf(detail, letter);
  const failed = done ? [] : detail.checks.filter((c) => c.state === "failed" && (c.candidate ?? letter) === letter);
  const before = detail.candidates[detail.candidates.indexOf(candidate) - 1];
  const who = tester ? personLabel(tester.name, tester) : tx("The Tester");
  const recording = proofOf(detail, letter).find((p) => p.kind === "recording" && p.available);
  return (
    <div ref={page} className={styles.result}>
      <PlaceBar detail={detail} candidate={candidate}>
        <Icon name={done ? "check" : "info"} size={14} />
        {done && detail.landing
          ? tx`Done · Version ${detail.landing.version} on ${detail.landing.branch}`
          : detail.card.state === "testing"
            ? tx`Exactly what ${who} is testing`
            : tx`What ${who} tested`}
      </PlaceBar>
      {narrow && failed.length > 0 && (
        <FailedLines
          failed={failed}
          detail={detail}
          letter={letter}
          open={details}
          onOpen={() => setDetails(!details)}
        />
      )}
      <div className={styles.resultBody} data-details={(narrow && details) || undefined}>
        {picture && (
          <figure>
            <ProofPicture proof={picture} mark={failed.length > 0} />
            {picture.detail && <figcaption>{picture.detail}</figcaption>}
          </figure>
        )}
        <div className={styles.stack}>
          <Interrupted detail={detail} />
          {(!narrow || details) &&
            failed.map((c) => (
              <FailedCheck key={c.id} check={c} number={detail.checks.indexOf(c) + 1} detail={detail} letter={letter} />
            ))}
          <ChecksCard
            detail={detail}
            letter={letter}
            title={done ? tx`${who} proved the candidate` : tx`Checks on candidate ${letter}`}
            side={done ? `${short(candidate.commit)} · ${clock(proven ?? candidate.atMs)}` : null}
            note={
              done
                ? tx`Run on candidate ${letter} alone, before it joined the rest of the project.`
                : tx("Only a Tester can pass a check. The run is recorded by the factory, not by the Tester.")
            }
          />
          <Integrated detail={detail} />
          {!done && interrupted && <LastWorking detail={detail} />}
          <div className={styles.buttons}>
            <Button
              size="small"
              icon="diff"
              onClick={() =>
                void showTab({ task: detail.card.id, view: "changes", letter, against: before?.letter ?? null }, true)
              }
            >
              {before ? tx`What Changed from ${before.letter} to ${letter}` : tx("What Changed")}
            </Button>
            {done && recording && (
              <Button size="small" variant="ghost" icon="run" onClick={() => openProof(recording)}>
                Play the Proof
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Sent back: what the Tester saw beside what comes next. */
export function ReturnedPage({ detail }: { detail: TaskDetail }) {
  const tx = useTx();
  const candidate = currentCandidate(detail);
  const round = detail.rounds.at(-1);
  const builder = workerOf(detail);
  const tester = detail.people.find((m) => m.role === "tester");
  if (!candidate) return null;
  const { letter } = candidate;
  const failed = detail.checks.filter((c) => c.state === "failed");
  const picture = pictureOf(detail, letter);
  // The layout someone answered with since it came back.
  const answer = detail.messages.findLast(
    (m) =>
      m.atMs >= (round?.askedMs ?? candidate.atMs) &&
      m.candidate === null &&
      m.proof.some((p) => p.kind === "screenshot"),
  );
  const drawing = answer?.proof.find((p) => p.kind === "screenshot");
  const author = answer && detail.people.find((m) => m.name === answer.author);
  return (
    <div className={styles.result}>
      <PlaceBar detail={detail}>
        <Icon name="info" size={14} />
        {round ? tx`Back from Testing, ${clock(round.askedMs)}` : tx("Back from Testing")}
      </PlaceBar>
      <div className={styles.beside}>
        <section>
          <h2>
            {tx`Candidate ${letter}`} <code>{short(candidate.commit)}</code>{" "}
            {failed.map((c) => (
              <Tag key={c.id} tone="danger">{tx`Check ${detail.checks.indexOf(c) + 1} failed`}</Tag>
            ))}
          </h2>
          {picture && <ProofPicture proof={picture} mark />}
          <Card tone="bad" title={tx`What ${tester ? personLabel(tester.name, tester) : tx("the Tester")} saw`}>
            {failed.map((c) => (
              <p key={c.id}>{c.note ?? c.text}</p>
            ))}
          </Card>
        </section>
        <section>
          <h2>
            {answer ? tx`${personLabel(answer.author, author)}’s answer` : tx("Next candidate")}{" "}
            {builder && answer && <Tag tone="accent">{tx`Answer to ${personLabel(builder.name, builder)}`}</Tag>}
          </h2>
          {drawing && <ProofPicture proof={drawing} />}
          <Card title={tx("What changes in the next candidate")}>
            {(round?.asked.length ? round.asked : [answer?.text ?? tx("Nothing was asked for in words.")]).map(
              (text) => (
                <p key={text}>
                  <MessageText text={text} />
                </p>
              ),
            )}
          </Card>
        </section>
      </div>
    </div>
  );
}
