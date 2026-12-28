/** What a task builds on and what came out of it, with who linked what and why. */
import { useRef, useState, type ReactNode } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { LinkKind, TaskCard, TaskDetail, TaskLink } from "@/platform/ipc";
import { Button, Icon, IconButton, Input, Menu, Select, type MenuItem } from "@/ui";
import { MessageText } from "../shared/Message";
import { clock } from "../shared/format";
import { taskName, taskTitle, titleBeside, useTaskName } from "../shared/names";
import { TaskStatus } from "../shared/TaskStatus";
import { SizeTag, Tag, TaskRef } from "../shared/ui";
import { act, setDraft, useFactory } from "../store";
import { isParent, isPart, parentOf, partCards } from "./parts/model";
import styles from "./task.module.css";

const WORD: Record<LinkKind, string> = {
  parent: "part of",
  child: "child",
  dependsOn: "depends on",
  blocks: "blocks",
  related: "related",
  duplicate: "duplicate",
  discoveredDuring: "discovered during",
  regressionOf: "regression of",
  plannedIn: "planned in",
};

const BEFORE: readonly LinkKind[] = ["plannedIn", "parent", "dependsOn", "regressionOf"];
const AFTER: readonly LinkKind[] = ["child", "discoveredDuring", "blocks", "related"];
/** What a person may choose; the plan's own link and duplicates are the Lead's to make. */
const CHOICES: readonly LinkKind[] = ["related", "dependsOn", "blocks", "child", "parent", "regressionOf", "duplicate"];

function LinkCard({ link }: { link: Pick<TaskLink, "task" | "title" | "message" | "note"> }) {
  const tx = useTx();
  const card = useFactory((s) =>
    [...(s.factory?.cards ?? []), ...(s.factory?.setAside ?? [])].find((c) => c.id === link.task),
  );
  const name = useFactory((s) => (link.task === null ? "" : taskName(link.task, s.factory)));
  const open = () => {
    if (link.task !== null) void executeAction("factory.task.open", { task: link.task });
    else if (link.message) void executeAction("factory.lead.open", { message: link.message });
    else void executeAction("factory.lead.open");
  };
  return (
    <button type="button" className={styles.linkCard} onClick={open}>
      <span>
        {link.task === null ? (
          <>
            <Icon name="comment-add" size={12} /> {tx("Talk with the Lead")}
          </>
        ) : (
          <>
            {name} {card && <SizeTag size={card.size} />}{" "}
            {card && <TaskStatus state={card.state} size={12} tip={null} />}
          </>
        )}
      </span>
      <b>{link.title || card?.title}</b>
      {link.note && <small>{link.note}</small>}
    </button>
  );
}

const NO_CARDS: readonly TaskCard[] = [];

function Side({
  title,
  about,
  links,
  kinds,
  empty,
  family = NO_CARDS,
  relation = "",
}: {
  title: string;
  about: string;
  links: TaskLink[];
  kinds: readonly LinkKind[];
  empty: string;
  /** The task above it, or its sub-tasks, and what they are to it. They come from the brief and stay. */
  family?: readonly TaskCard[];
  relation?: string;
}) {
  const tx = useTx();
  const shown = links.filter((l) => kinds.includes(l.kind) && !family.some((c) => c.id === l.task));
  return (
    <section className={styles.side}>
      <h2>
        {title} <small>{about}</small>
      </h2>
      {family.map((c, i) => (
        <div key={c.id}>
          {i === 0 && <h3>{relation}</h3>}
          <LinkCard link={{ task: c.id, title: titleBeside(c), message: null, note: null }} />
        </div>
      ))}
      {shown.map((l) => (
        <div key={l.id}>
          <h3>{tx(WORD[l.kind])}</h3>
          <LinkCard link={l} />
        </div>
      ))}
      {!shown.length && !family.length && <p className={styles.none}>{empty}</p>}
    </section>
  );
}

/** What stays on this card: its rounds, and tasks merged into it. */
function Middle({ detail, merged }: { detail: TaskDetail; merged: TaskLink[] }) {
  const tx = useTx();
  const factory = useFactory((s) => s.factory);
  return (
    <section className={styles.middle}>
      <h2>{taskTitle(detail.card)}</h2>
      <div>
        <h3>{tx("Stays on this card")}</h3>
        {detail.rounds.length === 0 && (
          <p className={styles.quiet}>
            {isParent(detail.card)
              ? tx("It is worked on in its sub-tasks, so it has no round.")
              : tx("Not started, so no round yet.")}
          </p>
        )}
        {detail.rounds.map((r) => {
          const candidate = detail.candidates.find((c) => c.round === r.number);
          return (
            <div key={r.number} className={styles.round}>
              <p>
                <Tag tone={r === detail.rounds.at(-1) ? "accent" : "quiet"}>{tx`Round ${r.number}`}</Tag>{" "}
                {candidate
                  ? candidate.state === "returned" || candidate.state === "replaced"
                    ? tx`Try ${candidate.letter}, not right yet`
                    : tx`Try ${candidate.letter}`
                  : tx`Being built since ${clock(r.askedMs)}`}
              </p>
              {r.asked.map((text) => (
                <blockquote key={text}>
                  <MessageText text={text} />
                </blockquote>
              ))}
            </div>
          );
        })}
        {merged.length > 0 && <h3>{tx("Merged into this card")}</h3>}
        {merged.map((l) => (
          <div key={l.id} className={styles.mergedCard}>
            <b>
              {l.task !== null && `${taskName(l.task, factory)} `}
              {l.title}
            </b>
            {l.note && <p>{l.note}</p>}
            <IconButton
              icon="undo"
              iconSize={14}
              title="Undo the Merge"
              onClick={() => void act({ type: "unlink", task: detail.card.id, link: l.id })}
            />
          </div>
        ))}
      </div>
    </section>
  );
}

