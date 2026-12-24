/** The talk with the Lead before the start: what it read, what it would do, and what the person puts right. */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { t, useI18n, useTx } from "@/platform/i18n";
import type { Setup, SetupLine } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { Button, Spinner, tooltipAttrs } from "@/ui";
import { Dots, mo, MotionGroup } from "@/ui/motion";
import { RoleFace } from "@/ui/RoleFace";
import { useTalkView, type TalkLine } from "@/workbench/contributions";
import { BOARD, openTab } from "../../board/tabs";
import { talkId } from "../../place/context";
import { worded } from "../../shared/hostWords";
import { Say } from "../../shared/Message";
import { spansOf } from "../../shared/message-blocks";
import { refsOf, type Span } from "../../shared/refs";
import { withoutName } from "../../shared/names";
import { inLine } from "../../shared/ui";
import { capital } from "../page/names";
import { lookAtProject, useSetup } from "../store";
import { askLead, change, tell } from "./corrections";
import { namesOf } from "./foundCard";
import styles from "./plan.module.css";

const YOU = "You";
/** Where words come from: the message box, and the line that says the Lead is at it. */
const BOX = "lead-box";
const READING = "lead-reading";

/** Words that stay small in a title. */
const SMALL = new Set(["a", "an", "and", "for", "in", "of", "on", "or", "the", "to"]);

/** An answer of the host as the label of a button. */
function label(answer: string): string {
  const text = worded(answer);
  if (useI18n.getState().locale !== "en") return text;
  return text
    .split(" ")
    .map((word, i) => (/^[a-z]+$/.test(word) && (i === 0 || !SMALL.has(word)) ? capital(word) : word))
    .join(" ");
}

function CardLink({ id, title, children }: { id: string; title: string; children: string }) {
  return (
    <button
      type="button"
      className={styles.link}
      onClick={() => {
        void openTab(BOARD, false);
        useSetup.setState({ open: { card: id } });
      }}
      {...tooltipAttrs(title, undefined, true)}
    >
      {children}
    </button>
  );
}

type Named = ReadonlyMap<string, { id: string; title: string }>;

/** The Lead's words, with the cards they name as links. */
function Words({ text, cards }: { text: string; cards: Named }) {
  const view = (span: Span): ReactNode => {
    switch (span.type) {
      case "task":
      case "ticket": {
        const name = span.type === "task" ? `#${span.text}` : span.text;
        const card = cards.get(name.toUpperCase());
        return card ? (
          <CardLink id={card.id} title={withoutName(name, card.title) || card.title}>
            {name}
          </CardLink>
        ) : (
          name
        );
      }
      case "code":
        return <code>{span.text}</code>;
      case "bold":
        return <b>{inLine(span.spans, view)}</b>;
      case "em":
        return <em>{inLine(span.spans, view)}</em>;
      case "strike":
        return <s>{inLine(span.spans, view)}</s>;
      case "mention":
        return `@${span.text}`;
      default:
        return span.text;
    }
  };
  return text.split(/\n+/).map((line, i) => (
    // oxlint-disable-next-line react/no-array-index-key -- the lines of one text do not move
    <p key={i} className={styles.said}>
      {inLine(spansOf(line, refsOf), view)}
    </p>
  ));
}

/** What the Lead asks, with the answers it can think of; any other is written in the box. */
function Answers({ line }: { line: SetupLine }) {
  const [sent, setSent] = useState(false);
  const answer = async (text: string) => {
    setSent(true);
    if (!(await change({ type: "answerQuestion", line: line.id, text }))) setSent(false);
  };
  return (
    <div className={styles.answers}>
      {line.options.map((option, i) => (
        <Button
          key={option}
          size="small"
          variant={i === 0 ? "primary" : "secondary"}
          disabled={sent}
          onClick={() => void answer(option)}
        >
          {label(option)}
        </Button>
      ))}
    </div>
  );
}

const isOpen = (line: SetupLine) => line.question !== null && !line.answered;

function Doing({ text }: { text: string }) {
  const tx = useTx();
  return (
    <div className={styles.reading} role="status" {...mo(READING, "fade")}>
      <RoleFace role="lead" />
      <span>{text ? worded(text) : tx("Lead is reading it")}</span>
      <Dots />
    </div>
  );
}

const NO_LINES: readonly SetupLine[] = [];

export function PlanLead({ setup }: { setup: Setup }) {
  const tx = useTx();
  const Talk = useTalkView((s) => s.view?.Talk);
  const root = useProject((s) => s.project?.root) ?? "";
  const look = useSetup((s) => s.look);
  const { found } = setup;
  const talk = setup.talk ?? NO_LINES;

  // Whether somebody can answer here is known from the look.
  useEffect(() => {
    if (!useSetup.getState().look) void lookAtProject();
  }, [root]);

  const cards = useMemo<Named>(
    () =>
      new Map(
        found
          .filter((f) => f.accepted)
          .flatMap((f) => namesOf(f).map((name) => [name.toUpperCase(), { id: f.id, title: f.title }] as const)),
      ),
    [found],
  );
  const lines = useMemo(
    () =>
      talk
        .filter((l) => !l.pending)
        .map((line): TalkLine => {
          const { id, who, text, atMs } = line;
          const own = who === YOU;
          const asks = isOpen(line);
          return {
            kind: own ? "you" : "them",
            id,
            text,
            atMs,
            node: (
              <div {...(own ? mo(`say:${id}`, "row", { from: BOX }) : mo(`say:${id}`, "say", { from: READING }))}>
                <Say author={who} atMs={atMs} tone={asks ? "waiting" : undefined}>
                  <Words text={own ? text : worded(text)} cards={cards} />
                  {asks && line.options.length > 0 && <Answers line={line} />}
                </Say>
              </div>
            ),
          };
        }),
    // The host's words follow the language.
    [talk, cards, tx], // oxlint-disable-line react-hooks/exhaustive-deps
  );
  const doing = talk.filter((l) => l.pending);
  const question = talk.find(isOpen);
  // Its answer needs nobody to read it.
  const away =
    !question && look !== null && look.agent !== null && !look.agentInstalled
      ? tx`${look.agent} is not installed here, so the Lead can't answer. You can still change the plan on the board.`
      : null;

  if (!Talk)
    return (
      <div className={styles.waiting}>
        <Spinner size={18} />
      </div>
    );
  return (
    <MotionGroup
      className={styles.talk}
      when={[lines.map((l) => l.id).join(), doing.map((l) => l.id + l.text).join(), question?.id]}
    >
      <div className={styles.talk} {...mo(BOX)}>
        {/* oxlint-disable-next-line react/static-components -- the agents feature registers one view */}
        <Talk
          key={talkId()}
          id={talkId()}
          root={root}
          lines={lines}
          working={null}
          after={
            doing.length > 0 && (
              <div className={styles.after}>
                {doing.map((l) => (
                  <Doing key={l.id} text={l.text} />
                ))}
              </div>
            )
          }
          placeholder={question ? tx("Say what should come first") : tx("Ask about the plan, or change it")}
          off={away}
          send={({ text, files, images }) => send(text, files.length + images.length, question)}
        />
      </div>
    </MotionGroup>
  );
}

/** False keeps the draft: nothing was sent. */
async function send(text: string, attached: number, question: SetupLine | undefined): Promise<boolean> {
  if (attached > 0) {
    tell(t("factory.found.onlyWords", { count: attached }));
    return false;
  }
  if (!text) return false;
  return question ? change({ type: "answerQuestion", line: question.id, text }) : askLead(text);
}
