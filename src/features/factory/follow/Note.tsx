/** Over the picture: why the work does not go on, or that somebody else has it, and what can be done. Said once. */
import clsx from "clsx";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { executeAction } from "@/platform/actions";
import { useT, useTx } from "@/platform/i18n";
import type { Decision, FactorySnapshot, HoldReason, Member, TaskCard } from "@/platform/ipc";
import { Button, Icon, Menu, StatusMark } from "@/ui";
import { modelName } from "../manage/team";
import { answerDecision, inOrder, wantsWords } from "../shared/decide";
import { clock } from "../shared/format";
import { worded } from "../shared/hostWords";
import { calledIn } from "../shared/mentions";
import { useModels, wantModels } from "../shared/models";
import { nameOf, plainNames } from "../shared/names";
import { isPassable } from "../shared/passable";
import { CodeText } from "../shared/ui";
import { act } from "../store";
import styles from "./follow.module.css";
import { aheadOf, type Standing } from "./model";
import { goOnNow, goOnWith, holdMember, modelsInstead } from "./stepIn";
import type { WorkStep } from "./types";

/** A button that is off while what it started runs. */
function Do({ run, primary, children }: { run: () => Promise<unknown>; primary?: boolean; children: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      size="small"
      variant={primary ? "primary" : "secondary"}
      // Not `disabled`: that would drop the keyboard.
      aria-disabled={busy || undefined}
      onClick={() => {
        if (busy) return;
        setBusy(true);
        void run().finally(() => setBusy(false));
      }}
    >
      {children}
    </Button>
  );
}

interface AnswersProps {
  decision: Decision;
  /** So many of them; all by default. */
  most?: number;
  /** An answer that needs words was chosen. */
  onWords: (option: string) => void;
  onOutcome?: (outcome: Awaited<ReturnType<typeof answerDecision>>) => void;
}

/** The answers to a question, the recommended one first. */
export function Answers({ decision, most, onWords, onOutcome }: AnswersProps) {
  return (
    <span className={styles.answers}>
      {inOrder(decision.options)
        .slice(0, most)
        .map((option, i) => (
          <Do
            key={option.id}
            primary={i === 0}
            run={async () => {
              if (wantsWords(option)) return onWords(option.id);
              onOutcome?.(await answerDecision(decision, option.id));
            }}
          >
            {option.label}
          </Do>
        ))}
    </span>
  );
}

/** What the member asks, answered where one sees what it is about. */
export function Question({ decision, fixed }: { decision: Decision; fixed: boolean }) {
  const tx = useTx();
  const [writing, setWriting] = useState<string | null>(null);
  const [words, setWords] = useState("");
  const [changed, setChanged] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (writing) field.current?.focus({ preventScroll: true });
  }, [writing]);
  const why = decision.why ?? decision.recommendation;
  return (
    <section className={styles.question} aria-label={tx("Question")} data-follow-question={decision.id}>
      <StatusMark kind="needsYou" size={16} />
      <div className={styles.questionWords}>
        <b>
          <CodeText>{decision.question}</CodeText>
        </b>
        {why && (
          <p>
            <CodeText>{why}</CodeText>
          </p>
        )}
        {changed && <p role="alert">{tx("The question changed meanwhile, so nothing was decided.")}</p>}
        {writing && (
          <form
            className={styles.words}
            onSubmit={(e) => {
              e.preventDefault();
              if (!words.trim()) return;
              void answerDecision(decision, writing, words.trim()).then((outcome) => {
                setChanged(outcome === "stale");
                if (outcome === "done") setWriting(null);
              });
            }}
            onKeyDown={(e) => {
              if (e.key !== "Escape") return;
              e.preventDefault();
              e.stopPropagation();
              setWriting(null);
            }}
          >
            <input
              ref={field}
              value={words}
              aria-label={tx("What should change?")}
              placeholder={tx("What should change?")}
              autoComplete="off"
              onChange={(e) => setWords(e.target.value)}
            />
            <Button size="small" variant="primary" type="submit" aria-disabled={!words.trim() || undefined}>
              Send
            </Button>
          </form>
        )}
      </div>
      {!fixed && !writing && (
        <Answers
          decision={decision}
          onWords={setWriting}
          onOutcome={(outcome) => setChanged(outcome === "stale")}
        />
      )}
    </section>
  );
}

type Tone = "plain" | "info" | "warning" | "danger";

function Bar({ tone, icon, title, actions, children }: BarProps) {
  return (
    <div className={clsx(styles.noteBar, styles[`tone-${tone}`])} role="status" data-follow-note-bar="">
      {icon}
      <p>
        <b>{title}</b> {children}
      </p>
      {actions && <span className={styles.answers}>{actions}</span>}
    </div>
  );
}
interface BarProps {
  tone: Tone;
  icon: ReactNode;
  title: string;
  actions?: ReactNode;
  children?: ReactNode;
}

const FOR: Partial<Record<HoldReason, string>> = {
  memory: "Waits for memory.",
  capacity: "Waits for the processor.",
  disk: "Waits for room on the disk.",
  spend: "The spending limit is reached.",
};

