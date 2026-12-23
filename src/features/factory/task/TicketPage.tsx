/**
 * The page of a Jira ticket: how it stands with the team, the ticket as Jira has it, its comments
 * and where it is in the code. Nothing is written in Jira but what the person sends from here.
 */
import { useCallback, useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { useMarkupHtml } from "@/editor/lsp/markdown";
import { writeClipboardText } from "@/platform/clipboard";
import { useTx } from "@/platform/i18n";
import type {
  FactorySnapshot,
  JiraDossier,
  JiraIssue,
  JiraUser,
  Mirror,
  TaskCard,
  TaskDetail,
  TicketNotes,
} from "@/platform/ipc";
import { openExternalUrl } from "@/platform/openUrl";
import { Button, Icon, IconButton, Menu, Spinner, tooltipAttrs, type IconName, type MenuItem } from "@/ui";
import { notifications, type EditorInput } from "@/workbench/contributions";
import { askLeadAbout } from "../board/leadAsk";
import { isFixed } from "../board/model";
import { factoryClient } from "../client";
import { CommentCard } from "../shared/CommentCard";
import { clock, day, duration, useNow, when } from "../shared/format";
import { MessageText } from "../shared/MessageText";
import { needsOf } from "../shared/needs";
import { NeedsYou } from "../shared/NeedsYou";
import { PersonFace, RoleFace } from "../shared/RoleFace";
import { StatusGlyph } from "../shared/StatusChip";
import { cardOfTicket, taskOfTicket } from "../shared/ticketSummary";
import { LinkedText, stateWord, Tag } from "../shared/ui";
import { act, loadTask, refused, useFactory } from "../store";
import { openTask } from "./open";
import {
  handOver,
  openEndpoint,
  openProjectFile,
  openTicket,
  signInToJira,
  stopFollowing,
  type TicketTab,
} from "./ticket";
import { TicketBox, useTicketBox } from "./TicketBox";
import { ago, columnOf, commentCards, criteriaOf, descriptionOf, forTheTeam, jiraTime, mentionOf } from "./ticketModel";
import { TicketPullRequests } from "./TicketPullRequests";
import styles from "./TicketPage.module.css";

/** A product's name; not text to translate. */
const CONFLUENCE = "Confluence";

/** The ticket is read again this often while its page is open. */
const READ_AGAIN_MS = 3 * 60_000;
const MINUTE = 60_000;

interface Read {
  /** The ticket as read now or, when Jira can't be read, last. */
  dossier: JiraDossier | null;
  /** Why it can't be read. */
  failed: string | null;
  reading: boolean;
}

function useDossier(key: string): Read & { readAgain: () => void } {
  const [read, setRead] = useState<Read>({ dossier: null, failed: null, reading: true });
  const [round, setRound] = useState(0);
  useEffect(() => {
    let live = true;
    factoryClient()
      .ticket(key)
      .then((dossier) => live && setRead({ dossier, failed: dossier.offline, reading: false }))
      .catch((e: unknown) => {
        const failed = e instanceof Error ? e.message : String(e);
        if (live) setRead((r) => ({ dossier: r.dossier, failed, reading: false }));
      });
    const again = window.setTimeout(() => setRound((n) => n + 1), READ_AGAIN_MS);
    return () => {
      live = false;
      window.clearTimeout(again);
    };
  }, [key, round]);
  const readAgain = useCallback(() => {
    setRead((r) => ({ ...r, reading: true }));
    setRound((n) => n + 1);
  }, []);
  return { ...read, readAgain };
}

const openUrl = (url: string) => void openExternalUrl(url);

/** The page of the card that shows the ticket on the board. */
export function TicketPage({ detail }: { detail: TaskDetail }) {
  const { key } = detail.card.mirror!;
  return <Ticket key={key} ticket={key} card={detail.card} />;
}

/** The page of a ticket by its key, whether it has a card or not. */
export function TicketTabPage({ input }: { input: EditorInput }) {
  const { key } = input.data as TicketTab;
  const card = useFactory((s) => s.factory && cardOfTicket(s.factory, key));
  return <Ticket key={key} ticket={key} card={card ?? null} />;
}

function Ticket({ ticket, card }: { ticket: string; card: TaskCard | null }) {
  const tx = useTx();
  const factory = useFactory((s) => s.factory ?? null);
  const { dossier, failed, reading, readAgain } = useDossier(ticket);
  const field = useRef<HTMLTextAreaElement>(null);
  const notes = factory?.tickets?.find((t) => t.key === ticket);
  const box = useTicketBox(ticket, notes);
  const linked = factory && taskOfTicket(factory, ticket);
  const task = useFactory((s) => (linked ? (s.details.get(linked.id) ?? null) : null));
  const linkedId = linked?.id;
  useEffect(() => {
    // Its checks say which criteria hold, and its questions what waits for the person.
    if (linkedId !== undefined && !useFactory.getState().details.has(linkedId))
      loadTask(linkedId).catch(() => undefined);
  }, [linkedId]);

  const mirror = card?.mirror ?? null;
  const issue = dossier?.issue ?? null;
  const title = issue?.summary ?? card?.title ?? ticket;
  const url = issue?.url ?? card?.external?.url ?? null;
  const fixed = !factory || isFixed(factory);
  const needs = factory && linked ? needsOf(factory, linked.id, task) : [];
  const answerable = !!dossier && !failed;

  const cards =
    dossier &&
    // oxlint-disable-next-line react/refs -- the ref is read when Reply is clicked, not while the cards are made
    commentCards(dossier, {
      ticket,
      task,
      openJira: openUrl,
      copy: (text) => void writeClipboardText(text),
      reply: answerable
        ? (c) => {
            box.write(`${mentionOf(c)}${box.value}`);
            field.current?.focus();
          }
        : undefined,
      sendToTeam:
        linked && !fixed
          ? (c) =>
              void act({
                type: "post",
                task: linked.id,
                text: forTheTeam(c, ticket),
                replyTo: null,
                proof: [],
                pin: null,
              })
          : undefined,
      askLead: fixed
        ? undefined
        : (c) => {
            const author = c.author?.displayName ?? tx("Someone");
            askLeadAbout({ label: tx`Comment by ${author} on ${ticket}`, text: c.markdown, task: linked?.id ?? null });
          },
    });

  return (
    <article className={styles.page} data-ticket={ticket}>
      {failed && !reading && <Trouble why={failed} readMs={dossier?.readMs ?? null} onAgain={readAgain} />}
      <header className={styles.head}>
        <IconButton icon="chevron-left" size="large" action={card ? "factory.task.back" : "factory.board.open"} />
        <span className={styles.status}>
          <Icon name="ticket" size={14} />
          {issue?.status?.name ?? mirror?.status ?? "Jira"}
        </span>
        <h1 className={styles.title}>{title}</h1>
        <span className={styles.key}>{ticket}</span>
        {mirror?.gone && <Tag tone="warning">{tx("No longer yours in Jira")}</Tag>}
        <span className={styles.grow} />
        <WhenRead dossier={dossier} offline={!!failed} reading={reading} onAgain={readAgain} />
        {url && (
          <Button
            className={styles.inJira}
            size="small"
            variant="ghost"
            icon="external-link"
            onClick={() => openUrl(url)}
          >
            {tx("Open in Jira")}
          </Button>
        )}
        <More ticket={ticket} title={title} url={url} readAgain={readAgain}>
          {mirror?.kind === "following" && !linked
            ? [{ label: "Hand to Team", disabled: fixed, run: () => void handOver(card!.id) }]
            : []}
        </More>
      </header>
      <div className={styles.columns}>
        <div className={styles.main}>
          {factory && (linked || mirror) && (
            <Banner
              ticket={ticket}
              factory={factory}
              card={card}
              linked={linked}
              criteria={issue?.acceptance.length ?? 0}
              owner={issue?.assignee?.displayName ?? mirror?.assignee ?? null}
              fixed={fixed}
            />
          )}
          {!dossier && reading && (
            <div className={styles.reading}>
              <Spinner size={16} />
            </div>
          )}
          {dossier && <Description dossier={dossier} />}
          {issue && issue.acceptance.length > 0 && (
            <Criteria issue={issue} task={task} linked={linked} mine={mirror?.kind === "assigned"} />
          )}
          {!linked && mirror && <TicketPullRequests prs={mirror.pullRequests} />}
          {cards && (
            <section aria-label={tx("Comments")}>
              <Heading title={tx("Comments")}>
                {cards.length > 0 &&
                  (linked ? tx`from Jira. Pull request comments are in #${linked.id}` : tx("from Jira"))}
              </Heading>
              {cards.length === 0 && <p className={styles.nothing}>{tx("Nobody has commented in Jira yet.")}</p>}
              <ul className={styles.comments}>
                {cards.map((view) => (
                  <li key={view.id}>
                    <CommentCard view={view} />
                  </li>
                ))}
              </ul>
              {answerable && <TicketBox ticket={ticket} box={box} field={field} lead={!fixed} onPosted={readAgain} />}
            </section>
          )}
          {factory && <Touches ticket={ticket} notes={notes} fixed={fixed} />}
        </div>
        <aside className={styles.aside} aria-label={tx("Details")}>
          {needs.length > 0 && <NeedsYou needs={needs} />}
          <Facts
            ticket={ticket}
            issue={issue}
            me={dossier?.me ?? null}
            mirror={mirror}
            movable={answerable}
            onMoved={readAgain}
          />
          {dossier && <Around dossier={dossier} />}
        </aside>
      </div>
    </article>
  );
}

function Heading({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className={styles.heading}>
      <h2>{title}</h2>
      {children && <span>{children}</span>}
    </div>
  );
}

/** "14:40", with its day once that is over. */
const readAt = (ms: number, now: number) => (day(ms) === day(now) ? clock(ms) : when(ms));

function WhenRead({
  dossier,
  offline,
  reading,
  onAgain,
}: {
  dossier: JiraDossier | null;
  offline: boolean;
  reading: boolean;
  onAgain: () => void;
}) {
  const tx = useTx();
  const now = useNow();
  if (!dossier) return null;
  const { readMs } = dossier;
  const at = readAt(readMs, now);
  const age = duration(now - readMs);
  const text = offline ? tx`as read at ${at}` : now - readMs < MINUTE ? tx("read just now") : tx`read ${age} ago`;
  return (
    <button
      type="button"
      className={styles.read}
      aria-busy={reading || undefined}
      onClick={onAgain}
      {...tooltipAttrs("Read Again from Jira")}
    >
      {reading ? tx("reading…") : text}
    </button>
  );
}

function More({
  ticket,
  title,
  url,
  readAgain,
  children,
}: {
  ticket: string;
  title: string;
  url: string | null;
  readAgain: () => void;
  children: MenuItem[];
}) {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const items: MenuItem[] = [
    ...children,
    ...(children.length > 0 ? [{ kind: "separator" } as const] : []),
    ...(url ? [{ label: "Open in Jira", run: () => openUrl(url) }] : []),
    { label: "Copy Key", run: () => void writeClipboardText(ticket) },
    { label: "Copy Name", run: () => void writeClipboardText(title) },
    { kind: "separator" },
    { label: "Read Again from Jira", run: readAgain },
  ];
  return (
    <>
      <IconButton
        ref={button}
        icon="more-horizontal"
        size="large"
        title="More About This Ticket"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      />
      <Menu
        open={open}
        onClose={() => setOpen(false)}
        anchor={button}
        placement="bottom-end"
        items={items}
        aria-label={tx("More About This Ticket")}
      />
    </>
  );
}

/** Jira is out of reach: what is shown is what was read last. */
function Trouble({ why, readMs, onAgain }: { why: string; readMs: number | null; onAgain: () => void }) {
  const tx = useTx();
  const now = useNow();
  const at = readMs === null ? null : readAt(readMs, now);
  return (
    <div className={styles.trouble} role="alert">
      <Icon name="warning" size={16} />
      <p>
        <b>{tx("Jira can't be read right now.")}</b> {at && tx`This page shows what was read at ${at}.`}
        <small>{why}</small>
      </p>
      <Button size="small" onClick={() => void signInToJira()}>
        {tx("Sign In to Jira")}
      </Button>
      <Button size="small" onClick={onAgain}>
        {tx("Try Again")}
      </Button>
    </div>
  );
}

/** How the ticket stands with the team, and what the person can do about it. */
function Banner({
  ticket,
  factory,
  card,
  linked,
  criteria,
  owner,
  fixed,
}: {
  ticket: string;
  factory: FactorySnapshot;
  card: TaskCard | null;
  linked: TaskCard | null;
  criteria: number;
  owner: string | null;
  fixed: boolean;
}) {
  const tx = useTx();
  const [busy, setBusy] = useState(false);
  const during = (work: Promise<void>) => {
    setBusy(true);
    void work.finally(() => setBusy(false));
  };
  if (linked) {
    const { id } = linked;
    const ask = factory.decisions.find((d) => d.task === id && d.state === "waiting");
    return (
      <section className={styles.banner} data-waits={ask ? true : undefined}>
        <div>
          <h2>{tx`The team works on it as #${id}`}</h2>
          {ask ? (
            <p>{tx`It waits for you: ${ask.question}`}</p>
          ) : (
            <p>
              {tx(stateWord(linked.state))}
              {linked.line && ". "}
              {linked.line && <LinkedText>{linked.line}</LinkedText>}
            </p>
          )}
        </div>
        <Button onClick={() => void openTask(id)}>{tx`Open #${id}`}</Button>
      </section>
    );
  }
  if (!card) return null;
  if (card.mirror?.kind === "following")
    return (
      <section className={styles.banner}>
        <div>
          <h2>{owner ? tx`${owner} works on it. You follow it` : tx("Nobody has it yet. You follow it")}</h2>
          <p>{tx("The team does not touch it. New comments show here and on its card.")}</p>
        </div>
        <Button disabled={busy || fixed} onClick={() => during(stopFollowing(ticket, card.id))}>
          {tx("Stop Following")}
        </Button>
      </section>
    );
  return (
    <section className={styles.banner}>
      <div>
        <h2>{card.state === "planned" ? tx("Yours in Jira, not started") : tx("Yours in Jira")}</h2>
        <p>
          {tx("The team leaves it alone until you hand it over.")}{" "}
          {criteria === 0
            ? tx("The Lead then writes the task's checks from it.")
            : criteria === 1
              ? tx("Its criterion becomes the task's check.")
              : tx`Its ${criteria} criteria become the task's checks.`}
        </p>
      </div>
      <Button variant="primary" disabled={busy || fixed} onClick={() => during(handOver(card.id))}>
        {tx("Hand to Team")}
      </Button>
    </section>
  );
}

const BROWSE_KEY = /\/browse\/([A-Z][A-Z0-9_]+-\d+)\/?$/;

/** Another ticket opens here, everything else in the browser. */
function onTextClick(e: MouseEvent<HTMLElement>) {
  const href = (e.target as HTMLElement).closest("a")?.getAttribute("href");
  if (!href) return;
  e.preventDefault();
  const key = BROWSE_KEY.exec(href)?.[1];
  if (key) void openTicket(key);
  else openUrl(href);
}

function Description({ dossier }: { dossier: JiraDossier }) {
  const tx = useTx();
  const text = descriptionOf(dossier);
  const html = useMarkupHtml({ kind: "markdown", value: text });
  if (!text) return <p className={styles.quiet}>{tx("It has no description in Jira.")}</p>;
  return (
    <div
      className={styles.description}
      data-ticket-text=""
      onClick={onTextClick}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

function Criteria({
  issue,
  task,
  linked,
  mine,
}: {
  issue: JiraIssue;
  task: TaskDetail | null;
  linked: TaskCard | null;
  mine: boolean;
}) {
  const tx = useTx();
  const { list, matched } = criteriaOf(issue, task);
  const note = !linked
    ? mine && tx("become the task's checks")
    : matched > 0
      ? tx`checked by #${linked.id}`
      : linked.checksTotal > 0 &&
        tx`#${linked.id} has its own checks: ${linked.checksPassed} of ${linked.checksTotal} passed`;
  return (
    <section>
      <Heading title={tx("Acceptance criteria")}>{note}</Heading>
      <ul className={styles.rows}>
        {list.map((c, i) => (
          // oxlint-disable-next-line react/no-array-index-key -- two criteria can say the same
          <li key={i} className={styles.criterion} data-passed={c.passed || undefined}>
            <Icon name={c.passed ? "check" : "step-pending"} size={16} />
            {c.passed && <span className={styles.hidden}>{tx("Passed")}</span>}
            <MessageText text={c.text} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Where the Lead found the ticket in the code. */
function Touches({ ticket, notes, fixed }: { ticket: string; notes: TicketNotes | undefined; fixed: boolean }) {
  const tx = useTx();
  const touches = notes?.touches;
  const looking = notes?.lookingMs != null;
  const look = () => void act({ type: "askAboutTicket", ticket, ask: "touches", note: "" });
  const flowsOf = (flows: number | null | undefined) =>
    flows == null
      ? null
      : flows === 0
        ? tx("no flow covers it")
        : flows === 1
          ? tx("in 1 flow")
          : tx`in ${flows} flows`;
  return (
    <section aria-label={tx("What it touches")}>
      <Heading title={tx("What it touches")}>{touches && tx("found in the code by the Lead")}</Heading>
      {!touches && (
        <div className={styles.nothing}>
          <span>
            {looking ? tx("The Lead is looking for it in the code.") : tx("Nobody has looked in the code yet.")}
          </span>
          {!looking && (
            <Button size="small" variant="ghost" disabled={fixed} onClick={look}>
              {tx("Ask the Lead")}
            </Button>
          )}
        </div>
      )}
      {touches && touches.endpoints.length + touches.files.length === 0 && (
        <p className={styles.nothing}>{tx("Nothing that is there today.")}</p>
      )}
      {touches && (
        <ul className={styles.rows}>
          {touches.endpoints.map((e) => (
            <li key={`${e.method} ${e.path}`}>
              <button type="button" className={styles.place} onClick={() => void openEndpoint(e.method, e.path)}>
                <span className={styles.method} data-method={e.method}>
                  {e.method}
                </span>
                <span className={styles.path}>{e.path}</span>
                <span className={styles.flows} data-none={e.flows === 0 || undefined}>
                  {flowsOf(e.flows)}
                </span>
              </button>
            </li>
          ))}
          {touches.files.map((path) => (
            <li key={path}>
              <button
                type="button"
                className={styles.place}
                onClick={() => void openProjectFile(path)}
                {...tooltipAttrs(path, undefined, true)}
              >
                <span className={styles.method}>
                  <Icon name="document" size={14} />
                </span>
                <span className={styles.path}>{path.split("/").pop()}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

type Look = "bad" | "ok" | "info" | "warn" | "muted";

function typeMark(type: string): [IconName, Look] {
  if (/bug|defect|incident/i.test(type)) return ["debug", "bad"];
  if (/story|epic|feature/i.test(type)) return ["bookmark", "ok"];
  return ["check", "info"];
}

function priorityMark(priority: string): [IconName, Look] {
  if (/high|major|critical|blocker|urgent/i.test(priority)) return ["arrow-up", "warn"];
  if (/low|minor|trivial/i.test(priority)) return ["arrow-down", "info"];
  return ["minus", "muted"];
}

/** The ticket's fields in Jira. Its status moves the way Jira's workflow allows. */
function Facts({
  ticket,
  issue,
  me,
  mirror,
  movable,
  onMoved,
}: {
  ticket: string;
  issue: JiraIssue | null;
  me: string | null;
  mirror: Mirror | null;
  movable: boolean;
  onMoved: () => void;
}) {
  const tx = useTx();
  const now = useNow();
  const mark = ([icon, look]: [IconName, Look]) => (
    <span className={styles.mark} data-look={look}>
      <Icon name={icon} size={14} />
    </span>
  );
  const person = (user: JiraUser | null, name?: string | null) => {
    const shown = user?.displayName ?? name;
    if (!shown) return <span className={styles.none}>{tx("Nobody")}</span>;
    const you = !!user?.name && user.name === me;
    return (
      <>
        {you ? <RoleFace role="person" size={16} /> : <PersonFace name={shown} size={16} />}
        <span>{you ? tx("You") : shown}</span>
      </>
    );
  };
  const status = issue?.status ?? (mirror && { name: mirror.status, category: mirror.category });
  const type = issue ? issue.type : mirror?.issueType;
  const updated = jiraTime(issue?.updated ?? mirror?.updated);
  if (!status && !issue) return null;
  return (
    <section>
      <Heading title={tx("In Jira")} />
      <dl className={styles.facts}>
        {status && (
          <Fact name={tx("Status")}>
            <Status
              ticket={ticket}
              name={status.name}
              glyph={<StatusGlyph state={columnOf(status)} size={14} />}
              moves={movable ? (issue?.transitions ?? []) : []}
              onMoved={onMoved}
            />
          </Fact>
        )}
        {type && (
          <Fact name={tx("Type")}>
            {mark(typeMark(type))}
            <span>{type}</span>
          </Fact>
        )}
        {issue?.priority && (
          <Fact name={tx("Priority")}>
            {mark(priorityMark(issue.priority))}
            <span>{issue.priority}</span>
          </Fact>
        )}
        <Fact name={tx("Assignee")}>{person(issue?.assignee ?? null, issue ? null : mirror?.assignee)}</Fact>
        {issue?.reporter && <Fact name={tx("Reporter")}>{person(issue.reporter)}</Fact>}
        {issue?.sprint && (
          <Fact name={tx("Sprint")}>
            {mark(["rerun", "muted"])}
            <span>{issue.sprint}</span>
          </Fact>
        )}
        {updated !== null && (
          <Fact name={tx("Updated")}>
            {mark(["clock", "muted"])}
            <span>{ago(updated, now)}</span>
          </Fact>
        )}
      </dl>
    </section>
  );
}

const Fact = ({ name, children }: { name: string; children: ReactNode }) => (
  <>
    <dt>{name}</dt>
    <dd>{children}</dd>
  </>
);

function Status({
  ticket,
  name,
  glyph,
  moves,
  onMoved,
}: {
  ticket: string;
  name: string;
  glyph: ReactNode;
  moves: JiraIssue["transitions"];
  onMoved: () => void;
}) {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const [moving, setMoving] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  if (moves.length === 0)
    return (
      <>
        {glyph}
        <span>{name}</span>
      </>
    );
  const move = async (id: string) => {
    setMoving(true);
    try {
      const { status } = await factoryClient().ticketMove(ticket, id);
      notifications().notify({
        level: "info",
        title: tx`${ticket} is in ${status} now.`,
        userInitiated: true,
        system: false,
      });
      onMoved();
    } catch (e) {
      refused(tx`${ticket} did not move in Jira`, e);
    } finally {
      setMoving(false);
    }
  };
  return (
    <>
      <button
        ref={button}
        type="button"
        className={styles.move}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={tx`Status: ${name}`}
        disabled={moving}
        onClick={() => setOpen(true)}
        {...tooltipAttrs("Move It in Jira")}
      >
        {glyph}
        <span>{name}</span>
        <Icon name="chevron-down" size={12} />
      </button>
      <Menu
        open={open}
        onClose={() => setOpen(false)}
        anchor={button}
        aria-label={tx("Move It in Jira")}
        items={moves.map((m) => ({
          id: m.id,
          label: m.to?.name ?? m.name,
          verbatim: true,
          run: () => void move(m.id),
        }))}
      />
    </>
  );
}

/** Other tickets, its Confluence and other pages, its attachments. */
function Around({ dossier }: { dossier: JiraDossier }) {
  const tx = useTx();
  const { issue, links, webLinks, attachments } = dossier;
  const parent = issue.parent ?? issue.epic;
  const above = parent && { relation: issue.parent ? tx("parent") : tx("epic"), status: null, ...parent };
  const tickets = [...(above ? [above] : []), ...links];
  return (
    <>
      {tickets.length > 0 && (
        <section>
          <Heading title={tx("Linked")} />
          <ul className={styles.links}>
            {tickets.map((l) => (
              <li key={`${l.relation}-${l.key}`}>
                <small>{l.status ? `${l.relation} · ${l.status.name}` : l.relation}</small>
                <button type="button" className={styles.link} onClick={() => void openTicket(l.key)}>
                  {l.summary ? `${l.key} ${l.summary}` : l.key}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {webLinks.length > 0 && (
        <section>
          <Heading title={tx("Pages")} />
          <ul className={styles.links}>
            {webLinks.map((l) => (
              <li key={l.url}>
                <small>{l.kind === "confluence" ? CONFLUENCE : (l.relation ?? tx("Web page"))}</small>
                <button type="button" className={styles.link} onClick={() => openUrl(l.url)}>
                  {l.title}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {attachments.length > 0 && (
        <section>
          <Heading title={tx("Attachments")} />
          <ul className={styles.links}>
            {attachments.map((a) => {
              const added = jiraTime(a.created);
              return (
                <li key={a.id}>
                  <small>{[a.author, added === null ? null : day(added)].filter(Boolean).join(" · ")}</small>
                  <button type="button" className={styles.link} onClick={() => openUrl(a.url)}>
                    {a.filename}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </>
  );
}
