/** What a task builds on and what came out of it, with who linked what and why. */
import { useRef, useState, type ReactNode } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { LinkKind, TaskDetail, TaskLink } from "@/platform/ipc";
import { Button, Icon, Input, Menu, Select, type MenuItem } from "@/ui";
import { MessageText } from "../shared/Message";
import { clock } from "../shared/format";
import { Avatar, SizeTag, StateTag, Tag, TaskRef } from "../shared/ui";
import { act, useFactory } from "../store";
import { showMessage } from "./open";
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

function LinkCard({ link }: { link: TaskLink }) {
  const tx = useTx();
  const card = useFactory((s) =>
    [...(s.factory?.cards ?? []), ...(s.factory?.setAside ?? [])].find((c) => c.id === link.task),
  );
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
            #{link.task} {card && <SizeTag size={card.size} />} {card && <StateTag state={card.state} />}
          </>
        )}
      </span>
      <b>{link.title || card?.title}</b>
      {link.note && <small>{link.note}</small>}
    </button>
  );
}

function Side({
  title,
  about,
  links,
  kinds,
  empty,
}: {
  title: string;
  about: string;
  links: TaskLink[];
  kinds: readonly LinkKind[];
  empty: string;
}) {
  const tx = useTx();
  const shown = links.filter((l) => kinds.includes(l.kind));
  return (
    <section className={styles.side}>
      <h2>
        {title} <small>{about}</small>
      </h2>
      {shown.map((l) => (
        <div key={l.id}>
          <h3>{tx(WORD[l.kind])}</h3>
          <LinkCard link={l} />
        </div>
      ))}
      {!shown.length && <p className={styles.none}>{empty}</p>}
    </section>
  );
}

/** What stays on this card: its rounds, and tasks merged into it. */
function Middle({ detail, merged }: { detail: TaskDetail; merged: TaskLink[] }) {
  const tx = useTx();
  return (
    <section className={styles.middle}>
      <h2>
        #{detail.card.id} {detail.card.title}
      </h2>
      <div>
        <h3>{tx("Stays on this card")}</h3>
        {detail.rounds.length === 0 && <p className={styles.quiet}>{tx("Not started, so no round yet.")}</p>}
        {detail.rounds.map((r) => {
          const candidate = detail.candidates.find((c) => c.round === r.number);
          return (
            <div key={r.number} className={styles.round}>
              <p>
                <Tag tone={r === detail.rounds.at(-1) ? "accent" : "quiet"}>{tx`Round ${r.number}`}</Tag>{" "}
                {candidate
                  ? candidate.state === "returned" || candidate.state === "replaced"
                    ? tx`Candidate ${candidate.letter}, sent back`
                    : tx`Candidate ${candidate.letter}`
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
              {l.task !== null && `#${l.task} `}
              {l.title}
            </b>
            {l.note && <p>{l.note}</p>}
            <Button size="small" onClick={() => void act({ type: "unlink", task: detail.card.id, link: l.id })}>
              Undo the Merge
            </Button>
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
  const cards = useFactory((s) => s.factory?.cards);
  const [kind, setKind] = useState<LinkKind>("related");
  const [to, setTo] = useState("");
  const [note, setNote] = useState("");
  const known = detail.links.filter((l) => !l.removed).map((l) => l.task);
  const choices = (cards ?? []).filter((c) => c.id !== detail.card.id && !known.includes(c.id));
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
      setNote("");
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
        options={choices.map((c) => ({ value: String(c.id), label: `#${c.id} ${c.title}`, verbatim: true }))}
        onChange={setTo}
      />
      <Input
        value={note}
        placeholder={tx("Why they belong together")}
        aria-label={tx("Why they belong together")}
        onChange={(e) => setNote(e.target.value)}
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
          const member = detail.people.find((m) => m.name === l.by);
          return (
            <li key={l.id} className={l.removed ? styles.removed : undefined}>
              <time>{clock(l.atMs)}</time>
              <Avatar name={l.by} member={member} size="small" />
              <span>
                <b>{tx(WORD[l.kind])}</b> {l.task === null ? l.title : <TaskRef id={l.task} title={l.title} />}
                {l.note && ` · ${l.note}`}
              </span>
              {l.message && (
                <button type="button" className={styles.link} onClick={() => void showMessage(l.message!)}>
                  {tx("Show the message")}
                </button>
              )}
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
  const { id } = detail.card;
  return (
    <div className={styles.document}>
      <div className={styles.linkMap}>
        <Side
          title={tx("Before")}
          about={tx`what #${id} builds on`}
          links={links}
          kinds={BEFORE}
          empty={tx("Nothing. It stands on its own.")}
        />
        <Middle detail={detail} merged={links.filter((l) => l.kind === "duplicate")} />
        <Side
          title={tx("After")}
          about={tx`what came out of #${id}`}
          links={links}
          kinds={AFTER}
          empty={tx`Nothing yet. If #${id} breaks later, the new task is linked here.`}
        />
      </div>
      <AddLink detail={detail} />
      <Log detail={detail} />
    </div>
  );
}
