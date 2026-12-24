/** The person's one conversation with the Lead, about any part of the work, in the agents' chat. */
import { useLayoutEffect, useMemo, useRef, type ReactNode } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { FactorySnapshot, Message, PassedOn, Role } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { Button, Icon, Spinner, tooltipAttrs } from "@/ui";
import { Dots, mo, MotionGroup } from "@/ui/motion";
import { RoleFace } from "@/ui/RoleFace";
import { pickAgent, useTalkView, type TalkLine, type TalkSent } from "@/workbench/contributions";
import { Dock } from "../board/Dock";
import { HealthLine } from "../board/HealthLine";
import { lead, leadAway, waitingDecisions } from "../board/model";
import { useHealth, useHealthPage } from "../manage/health/state";
import { openSection } from "../manage/state";
import { recorded } from "../shared/attachments";
import { MessageView, TeamLine } from "../shared/Message";
import { namesTask, taskName } from "../shared/names";
import { TaskRef } from "../shared/ui";
import { act, refused } from "../store";
import { ProofPicture } from "../task/parts";
import { usePlace } from "../task/open";
import { About } from "./About";
import {
  aboutOf,
  chooseTask,
  emptyBox,
  openBox,
  talkId,
  useActiveInput,
  useBox,
  usePage,
  type Asked,
  type Page,
} from "./context";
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
  committer: "Committer",
};

/** The message box and the line that says the Lead has not answered yet: where words come from. */
const BOX = "lead-box";
const READING = "lead-reading";

/** The Lead's word about new suggestions: where the line about what waits in Health stands. */
const isAboutHealth = (m: Message) => m.kind === "told" && m.change === "health";

/** Written under Health, or while it was on the screen. */
const isFromHealth = (m: Message | undefined) => m?.about?.place === "health";

/** Puts the caret in the Lead's message box, after `words` when they are not there yet; about `task`, if given. */
export function writeToLead(task: number | null, words = ""): void {
  if (task !== null) chooseTask(task);
  openBox(words);
}

/** From an answer back to what came of it in Health, for as long as that waits there. */
function ShowInHealth({ asked }: { asked: Message }) {
  const { health } = useHealth();
  const of = asked.about?.of;
  const made =
    health?.proposals?.find((p) => p.message === asked.id || p.id === of) ??
    [...(health?.suggestions ?? []), ...(health?.putOff ?? [])].find((s) => s.id === of);
  if (!made) return null;
  return (
    <div className={styles.ready}>
      <Button
        size="small"
        onClick={() => {
          useHealthPage.setState({ open: made.id });
          void openSection("health", "suggestions", made.id);
        }}
      >
        Show in Health
      </Button>
    </div>
  );
}

