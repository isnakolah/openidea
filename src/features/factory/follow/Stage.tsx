/** The picture: one step of a member, with the look its kind has. */
import clsx from "clsx";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { useTx } from "@/platform/i18n";
import { Icon, IconButton, Spinner, tooltipAttrs, type IconName } from "@/ui";
import { isFixed } from "../board/model";
import { clock, duration, useNow } from "../shared/format";
import { calledIn } from "../shared/mentions";
import { useFactory } from "../store";
import { Build } from "./bodies/Build";
import { Commits } from "./bodies/Commits";
import { Lines } from "./bodies/Lines";
import { Page } from "./bodies/Page";
import { Rows } from "./bodies/Plan";
import { Read } from "./bodies/Read";
import { Output } from "./bodies/Run";
import { Tests } from "./bodies/Tests";
import styles from "./follow.module.css";
import { hasSecret, isFailed, isWithheld } from "./model";
import { memberOf } from "./rows";
import { notKept, said } from "./sentences";
import { canHold, hasRun, openingOf, takeOver } from "./stepIn";
import { hold } from "./store";
import type { StepBody, WorkStep, WorkStepKind } from "./types";

const ICONS: Record<WorkStepKind, IconName> = {
  read: "file-text",
  edit: "edit",
  run: "terminal",
  tests: "test-passed",
  criteria: "test-passed",
  build: "toolwindow-build",
  page: "web",
  commits: "commit",
  review: "review-comment",
  plan: "list",
  talk: "toolwindow-comments",
  other: "step-active",
};

/** What kind of step it is; red when it failed. */
export function StepIcon({ step }: { step: WorkStep }) {
  return (
    <span className={clsx(styles.kind, isFailed(step) && styles.wrong)}>
      <Icon name={ICONS[step.kind]} size={14} />
    </span>
  );
}

/** Told by its last lines rather than by its first. */
const TOLD_BY_END: ReadonlySet<WorkStepKind> = new Set<WorkStepKind>(["run", "build", "tests"]);
/** Named by the thing itself, as it is written. */
const AS_WRITTEN: ReadonlySet<WorkStepKind> = new Set<WorkStepKind>(["read", "edit", "run", "page", "review"]);

const splitPath = (path: string): [folder: string, name: string] => {
  const at = path.lastIndexOf("/");
  return [path.slice(0, Math.max(0, at)), path.slice(at + 1)];
};

function useHint(step: WorkStep): string {
  const tx = useTx();
  const { kind, startedMs, endedMs, joined, exit, of } = step;
  const isRunning = endedMs === null;
  const at = useNow(isRunning ? 1_000 : 60_000);
  const ms = Math.max(0, (endedMs ?? at) - startedMs);
  const time = ms < 60_000 ? tx`${Math.round(ms / 1_000)} s` : duration(ms);
  if (kind === "edit" && joined > 1) return tx`${joined} edits in ${time}, shown as one`;
  if (kind === "page") return step.picture ? tx`Picture of ${clock(endedMs ?? startedMs)}` : "";
  if (kind === "review" && of) return tx`${of.done} of ${of.all} files read`;
  if (kind === "commits" || kind === "talk") return "";
  if (isRunning) return kind === "run" || kind === "tests" || kind === "build" ? tx`running, ${time}` : "";
  if (kind === "run" && exit !== null) return tx`exit ${exit}, ${time}`;
  return kind === "run" || kind === "tests" || kind === "build" || kind === "criteria" ? time : "";
}

function Head({ step, live }: { step: WorkStep; live: boolean }) {
  const tx = useTx();
  const hint = useHint(step);
  const factory = useFactory((s) => s.factory);
  const { kind, object, path, added, removed, count } = step;
  const isOne = AS_WRITTEN.has(kind) && !!object && !(count !== null && count > 1);
  const [folder, name] = path && kind !== "read" ? splitPath(path) : ["", ""];
  const title = isOne ? object : name || said(step, tx);
  const opening = openingOf(step);
  const isPage = kind === "page";
  const canTake =
    live &&
    step.endedMs === null &&
    !!factory &&
    !isFixed(factory) &&
    (isPage ? canHold(step) : kind === "run" && hasRun(step));
  const who = calledIn(step.member, factory?.members ?? []);
  return (
    <header className={styles.stageHead}>
      <StepIcon step={step} />
      <span
        className={clsx(styles.stageTitle, (isOne || name) && styles.mono)}
        {...tooltipAttrs(title, undefined, true)}
      >
        {title}
      </span>
      {folder && <span className={styles.stageFolder}>{folder}</span>}
      {(!!added || !!removed) && (
        <span className={styles.stageCounts}>
          {!!added && <span className={styles.good}>+{added}</span>}
          {!!removed && <span className={styles.gone}>{`\u2212${removed}`}</span>}
        </span>
      )}
      <span className={styles.grow} />
      <span className={styles.hint}>{hint}</span>
      {canTake && (
        <IconButton
          icon="hand"
          size="small"
          title={
            isPage
              ? tx`Take Over the Page: the ${who} stops at its next step`
              : tx`Take Over the Run: the ${who} leaves it alone`
          }
          onClick={() => void takeOver(step)}
        />
      )}
      {opening && (
        <IconButton icon="external-link" size="small" title={tx(opening.tip)} onClick={() => void opening.run()} />
      )}
    </header>
  );
}

