/** The person's one conversation with the Lead, about any part of the work, in the agents' chat. */
import { useMemo, type ReactNode } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { FactorySnapshot, Message, PassedOn, Role } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { Button, Icon, Spinner, tooltipAttrs } from "@/ui";
import { pickAgent, useTalkView, type TalkLine, type TalkSent } from "@/workbench/contributions";
import { Dock } from "../board/Dock";
import { lead, leadAway } from "../board/model";
import { recorded } from "../shared/attachments";
import { MessageView } from "../shared/Message";
import { TaskRef } from "../shared/ui";
import { act, refused } from "../store";
import { ProofPicture } from "../task/parts";
import { usePlace } from "../task/open";
import { About } from "./About";
import { aboutOf, chooseTask, emptyBox, openBox, talkId, useActiveInput, useBox, usePage, type Page } from "./context";
import { LEAD_ROW, taskRow } from "./rows";
import { awaited, passedBy, talkOf } from "./talk";
import styles from "./place.module.css";

type TalkNews = { atMs: number; node: ReactNode };
const NO_LINES: readonly TalkLine[] = [];
const NONE_PASSED: readonly PassedOn[] = [];

const ROLES: Record<Role, string> = {
  lead: "Lead",
  builder: "Builder",
  tester: "Tester",
  designer: "Designer",
  architect: "Architect",
  reviewer: "Reviewer",
  specialist: "Specialist",
};

/** What the Lead's word about new suggestions carries as its change. */
const ABOUT_HEALTH = "health";

/** Puts the caret in the Lead's message box, after `words` when they are not there yet; about `task`, if given. */
export function writeToLead(task: number | null, words = ""): void {
  if (task !== null) chooseTask(task);
  openBox(words);
}

/** Under a message: what it was about, what it carries, and what became of it. */
function Under({
  message,
  passed,
  held,
  ready,
}: {
  message: Message;
  /** What was handed to a task out of it. */
  passed: readonly PassedOn[];
  /** The Lead doesn't answer, so it was not delivered. */
  held: boolean;
  /** The task it is about is done, and nothing was said since. */
  ready: boolean;
}) {
  const t = useTx();
  const { task, about } = message;
  return (
    <>
      {about?.quote && (
        <div className={styles.quote} {...tooltipAttrs(about.quote.text, undefined, true)}>
          <Icon name="toolwindow-comments" size={12} />
          <span>{about.quote.label}</span>
        </div>
      )}
      {message.proof
        .filter((p) => p.kind === "screenshot")
        .map((p) => (
          <div key={p.digest} className={styles.picture}>
            <ProofPicture proof={p} />
          </div>
        ))}
      {ready && task !== null && (
        <div className={styles.ready}>
          <Button size="small" icon="run" onClick={() => pickAgent(taskRow(task), { view: "overview" })}>
            See the Result
          </Button>
          <Button size="small" variant="ghost" onClick={() => pickAgent(taskRow(task), { view: "changes" })}>
            See What Changed
          </Button>
        </div>
      )}
      {task !== null && (
        <small className={styles.about}>
          <TaskRef id={task} />
        </small>
      )}
      {message.kind === "told" && message.change === ABOUT_HEALTH && (
        <div className={styles.ready}>
          <Button size="small" variant="ghost" onClick={() => void executeAction("factory.health.open")}>
            Open Health
          </Button>
        </div>
      )}
      {passed.map((p) => {
        const role = t(ROLES[p.to]);
        return (
          <button
            key={p.message}
            type="button"
            className={styles.passed}
            onClick={() => void executeAction("factory.task.showMessage", { message: p.message, task: p.task })}
            {...tooltipAttrs("Open the task")}
          >
            <Icon name="check" size={12} />
            <span>{t`Your note is on #${p.task}, for the ${role}`}</span>
          </button>
        );
      })}
      {held && (
        <div className={styles.held} role="status">
          <Icon name="clock" size={12} />
          <span>{t("Not delivered yet. It is sent when the Lead answers again")}</span>
        </div>
      )}
    </>
  );
}

/** The record's own message, without what the lines under it say in the Lead's words. */
const bare = (m: Message): Message => ({
  ...m,
  deliveries: [],
  proof: m.proof.filter((p) => p.kind !== "screenshot"),
});

const isHeldBack = (m: Message) => m.deliveries.some((d) => d.state === "queued" || d.state === "notDelivered");