function Change({ detail, link }: { detail: TaskDetail; link: TaskLink }) {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const task = detail.card.id;
  const again = async (kind: LinkKind) => {
    // The old link goes only once the new one is there.
    if (link.task === null) return;
    const made = await act({ type: "link", task, kind, to: link.task, message: link.message, note: link.note });
    if (made) await act({ type: "unlink", task, link: link.id });
  };
  const items: MenuItem[] = [
    ...(link.task === null
      ? []
      : CHOICES.filter((k) => k !== link.kind).map((k) => ({ label: WORD[k], run: () => void again(k) }))),
    { kind: "separator" as const },
    { label: "Remove This Link", icon: "close", run: () => void act({ type: "unlink", task, link: link.id }) },
  ];
  return (
    <>
      <button
        ref={anchor}
        type="button"
        className={styles.link}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {tx("Change")}
      </button>
      <Menu
        open={open}
        onClose={() => setOpen(false)}
        anchor={anchor}
        items={items}
        placement="bottom-end"
        aria-label={tx("Change the link")}
      />
    </>
  );
}

function AddLink({ detail }: { detail: TaskDetail }) {
  const tx = useTx();
  const factory = useFactory((s) => s.factory);
  const [kind, setKind] = useState<LinkKind>("related");
  const [to, setTo] = useState("");
  const place = `link:${detail.card.id}`;
  const note = useFactory((s) => s.drafts[place] ?? "");
  const known = detail.links.filter((l) => !l.removed).map((l) => l.task);
  const choices = (factory?.cards ?? []).filter((c) => c.id !== detail.card.id && !known.includes(c.id));
  const id = Number(to);
  const add = async () => {
    if (!choices.some((c) => c.id === id)) return;
    const made = await act({
      type: "link",
      task: detail.card.id,
      kind,
      to: id,
      message: null,
      note: note.trim() || null,
    });
    if (made) {
      setTo("");
      setDraft(place, "");
    }
  };
  return (
    <form
      className={styles.addLink}
      onSubmit={(e) => {
        e.preventDefault();
        void add();
      }}
    >
      <span>{tx("Link")}</span>
      <Select
        value={kind}
        aria-label={tx("Kind of link")}
        options={CHOICES.map((k) => ({ value: k, label: WORD[k] }))}
        onChange={setKind}
      />
      <Select
        value={to || null}
        aria-label={tx("Task")}
        placeholder={tx("Choose a task")}
        searchable
        options={choices.map((c) => ({ value: String(c.id), label: taskTitle(c), verbatim: true }))}
        onChange={setTo}
      />
      <Input
        value={note}
        placeholder={tx("Why they belong together")}
        aria-label={tx("Why they belong together")}
        onChange={(e) => setDraft(place, e.target.value)}
      />
      <Button size="small" type="submit" disabled={!to}>
        Add the Link
      </Button>
    </form>
  );
}

function Log({ detail }: { detail: TaskDetail }): ReactNode {
  const tx = useTx();
  const lines = [...detail.links].sort((a, b) => b.atMs - a.atMs);
  if (!lines.length) return null;
  return (
    <section className={styles.linkLog}>
      <header>
        <h3>{tx("Who linked what")}</h3>
        <small>{tx("Every link shows on both tasks. Changing one keeps the earlier link in this list.")}</small>
      </header>
      <ul>
        {lines.map((l) => {
          return (
            <li key={l.id} className={l.removed ? styles.removed : undefined}>
              <time>{clock(l.atMs)}</time>
              <span>
                <b>{tx(WORD[l.kind])}</b> {l.task === null ? l.title : <TaskRef id={l.task} title={l.title} />}
                {l.note && ` · ${l.note}`}
              </span>
              {l.removed ? <em>{tx("removed")}</em> : <Change detail={detail} link={l} />}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function LinksPage({ detail }: { detail: TaskDetail }) {
  const tx = useTx();
  const links = detail.links.filter((l) => !l.removed);
  const name = useTaskName(detail.card.id);
  const factory = useFactory((s) => s.factory);
  const { card } = detail;
  const above = factory && isPart(card) ? parentOf(card, factory) : null;
  const below = factory && isParent(card) ? partCards(card, factory) : [];
  return (
    <div className={styles.document}>
      <div className={styles.linkMap}>
        <Side
          title={tx("Before")}
          about={tx`what ${name} builds on`}
          links={links}
          kinds={BEFORE}
          family={above ? [above] : []}
          relation={tx("sub-task of")}
          empty={tx("Nothing. It stands on its own.")}
        />
        <Middle detail={detail} merged={links.filter((l) => l.kind === "duplicate")} />
        <Side
          title={tx("After")}
          about={tx`what came out of ${name}`}
          links={links}
          kinds={AFTER}
          family={below}
          relation={tx("sub-tasks")}
          empty={tx`Nothing yet. If ${name} breaks later, the new task is linked here.`}
        />
      </div>
      <AddLink detail={detail} />
      <Log detail={detail} />
    </div>
  );
}