function Quiet({ children }: { children: ReactNode }) {
  return <div className={styles.empty}>{children}</div>;
}

function Body({ step, body }: { step: WorkStep; body: StepBody | undefined }) {
  const tx = useTx();
  const factory = useFactory((s) => s.factory);
  const secret = hasSecret(step);
  const gone = notKept(step, tx);
  if (gone) return <Quiet>{gone}</Quiet>;
  // Its texts come in a moment; until then the head says what is known.
  if (isWithheld(step)) return null;
  if (step.kind === "page") return <Page step={step} />;
  if (step.body === "dropped") return <Quiet>{tx("Its content was not kept.")}</Quiet>;
  if (!body)
    return step.body === "kept" ? (
      <Quiet>
        <Spinner size={16} />
      </Quiet>
    ) : (
      <Quiet>{said(step, tx)}</Quiet>
    );
  switch (step.kind) {
    case "read":
      return <Read body={body} />;
    case "run":
      return <Output body={body} secret={secret} onConsole={openingOf(step)?.run} />;
    case "tests":
    case "criteria":
      return <Tests step={step} body={body} secret={secret} />;
    case "build":
      return <Build step={step} body={body} secret={secret} />;
    case "commits":
      return <Commits body={body} />;
    default:
      // What was planned, reviewed or asked may come with a change, points, or words.
      return (
        <>
          {(body.diff || body.notes.length > 0) && (
            <Lines body={body} by={memberOf({ members: factory?.members ?? [] }, step)} />
          )}
          {body.files.length > 0 && !body.diff && <Read body={body} />}
          <Rows rows={body.rows} />
          <Output body={body} secret={secret} />
        </>
      );
  }
}

/** After a turn of the wheel or a key, what scrolls within this time is the person's doing. */
const HAND_MS = 400;
const NEAR_END = 24;

interface StageProps {
  step: WorkStep;
  body: StepBody | undefined;
  /** The picture goes along with the work. */
  live: boolean;
  /** In the look above the line, which holds nothing. */
  small?: boolean;
}

export function Stage({ step, body, live, small = false }: StageProps) {
  const tx = useTx();
  const box = useRef<HTMLDivElement>(null);
  const shown = useRef<number | null>(null);
  const wasAtEnd = useRef(true);
  const hand = useRef({ down: false, at: -Infinity });

  // Another step begins at its first line, or at its last ones. The same step stays where the reader has it.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const isOther = shown.current !== step.id;
    if (isOther && (body || step.body !== "kept")) shown.current = step.id;
    const byEnd = TOLD_BY_END.has(step.kind);
    if (isOther) el.scrollTop = byEnd ? el.scrollHeight : 0;
    else if (byEnd && live && wasAtEnd.current) el.scrollTop = el.scrollHeight;
  }, [step.id, step.kind, step.body, body, live]);

  const byHand = () => void (hand.current.at = performance.now());
  const read = () => live && !small && hold();
  const onScroll = () => {
    const el = box.current;
    if (el) wasAtEnd.current = el.scrollHeight - el.clientHeight - el.scrollTop < NEAR_END;
    if (hand.current.down || performance.now() - hand.current.at < HAND_MS) read();
  };
  const onSelect = () => {
    hand.current.down = false;
    const selection = document.getSelection();
    if (selection && !selection.isCollapsed && box.current?.contains(selection.anchorNode)) read();
  };
  return (
    <section className={clsx(styles.stage, small && styles.small)} aria-label={tx("What happens")}>
      <Head step={step} live={live} />
      <div
        ref={box}
        className={styles.stageBody}
        data-follow-stage={step.id}
        data-page-first={small ? undefined : ""}
        role="group"
        aria-label={said(step, tx)}
        // It scrolls with the arrow keys.
        // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={0}
        onWheel={byHand}
        onTouchMove={byHand}
        onKeyDown={byHand}
        onPointerDown={() => void (hand.current.down = true)}
        onPointerUp={onSelect}
        onPointerCancel={() => void (hand.current.down = false)}
        onPointerLeave={() => void (hand.current.down = false)}
        onScrollCapture={onScroll}
      >
        <Body step={step} body={body} />
      </div>
    </section>
  );
}