function Waits({ factory, card, standing: { start, hold }, fixed }: WaitsProps) {
  const tx = useTx();
  const reason = start?.reason ?? hold?.reason ?? null;
  const limit = reason && FOR[reason];
  const text = plainNames(worded(start?.text ?? hold?.text ?? card.line), factory);
  const ahead = start ? aheadOf(factory, start) : 0;
  const id = start?.id;
  const isAside = factory.setAside.some((c) => c.id === card.id);
  return (
    <Bar
      tone="warning"
      icon={<StatusMark kind={isAside ? "setAside" : "waiting"} size={16} />}
      title={limit ? tx(limit) : text}
      actions={
        !fixed && (
          <>
            {isAside && <Do run={() => act({ type: "takeBack", task: card.id })}>Go On with It</Do>}
            {start && id && isPassable(start.reason) && <Do run={() => goOnNow(start, id)}>Go On Now</Do>}
            {limit && <Do run={() => executeAction("factory.limits.open")}>Limits</Do>}
          </>
        )
      }
    >
      {ahead === 1 && tx("1 start is ahead of it.")}
      {ahead > 1 && tx`${ahead} starts are ahead of it.`}{" "}
      {reason && isPassable(reason) && tx("It goes on by itself.")}
    </Bar>
  );
}
interface WaitsProps {
  factory: FactorySnapshot;
  card: TaskCard;
  standing: Extract<Standing, { is: "waits" }>;
  fixed: boolean;
}

function Refused({ factory, member, standing: { trouble }, fixed }: RefusedProps) {
  const tx = useTx();
  const offers = useModels((s) => s.offers);
  const choose = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (trouble) wantModels(`${trouble.role} ${trouble.model}`);
  }, [trouble]);
  const who = calledIn(member.name, factory.members);
  if (!trouble)
    return (
      <Bar
        tone="danger"
        icon={<StatusMark kind="failed" size={16} />}
        title={tx`The ${who} does not answer.`}
        actions={
          !fixed &&
          member.task !== null && (
            <Do primary run={() => executeAction("factory.task.restart", { task: member.task })}>
              Restart It Now
            </Do>
          )
        }
      >
        {tx("Everything up to its last step is saved.")}
      </Bar>
    );
  const models = modelsInstead(factory, trouble, offers);
  const next = trouble.instead ?? models[0];
  return (
    <Bar
      tone="danger"
      icon={<StatusMark kind="failed" size={16} />}
      title={tx`${modelName(trouble.model)} is not allowed here.`}
      actions={
        !fixed && (
          <>
            {next && (
              <Do primary run={() => goOnWith(member.name, next)}>
                {tx`Go On With ${modelName(next)}`}
              </Do>
            )}
            {models.length > 1 && (
              <Button ref={choose} size="small" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(true)}>
                Choose…
              </Button>
            )}
            <Menu
              open={open}
              onClose={() => setOpen(false)}
              anchor={choose}
              placement="bottom-end"
              aria-label={tx("Model")}
              items={models.map((m) => ({
                label: modelName(m),
                verbatim: true,
                run: () => void goOnWith(member.name, m),
              }))}
            />
          </>
        )
      }
    >
      {tx("Your organization restricts it. It was not tried again.")}
    </Bar>
  );
}
interface RefusedProps {
  factory: FactorySnapshot;
  member: Member;
  standing: Extract<Standing, { is: "failed" }>;
  fixed: boolean;
}

interface NoteProps {
  factory: FactorySnapshot;
  card: TaskCard | null;
  /** Who has the work now. */
  member: Member;
  standing: Standing;
  /** The newest step and the one before it. */
  step: WorkStep | undefined;
  before: WorkStep | undefined;
  /** Nothing can be changed from here. */
  fixed: boolean;
}

/** At most one line, about the newest step only. */
export function Note({ factory, card, member, standing, step, before, fixed }: NoteProps) {
  const tx = useTx();
  const t = useT();
  const who = calledIn(member.name, factory.members);
  switch (standing.is) {
    case "waits":
      return card && <Waits factory={factory} card={card} standing={standing} fixed={fixed} />;
    case "failed":
      return <Refused factory={factory} member={member} standing={standing} fixed={fixed} />;
    case "paused":
      return (
        <Bar
          tone="info"
          icon={<Icon name="pause" size={16} />}
          title={tx("The factory is paused.")}
          actions={!fixed && <Do run={() => executeAction("factory.resume")}>Resume</Do>}
        >
          {tx("Every step so far is saved.")}
        </Bar>
      );
    case "held":
      return (
        <Bar
          tone="info"
          icon={<StatusMark kind="setAside" size={16} />}
          title={tx`The ${who} stopped after this step.`}
          actions={
            !fixed && (
              <Do primary run={() => holdMember(standing.member.name, false)}>
                Hand It Back
              </Do>
            )
          }
        >
          {tx("Everything is saved. The rest of the team goes on.")}
        </Bar>
      );
    case "live": {
      if (!step || !before || !card || step.member === before.member) return null;
      const from = calledIn(before.member, factory.members);
      const to = calledIn(step.member, factory.members);
      const isBack = step.role === "builder" && (before.role === "tester" || before.role === "reviewer");
      const params = { time: clock(step.startedMs), task: nameOf(card) };
      return (
        <Bar tone="plain" icon={<Icon name="arrow-right" size={16} />} title={`${from} → ${to}`}>
          {isBack ? t("factory.follow.sentBack", params) : t("factory.follow.handedOver", params)}
        </Bar>
      );
    }
    default:
      return null;
  }
}
