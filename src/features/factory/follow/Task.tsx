/** One task as it goes on, or the Lead: who has it, what they do, every step so far, and the ways to step in. */
import { useEffect, useRef, useState, type RefObject } from "react";
import { executeAction } from "@/platform/actions";
import { useT, useTx } from "@/platform/i18n";
import type { FactorySnapshot, Member, TaskCard, TaskDetail } from "@/platform/ipc";
import { shortcutLabel } from "@/platform/keymap";
import { Icon, IconButton, Menu, Spinner, StatusMark, tooltipAttrs, type IconName, type MenuItem } from "@/ui";
import { duration, now, useNow } from "../shared/format";
import { calledIn } from "../shared/mentions";
import { nameOf, titleBeside } from "../shared/names";
import { RoleFace } from "../shared/RoleFace";
import { TaskStatus } from "../shared/TaskStatus";
import { loadTask, useFactory } from "../store";
import { giveToAnother, setAside } from "../task/doing";
import { editThere, openTask } from "../task/open";
import { short, tokensOf, turnsOf } from "../task/usage";
import { Away } from "./Away";
import styles from "./follow.module.css";
import { Foot } from "./Foot";
import { isBehind, newSteps, standingOf, stepInView, wasAway, type Standing } from "./model";
import { Note, Question } from "./Note";
import { NoSteps } from "./Nobody";
import { Rail } from "./Rail";
import { memberOf, type FollowRow } from "./rows";
import { Say } from "./Say";
import { Stage } from "./Stage";
import { canHold, holdMember } from "./stepIn";
import { useFollow } from "./store";

function Mark({ standing, card }: { standing: Standing; card: TaskCard }) {
  switch (standing.is) {
    case "asks":
      return <StatusMark kind="needsYou" />;
    case "failed":
      return <StatusMark kind="failed" />;
    case "held":
      return <StatusMark kind="setAside" />;
    default:
      return <TaskStatus state={card.state} iconOnly />;
  }
}

function Fact({ icon, tip, children }: { icon?: IconName; tip: string; children: string }) {
  return (
    <span className={styles.fact} {...tooltipAttrs(tip, undefined, true)}>
      {icon && <Icon name={icon} size={12} />}
      {children}
    </span>
  );
}

function Facts({ card, detail, sinceMs }: { card: TaskCard | null; detail?: TaskDetail; sinceMs: number | null }) {
  const tx = useTx();
  const atMs = useNow();
  const tokens = tokensOf(turnsOf(detail?.usage?.sessions ?? []));
  return (
    <span className={styles.facts}>
      {sinceMs !== null && (
        <Fact icon="clock" tip={tx("How long it has been at this")}>
          {duration(atMs - sinceMs)}
        </Fact>
      )}
      {tokens.known && (
        <Fact icon="layers" tip={tx`${short(tokens.all)} tokens on this task`}>
          {short(tokens.all)}
        </Fact>
      )}
      {card && card.checksTotal > 0 && (
        <Fact icon="check" tip={tx`${card.checksPassed} of ${card.checksTotal} acceptance criteria hold`}>
          {`${card.checksPassed}/${card.checksTotal}`}
        </Fact>
      )}
    </span>
  );
}

function More({ card, member, fixed, who }: { card: TaskCard | null; member: Member; fixed: boolean; who: string }) {
  const tx = useTx();
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const stop: MenuItem = { kind: "action", action: "factory.follow.stop", label: "Stop Following" };
  const role = member.role === "tester" ? "tester" : "builder";
  const items: MenuItem[] = !card
    ? [{ label: "Open the Plan", run: () => void executeAction("factory.plan.open") }, { kind: "separator" }, stop]
    : [
        { label: "Open the Task", run: () => void openTask(card.id) },
        { label: "Edit There", run: () => void editThere(card.id) },
        ...(fixed || card.state === "done"
          ? []
          : ([
              { kind: "separator" },
              ...(canHold(member) && (member.role === "builder" || member.role === "tester")
                ? [
                    {
                      label: role === "tester" ? "Give It to Another Tester" : "Give It to Another Builder",
                      run: () => void giveToAnother(card.id, role),
                    },
                  ]
                : []),
              { label: "Set the Task Aside", run: () => void setAside(card.id) },
            ] satisfies MenuItem[])),
        { kind: "separator" },
        stop,
      ];
  return (
    <>
      <IconButton
        ref={button}
        icon="more"
        size="small"
        title="More"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      />
      <Menu
        open={open}
        onClose={() => setOpen(false)}
        anchor={button}
        placement="bottom-end"
        aria-label={tx`More about the ${who}`}
        items={items}
      />
    </>
  );
}

/** For whom the picture began to stand still, and since when. */
interface Gone {
  of: string;
  seen: number;
  ms: number;
}

/** What to tell of the time the person was away: decided once, so that looking at it does not take it away. */
function useAway(of: string): [Gone | null, () => void] {
  const state = useFollow();
  const [gone, setGone] = useState<Gone | null>(null);
  const [closed, setClosed] = useState("");
  const isLong = wasAway(state, now());
  const key = `${of}:${state.seen}`;
  if (gone && (gone.of !== of || !isBehind(state))) setGone(null);
  else if (!gone && isLong && closed !== key) setGone({ of, seen: state.seen, ms: now() - state.seenMs });
  const close = () => {
    setClosed(key);
    setGone(null);
  };
  return [gone, close];
}