/** Under a message: what it was about, what it carries, and what became of it. */
function Under({
  message,
  asked,
  passed,
  held,
  ready,
}: {
  message: Message;
  /** What it answers. */
  asked: Message | undefined;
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
      {/* A message from Health says itself what it is about. */}
      {about?.quote && !isFromHealth(message) && (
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
      {task !== null && !namesTask(message.text, task) && (
        <small className={styles.about}>
          <TaskRef id={task} />
        </small>
      )}
      {passed.map((p) => {
        const role = t(ROLES[p.to]);
        return (
          <TeamLine
            key={p.message}
            tip="Open the task"
            onOpen={() => void executeAction("factory.task.showMessage", { message: p.message, task: p.task })}
          >
            {t`Your note is on ${taskName(p.task)}, for the ${role}`}
          </TeamLine>
        );
      })}
      {asked && isFromHealth(asked) && <ShowInHealth asked={asked} />}
      {held && (
        <div role="status">
          <TeamLine waits>{t("Not delivered yet. It is sent when the Lead answers again")}</TeamLine>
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

interface Lines {
  lines: readonly TalkLine[];
  /** Changes when a line comes or goes. */
  shown: string;
  open: boolean;
  /** What waits in Health has its line among them. */
  hasHealth: boolean;
}

function useLines(factory: FactorySnapshot): Lines {
  const { leadTalk, decisions, members, cards, healthWaiting = 0 } = factory;
  const away = leadAway(factory);
  return useMemo(() => {
    const all = talkOf(leadTalk, decisions, members);
    const news = all.findLast((l) => l.kind !== "answered" && isAboutHealth(l.message));
    const said = all.filter(
      (l) => l.kind === "answered" || !isAboutHealth(l.message) || (l === news && healthWaiting > 0),
    );
    const passed = passedBy(said);
    const last = said.findLast((l) => l !== news);
    const byId = new Map(leadTalk.map((m) => [m.id, m]));
    const lines = said.map((l, i): TalkLine => {
      if (l.kind === "answered") return l;
      const { kind, id, atMs, message } = l;
      if (l === news)
        return {
          kind,
          id,
          atMs,
          text: "",
          node: (
            <div {...mo("lead-health", "row")}>
              <HealthLine count={healthWaiting} />
            </div>
          ),
        };
      const motion = kind === "you" ? mo(`say:${id}`, "row", { from: BOX }) : mo(`say:${id}`, "say", { from: READING });
      const done = cards.some((c) => c.id === message.task && c.state === "done");
      return {
        kind,
        id,
        atMs,
        text: message.text,
        node: (
          <div {...motion}>
            <MessageView message={bare(message)} members={members} above={said[i - 1]?.id}>
              <Under
                message={message}
                asked={kind === "them" && message.replyTo !== null ? byId.get(message.replyTo) : undefined}
                passed={passed.get(id) ?? NONE_PASSED}
                held={away && kind === "you" && isHeldBack(message)}
                ready={l === last && done}
              />
            </MessageView>
          </div>
        ),
      };
    });
    return { lines, shown: lines.map((l) => l.id).join(), open: awaited(said), hasHealth: news !== undefined };
  }, [leadTalk, decisions, members, cards, healthWaiting, away]);
}

const ASK_ABOUT: Record<Asked, string> = {
  comment: "Ask the Lead about this comment",
  step: "Ask the Lead about this step",
  design: "Ask the Lead about this design",
};

/** Names what the lines over the box name. */
function usePlaceholder(factory: FactorySnapshot, page: Page | null): string {
  const t = useTx();
  const { surface } = factory.kind;
  const playing = useActiveInput()?.kind === surface && surface === "game";
  const { quote, asked } = useBox();
  if (quote) return t(asked ? ASK_ABOUT[asked] : "Ask the Lead about this");
  if (page?.ticket) return t`Ask the Lead about ${page.ticket}`;
  const isReview = factory.cards.some((c) => c.id === page?.task && c.review);
  if (page?.task != null && !page.file && !isReview)
    return t`Ask the Lead about ${taskName(page.task, factory)}, or any task`;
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

/** So far from its end the conversation is being read further up. */
const NEAR_END = 40;

/** The person's message is with the Lead, and its answer will stand here. */
function Reading() {
  const t = useTx();
  const row = useRef<HTMLDivElement>(null);
  // It comes after the last line, where the conversation may just have come to rest.
  useLayoutEffect(() => {
    const list = row.current?.closest<HTMLElement>('[role="log"]');
    if (!row.current || !list) return;
    const below = list.scrollHeight - list.clientHeight - list.scrollTop;
    if (below <= row.current.offsetHeight + NEAR_END) list.scrollTop = list.scrollHeight;
  }, []);
  return (
    <div ref={row} className={styles.reading} role="status" {...mo(READING, "fade")}>
      <RoleFace role="lead" />
      <span>{t("Lead is reading it")}</span>
      <Dots />
    </div>
  );
}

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
  const placeholder = usePlaceholder(factory, page);
  const { lines, shown, open, hasHealth } = useLines(factory);
  const { host, healthWaiting = 0 } = factory;
  // The Lead said it too long ago to be among the lines, or not again when a suggestion came back.
  const health = !hasHealth && healthWaiting > 0;
  const isReading = host.connected && open && !!lead(factory) && !leadAway(factory);
  const waiting = waitingDecisions(factory)
    .map((d) => d.id)
    .join();
  if (!Talk) return <Waiting />;
  return (
    <MotionGroup className={styles.talk} when={[shown, isReading, health, waiting]}>
      <div className={styles.talk} {...mo(BOX)}>
        {/* oxlint-disable-next-line react/static-components -- the agents feature registers one view */}
        <Talk
          key={talkId()}
          id={talkId()}
          root={root}
          news={news}
          lines={lines}
          after={
            (health || after || isReading) && (
              <div className={styles.after}>
                {health && (
                  <div {...mo("lead-health", "row")}>
                    <HealthLine count={healthWaiting} />
                  </div>
                )}
                {after}
                {isReading && <Reading />}
              </div>
            )
          }
          working={null}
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
      </div>
    </MotionGroup>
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
