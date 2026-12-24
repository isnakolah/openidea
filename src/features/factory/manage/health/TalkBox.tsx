/** The box under Health: what is written here goes to the Lead with the page, and the last answer stands over it. */
import { useRef, useState, type KeyboardEvent } from "react";
import { tx as txNow, useTx } from "@/platform/i18n";
import type { FactorySnapshot, Health, Message, TalkAbout } from "@/platform/ipc";
import { tooltipAttrs } from "@/ui";
import { mo, MotionGroup } from "@/ui/motion";
import { RoleFace } from "@/ui/RoleFace";
import { openBox } from "../../place/context";
import { ContextChip, ContextLine, ContextTag } from "../../shared/ContextChip";
import { LeadAnswer } from "../../shared/LeadAnswer";
import { useSending, whileSent } from "../../shared/answering";
import { oneLine } from "../../shared/message-blocks";
import { withNames } from "../../shared/names";
import { PausedMark } from "../../shared/PausedMark";
import { inOneVoice } from "../../shared/voice";
import { WriteBox } from "../../shared/WriteBox";
import { act, useFactory } from "../../store";
import { wordsOf } from "../healthWords";
import { textOf } from "./ruleWords";
import { HEALTH_BOX, useHealth, useHealthPage } from "./state";
import styles from "./rules.module.css";

const BOX = "box:health";

type About = { id: string; name: string } | null;

/** The words of what is asked about, for the Lead to read; its name when they are gone. */
function quoted(health: Health | null, { id, name }: NonNullable<About>): string {
  const rule = health?.rules.find((r) => r.id === id);
  if (rule) return textOf(rule);
  const proposal = health?.proposals?.find((p) => p.id === id);
  if (proposal) return proposal.text;
  const suggestion = [...(health?.suggestions ?? []), ...(health?.putOff ?? [])].find((s) => s.id === id);
  return suggestion ? wordsOf(suggestion) : name;
}

/** The Lead's window names the thing by its label, and leads back to it by its id. */
const aboutHealth = (health: Health | null, about: About): TalkAbout => ({
  label: txNow("Health"),
  task: null,
  ticket: null,
  file: null,
  quote: about && { label: about.name, text: quoted(health, about), task: null },
  place: "health",
  of: about?.id ?? null,
});

interface Exchange {
  asked: Message;
  answer: Message | undefined;
}

/** The last thing written from Health, and what became of it. */
function lastExchange(factory: Pick<FactorySnapshot, "leadTalk">): Exchange | null {
  const { leadTalk } = factory;
  const asked = leadTalk.findLast((m) => m.author === "You" && m.about?.place === "health");
  if (!asked) return null;
  const answers = new Set(asked.deliveries.flatMap((d) => d.answer ?? []));
  const answer = leadTalk.findLast(
    (m) => m.author !== "You" && m.author !== "Factory" && (m.replyTo === asked.id || answers.has(m.id)),
  );
  return { asked, answer };
}

function LastExchange({ exchange: { asked, answer }, connected }: { exchange: Exchange; connected: boolean }) {
  const tx = useTx();
  const you = tx`You: ${oneLine(withNames(asked.text))}`;
  const said = answer && oneLine(inOneVoice(answer.text));
  return (
    <>
      <div
        className={styles.exchange}
        data-waits={!answer || undefined}
        {...mo(`hy:${asked.id}`, "row", { from: BOX })}
      >
        <span
          className={styles.said}
          data-mo-words=""
          {...tooltipAttrs(said ? `${you}\n${tx`Lead: ${said}`}` : you, undefined, true)}
        >
          {you}
        </span>
        {answer && <RoleFace role="lead" size={16} />}
        {answer && said && (
          <span
            className={styles.answer}
            data-mo-read=""
            {...tooltipAttrs(`${you}\n${tx`Lead: ${said}`}`, undefined, true)}
            {...mo(`ha:${answer.id}`, "say")}
          >
            {said}
          </span>
        )}
        <span className={styles.grow} />
        <button type="button" className={styles.link} onClick={() => openBox()}>
          {tx("Open the Conversation")}
        </button>
      </div>
      {!answer && connected && (
        <div className={styles.waits}>
          <LeadAnswer message={asked} />
        </div>
      )}
    </>
  );
}

export function TalkBox() {
  const factory = useFactory((s) => s.factory);
  // Another tool runs it: there is nobody here to talk to.
  return factory && factory.external === "none" ? <Box factory={factory} /> : null;
}

function Box({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const { about, draft } = useHealthPage();
  const { health } = useHealth();
  const field = useRef<HTMLTextAreaElement>(null);
  const [sending, setSending] = useState(false);
  const { connected } = factory.host;
  const exchange = lastExchange(factory);
  const isSending = useSending((s) => s[BOX] ?? false);
  const ready = connected && draft.trim() !== "" && !sending;

  const drop = () => {
    useHealthPage.setState({ about: null });
    field.current?.focus();
  };
  const send = async () => {
    if (!ready) return;
    setSending(true);
    const sent = await whileSent(BOX, () =>
      act({ type: "askLead", text: draft.trim(), about: aboutHealth(health, about), proof: [] }),
    );
    setSending(false);
    if (!sent) return;
    // What was written or chosen meanwhile is the next message.
    useHealthPage.setState((s) => ({
      draft: s.draft === draft ? "" : s.draft,
      about: s.about === about ? null : s.about,
    }));
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (!about || !(e.key === "Escape" || (e.key === "Backspace" && draft === ""))) return false;
    drop();
    e.preventDefault();
    e.stopPropagation();
    return true;
  };
  return (
    <div className={styles.talk}>
      <MotionGroup when={[exchange?.asked.id, exchange?.answer?.id, isSending, about?.id]}>
        <div className={styles.box} {...mo("hbox", undefined, { size: true })}>
          <div>
            {isSending ? (
              <div className={styles.waits}>
                <LeadAnswer message={null} soon />
              </div>
            ) : (
              exchange && <LastExchange exchange={exchange} connected={connected} />
            )}
            {!connected && (
              <p className={styles.exchange} role="status">
                <span className={styles.held}>{tx("The factory can't be reached. Your words stay here")}</span>
              </p>
            )}
          </div>
          <WriteBox
            docked
            fieldRef={field}
            text={draft}
            placeholder={
              about
                ? tx("What should change, or what do you want to know?")
                : tx("Tell the Lead a rule, or ask why something keeps happening")
            }
            area={{
              id: HEALTH_BOX,
              "aria-label": tx("Message the Lead about Health"),
              onChange: (e) => useHealthPage.setState({ draft: e.target.value }),
              onKeyDown,
            }}
            sending={sending}
            canSend={ready}
            onSend={() => void send()}
            moName={BOX}
            start={<PausedMark />}
            top={
              <ContextLine>
                <ContextTag
                  icon="eye"
                  title={tx("Health")}
                  tip="The Lead sees this page: the counts, the suggestions and the rules"
                />
                {about && (
                  <ContextChip
                    icon="toolwindow-comments"
                    title={about.name}
                    aria-label={tx("You ask about this")}
                    dropLabel={tx("Remove")}
                    onDrop={drop}
                    {...mo(`hq:${about.id}`, "row", { out: "fade" })}
                  />
                )}
              </ContextLine>
            }
          />
        </div>
      </MotionGroup>
    </div>
  );
}