interface TaskProps {
  factory: FactorySnapshot;
  card: TaskCard | null;
  /** As Everyone has it; none once nobody has the task. */
  row: FollowRow | undefined;
  fixed: boolean;
  saying: boolean;
  onSay: (open: boolean) => void;
  /** The message box takes no words for the Lead: they go to its own talk. */
  writeButton: RefObject<HTMLButtonElement | null>;
  onWrite: () => void;
}

export function Task({ factory, card, row, fixed, saying, onSay, writeButton, onWrite }: TaskProps) {
  const tx = useTx();
  const t = useT();
  const state = useFollow();
  const { steps, bodies, at, seen, total, more, lost, list } = state;
  const id = card?.id ?? null;
  const detail = useFactory((s) => (id === null ? undefined : s.details.get(id)));
  useEffect(() => {
    // What it says beside the steps; without it the steps are still there.
    if (id !== null) loadTask(id).catch(() => undefined);
  }, [id]);
  const [away, closeAway] = useAway(id === null ? "lead" : `task:${id}`);

  const step = stepInView(state) ?? steps.at(-1);
  const newest = steps.at(-1);
  const standing = standingOf(factory, card, steps.slice(-1));
  const present = row?.member ?? (newest && memberOf(factory, newest));
  const inView = step ? memberOf(factory, step) : present;
  if (!present || !inView)
    return card && !lost ? (
      <NoSteps task={card.id} gone={detail?.workspace.state === "reclaimed"} />
    ) : (
      <div className={styles.nobody}>{lost && lost !== "reconnecting" ? lost : <Spinner size={16} />}</div>
    );

  const isNewest = step === newest;
  const isLive = at === null;
  const isGoing = standing.is === "live";
  const isHeld = standing.is === "held";
  const name = calledIn(inView.name, factory.members);
  const who = calledIn(present.name, factory.members);
  const isOver = standing.is === "done";
  const say = step?.say ?? (step ? "" : row?.doing);
  const next = isNewest && isGoing ? step?.next : null;
  const toLead = present.role === "lead";
  return (
    <>
      <header className={styles.head}>
        <RoleFace role={inView.role} size={22} title={name} />
        <div className={styles.headWords}>
          <div className={styles.headLine}>
            <b className={styles.name}>{name}</b>
            {card && <Mark standing={standing} card={card} />}
            {card && (
              <button
                type="button"
                className={styles.taskLink}
                onClick={() => void openTask(card.id)}
                {...tooltipAttrs(
                  detail?.workspace.path ? `${tx("Open the Task")}\n${detail.workspace.path}` : tx("Open the Task"),
                  undefined,
                  true,
                )}
              >
                {nameOf(card)}
              </button>
            )}
            <span className={styles.title}>{card ? titleBeside(card) : tx("the whole board")}</span>
            <span className={styles.grow} />
            <Facts card={card} detail={detail} sinceMs={isOver ? null : (row?.sinceMs ?? null)} />
            {!fixed && !isOver && (
              <IconButton
                ref={writeButton}
                icon="toolwindow-comments"
                size="small"
                title={tx`Write to the ${who}`}
                shortcut="M"
                pressed={toLead ? undefined : saying}
                data-follow-write=""
                onClick={onWrite}
              />
            )}
            {!fixed && card && canHold(present) && (isHeld || isGoing || standing.is === "asks") && (
              <IconButton
                icon={isHeld ? "resume" : "pause"}
                size="small"
                title={isHeld ? "Hand It Back" : "Stop at Its Next Step"}
                shortcut={shortcutLabel("agents.togglePause")}
                pressed={isHeld}
                data-follow-hold=""
                onClick={() => void holdMember(present.name, !isHeld)}
              />
            )}
            {card && (
              <IconButton
                icon="diff"
                size="small"
                title="Show Changes So Far"
                onClick={() => void executeAction("factory.task.changes", { task: card.id })}
              />
            )}
            <More card={card} member={present} fixed={fixed} who={who} />
          </div>
          {(say || next) && (
            <p className={styles.sayLine}>
              {say}
              {next && <span> {t("factory.follow.next", { next: next.replace(/[.。]$/, "") })}</span>}
            </p>
          )}
        </div>
      </header>
      {isNewest && (
        <Note
          factory={factory}
          card={card}
          member={present}
          standing={standing}
          step={step}
          before={steps.at(-2)}
          fixed={fixed}
        />
      )}
      {standing.is === "asks" && isNewest && (
        <Question key={standing.decision.id} decision={standing.decision} fixed={fixed} />
      )}
      {away && <Away factory={factory} steps={steps} seen={away.seen} ms={away.ms} onClose={closeAway} />}
      {step ? (
        <div className={styles.work}>
          <Stage step={step} body={bodies.get(step.id)} live={isLive && isNewest} />
          <Rail
            factory={factory}
            steps={steps}
            detail={detail}
            shown={step.id}
            live={isLive}
            seen={seen}
            isGoing={isGoing}
            more={more}
            open={list}
            fixed={fixed}
          />
        </div>
      ) : lost === null && total === 0 && card ? (
        <NoSteps task={card.id} gone={detail?.workspace.state === "reclaimed"} />
      ) : (
        <div className={styles.nobody}>{lost && lost !== "reconnecting" ? lost : <Spinner size={16} />}</div>
      )}
      {saying && !toLead && !fixed && card && !isOver && (
        <Say key={card.id} task={card.id} member={present} who={who} onSent={() => onSay(false)} />
      )}
      {step && (
        <Foot
          factory={factory}
          steps={steps}
          step={step}
          total={total}
          more={more}
          standing={standing}
          held={!isLive}
          behind={isBehind(state)}
          fresh={newSteps(state).length}
          lost={lost}
          list={list}
        />
      )}
    </>
  );
}