function useLines(factory: FactorySnapshot): { lines: readonly TalkLine[]; open: boolean } {
  const { leadTalk, decisions, members, cards } = factory;
  const away = leadAway(factory);
  return useMemo(() => {
    const said = talkOf(leadTalk, decisions, members);
    const passed = passedBy(said);
    const last = said.at(-1);
    const lines = said.map((l): TalkLine => {
      if (l.kind === "answered") return l;
      const { kind, id, atMs, message } = l;
      const done = cards.some((c) => c.id === message.task && c.state === "done");
      return {
        kind,
        id,
        atMs,
        text: message.text,
        node: (
          <MessageView message={bare(message)} members={members}>
            <Under
              message={message}
              passed={passed.get(id) ?? NONE_PASSED}
              held={away && kind === "you" && isHeldBack(message)}
              ready={l === last && done}
            />
          </MessageView>
        ),
      };
    });
    return { lines, open: awaited(said) };
  }, [leadTalk, decisions, members, cards, away]);
}

function usePlaceholder(factory: FactorySnapshot, page: Page | null, quoted: boolean): string {
  const t = useTx();
  const { surface } = factory.kind;
  const playing = useActiveInput()?.kind === surface && surface === "game";
  if (quoted) return t("Ask the Lead about this comment");
  if (page?.ticket) return t`Ask the Lead about ${page.ticket}`;
  if (page?.task != null && !page.file) return t`Ask the Lead about #${page.task}, or any task`;
  if (playing) return t("Message the Lead, or pause and point at it");
  return factory.cards.length ? t("Message the Lead") : t("What do you want built next?");
}

/** Sends to the Lead what `message` holds, with what it is about; false keeps the draft. */
async function ask({ text, files, images }: TalkSent, about: ReturnType<typeof aboutOf>): Promise<boolean> {
  let proof;
  try {
    proof = await recorded({ files, images });
  } catch (error) {
    refused("The file could not be added", error);
    return false;
  }
  return (await act({ type: "askLead", text, about, proof })) !== null;
}

const Waiting = () => (
  <div className={styles.waiting}>
    <Spinner size={18} />
  </div>
);

interface WorkTalkProps {
  factory: FactorySnapshot;
  /** Stands where it belongs in time. */
  news?: TalkNews;
  /** After the last message. */
  after?: ReactNode;
}

export function WorkTalk({ factory, news, after }: WorkTalkProps) {
  const t = useTx();
  const Talk = useTalkView((s) => s.view?.Talk);
  const root = useProject((s) => s.project?.root) ?? "";
  const show = usePlace((s) => s.show);
  const quote = useBox((s) => s.quote);
  const page = usePage(factory, root);
  const placeholder = usePlaceholder(factory, page, quote !== null);
  const { lines, open } = useLines(factory);
  const { host } = factory;
  const who = lead(factory);
  if (!Talk) return <Waiting />;
  return (
    // oxlint-disable-next-line react/static-components -- the agents feature registers one view; it is not made here
    <Talk
      key={talkId()}
      id={talkId()}
      root={root}
      news={news}
      lines={lines}
      after={after}
      working={
        host.connected && open && who?.state === "working"
          ? { text: who.activity ?? t("Thinking"), sinceMs: who.sinceMs }
          : null
      }
      dock={<Dock factory={factory} />}
      above={<About page={page} quote={quote} />}
      placeholder={placeholder}
      off={host.connected ? null : t`${host.name} is not connected. You can write now and send it later.`}
      show={show && { id: show.message, turn: show.turn }}
      send={async (message) => {
        const sent = await ask(message, aboutOf(page, quote));
        if (sent) emptyBox();
        return sent;
      }}
    />
  );
}

/** A new message to the Lead, before its conversation shows. */
export function NewTalk({ factory }: { factory: FactorySnapshot }) {
  const t = useTx();
  const Talk = useTalkView((s) => s.view?.Talk);
  const root = useProject((s) => s.project?.root) ?? "";
  const { host } = factory;
  if (!Talk) return <Waiting />;
  return (
    // oxlint-disable-next-line react/static-components -- the agents feature registers one view; it is not made here
    <Talk
      key="new"
      id={`${talkId()}:new`}
      root={root}
      lines={NO_LINES}
      working={null}
      placeholder={t("What do you want built next?")}
      off={host.connected ? null : t`${host.name} is not connected. You can write now and send it later.`}
      send={async (message) => {
        if (!(await ask(message, null))) return false;
        pickAgent(LEAD_ROW, { quiet: true });
        return true;
      }}
    />
  );
}
