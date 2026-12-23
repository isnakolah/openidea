/** The box under Health: what is written here goes to the Lead with the page, and the last answer stands over it. */
import { useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { tx as txNow, useTx } from "@/platform/i18n";
import type { FactorySnapshot, Health, Message, TalkAbout } from "@/platform/ipc";
import { Icon, IconButton, tooltipAttrs } from "@/ui";
import { Dots, mo, MotionGroup } from "@/ui/motion";
import { RoleFace } from "@/ui/RoleFace";
import { leadAway } from "../../board/model";
import { openBox } from "../../place/context";
import { oneLine } from "../../shared/message-blocks";
import { withNames } from "../../shared/names";
import { useSendKey, useSendKeyName } from "../../shared/sendKey";
import { inOneVoice } from "../../shared/voice";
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
  state: "answered" | "reading" | "held" | "sent";
}

/** The last thing written from Health, and what became of it. */
function lastExchange(factory: Pick<FactorySnapshot, "leadTalk" | "members">): Exchange | null {
  const { leadTalk } = factory;
  const asked = leadTalk.findLast((m) => m.author === "You" && m.about?.place === "health");
  if (!asked) return null;
  const answers = new Set(asked.deliveries.flatMap((d) => d.answer ?? []));
  const answer = leadTalk.findLast(
    (m) => m.author !== "You" && m.author !== "Factory" && (m.replyTo === asked.id || answers.has(m.id)),
  );
  if (answer) return { asked, answer, state: "answered" };
  const is = (...states: string[]) => asked.deliveries.some((d) => states.includes(d.state));
  const held = is("notDelivered") || (leadAway(factory) && is("queued"));
  return { asked, answer, state: held ? "held" : is("queued", "pickedUp") ? "reading" : "sent" };
}

function LastExchange({ exchange: { asked, answer, state } }: { exchange: Exchange }) {
  const tx = useTx();
  const you = tx`You: ${oneLine(withNames(asked.text))}`;
  const said = answer && oneLine(inOneVoice(answer.text));
  return (
    <div className={styles.exchange} {...mo(`hy:${asked.id}`, "row", { from: BOX })}>
      <span
        className={styles.said}
        data-mo-words=""
        {...tooltipAttrs(said ? `${you}\n${tx`Lead: ${said}`}` : you, undefined, true)}
      >
        {you}
      </span>
      {state !== "sent" && <RoleFace role="lead" size={16} />}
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
      {state === "reading" && (
        <span className={styles.reading} data-mo-late="">
          {tx("Lead is reading it")}
          <Dots />
        </span>
      )}
      {state === "held" && (
        <span className={styles.held}>{tx("Not delivered yet. It is sent when the Lead answers again.")}</span>
      )}
      <span className={styles.grow} />
      <button type="button" className={styles.link} onClick={() => openBox()}>
        {tx("Open the Conversation")}
      </button>
    </div>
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
  const sends = useSendKey();
  const sendKey = useSendKeyName();
  const field = useRef<HTMLTextAreaElement>(null);
  const [sending, setSending] = useState(false);
  const { connected } = factory.host;
  const exchange = lastExchange(factory);
  const ready = connected && draft.trim() !== "" && !sending;

  useLayoutEffect(() => {
    const el = field.current!;
    el.style.height = "";
    if (el.scrollHeight > el.clientHeight) el.style.height = `${el.scrollHeight}px`;
  }, [draft]);

  const drop = () => {
    useHealthPage.setState({ about: null });
    field.current?.focus();
  };
  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!ready) return;
    setSending(true);
    const sent = await act({ type: "askLead", text: draft.trim(), about: aboutHealth(health, about), proof: [] });
    setSending(false);
    if (!sent) return;
    // What was written or chosen meanwhile is the next message.
    useHealthPage.setState((s) => ({
      draft: s.draft === draft ? "" : s.draft,
      about: s.about === about ? null : s.about,
    }));
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (sends(e)) void send();
    else if (about && (e.key === "Escape" || (e.key === "Backspace" && draft === ""))) drop();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  return (
    <div className={styles.talk}>
      <MotionGroup when={[exchange?.asked.id, exchange?.answer?.id, exchange?.state, about?.id]}>
        <div className={styles.box} {...mo("hbox", undefined, { size: true })}>
          <div role="status">
            {exchange && <LastExchange exchange={exchange} />}
            {!connected && (
              <p className={styles.exchange}>
                <span className={styles.held}>{tx("The factory can't be reached. Your words stay here")}</span>
              </p>
            )}
          </div>
          <form onSubmit={(e) => void send(e)}>
            {about && (
              <div
                className={styles.quote}
                role="group"
                aria-label={tx("You ask about this")}
                {...mo(`hq:${about.id}`, "row", { out: "fade" })}
              >
                <Icon name="toolwindow-comments" size={14} />
                <span>{about.name}</span>
                <IconButton icon="close" size="small" iconSize={12} title="Remove" onClick={drop} />
              </div>
            )}
            <div className={styles.field}>
              <span
                className={styles.page}
                {...tooltipAttrs("The Lead sees this page: the counts, the suggestions and the rules")}
              >
                <Icon name="eye" size={12} />
                {tx("Health")}
              </span>
              <textarea
                ref={field}
                id={HEALTH_BOX}
                rows={1}
                aria-label={tx("Message the Lead about Health")}
                placeholder={
                  about
                    ? tx("What should change, or what do you want to know?")
                    : tx("Tell the Lead a rule, or ask why something keeps happening")
                }
                value={draft}
                onChange={(e) => useHealthPage.setState({ draft: e.target.value })}
                onKeyDown={onKeyDown}
                {...mo(BOX)}
              />
              <IconButton
                type="submit"
                icon="arrow-up"
                iconSize={14}
                title="Send"
                shortcut={sendKey}
                className={styles.send}
                data-ready={ready || undefined}
                aria-disabled={!ready}
              />
            </div>
          </form>
        </div>
      </MotionGroup>
    </div>
  );
}
