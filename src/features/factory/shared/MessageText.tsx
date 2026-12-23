/** The words of a message: its lines, lists and code, and the people, tasks and names in them. */
import clsx from "clsx";
import { createContext, Fragment, useContext, useMemo, useState, type ReactNode } from "react";
import { executeAction } from "@/platform/actions";
import { t, useTx } from "@/platform/i18n";
import { openExternalUrl } from "@/platform/openUrl";
import type { Member, TaskState } from "@/platform/ipc";
import { Icon, tooltipAttrs } from "@/ui";
import { useFactory } from "../store";
import {
  blocksOf,
  folded,
  holdsOf,
  opening,
  shaped,
  spansOf,
  statusIn,
  type Block,
  type Item,
  type Span,
} from "./message-blocks";
import { worded } from "./hostWords";
import { calledIn, memberWord } from "./mentions";
import styles from "./MessageText.module.css";
import { codeName } from "./proof-name";
import { inOneVoice } from "./voice";
import { codeInFull, personLabel, stateWord, TaskRef } from "./ui";

const NO_MEMBERS: readonly Member[] = [];

/** The people of the conversation around a part, for their names. */
export const People = createContext<readonly Member[]>(NO_MEMBERS);
/** When the words were written: a task is marked with its state only if it was in it by then. */
export const WrittenAt = createContext(-Infinity);
/**
 * In a task's activity everybody speaks for themself, so names and mentions stay. Elsewhere the
 * person hears one voice.
 */
export const Named = createContext(false);
/** Opens a file that is attached where the text was written. */
const OpenFile = createContext<((name: string) => void) | null>(null);

export function useVoice(): (text: string) => string {
  return useContext(Named) ? worded : inOneVoice;
}

/** The project's team, or who is in the conversation when it has none yet. */
export function useMembers(): readonly Member[] {
  const here = useContext(People);
  const all = useFactory((s) => s.factory?.members ?? NO_MEMBERS);
  return all.length ? all : here;
}

function useMember(name: string): Member | undefined {
  const here = useContext(People).find((m) => m.name === name);
  const known = useFactory((s) => s.factory?.members.find((m) => m.name === name));
  return here ?? known;
}

function MessageLink({ task, message }: { task: number; message: string }) {
  const tx = useTx();
  return (
    <button
      type="button"
      className={styles.link}
      onClick={() => void executeAction("factory.task.showMessage", { message, task })}
    >
      {tx`a message on #${task}`}
    </button>
  );
}

/** "Tester-1" is Tester 1 when somebody on the team has that name. */
function Person({ name }: { name: string }) {
  const member = useMember(name);
  if (!member) return name;
  return (
    <span className={styles.person} {...tooltipAttrs(member.responsibility, undefined, true)}>
      {personLabel(name, member)}
    </span>
  );
}

/** "CRT-741", as a link when the board knows a ticket of that key. */
function TicketKey({ name }: { name: string }) {
  const known = useFactory(
    ({ factory }) =>
      factory?.cards.some((c) => c.ticket === name || c.mirror?.key === name) ||
      factory?.tickets?.some((t) => t.key === name),
  );
  if (!known) return name;
  return (
    <button
      type="button"
      className={styles.link}
      onClick={() => void executeAction("factory.ticket.open", { key: name })}
    >
      {name}
    </button>
  );
}

/** "@Builder-1" as people say it: "@Builder", or "@Builder 1" when there are more. */
function Mention({ name }: { name: string }) {
  const tx = useTx();
  const members = useMembers();
  return (
    <span className={styles.mention}>
      @{name === "You" ? tx("You") : members.some((m) => m.name === name) ? calledIn(name, members) : memberWord(name)}
    </span>
  );
}

/** A file attached to a comment. Its content stays where the comment is. */
function FileChip({ name, href }: { name: string; href?: string }) {
  const openFile = useContext(OpenFile);
  const open = href ? () => void openExternalUrl(href) : openFile && (() => openFile(name));
  const label = (
    <>
      <Icon name="paperclip" size={14} />
      <span>{name}</span>
    </>
  );
  if (!open) return <span className={styles.file}>{label}</span>;
  return (
    <button type="button" className={styles.file} onClick={open} {...tooltipAttrs("Open it where it is attached")}>
      {label}
    </button>
  );
}

/** A short name breaks nowhere, not even at its hyphens. */
const keeps = (code: string) => code.length <= 24 && styles.whole;

/** Marked as code. In a task's activity only its letters say so. */
function Code({ text }: { text: string }) {
  const named = useContext(Named);
  return (
    <code className={clsx(styles.code, !named && styles.washed, keeps(text))} {...codeInFull(text)}>
      {codeName(text)}
    </code>
  );
}

function SpanView({ span: s }: { span: Span }) {
  switch (s.type) {
    case "bold":
      return (
        <b>
          <Words spans={s.spans} />
        </b>
      );
    case "em":
      return (
        <em>
          <Words spans={s.spans} />
        </em>
      );
    case "strike":
      return (
        <del>
          <Words spans={s.spans} />
        </del>
      );
    case "code":
      return <Code text={s.text} />;
    case "name":
      return (
        <code className={clsx(styles.name, keeps(s.text))} {...tooltipAttrs(s.full, undefined, true)}>
          {s.text}
        </code>
      );
    case "link":
      // The window opens web links the way every link in the IDE opens (`installLinkClicks`).
      return (
        <a href={s.href} {...tooltipAttrs(s.href, undefined, true)}>
          {s.text}
        </a>
      );
    case "person":
      return <Person name={s.text} />;
    case "ticket":
      return <TicketKey name={s.text} />;
    case "mention":
      return <Mention name={s.text} />;
    case "file":
      return <FileChip name={s.text} href={s.href} />;
    case "task":
      return <TaskRef id={Number(s.text)} />;
    case "message":
      return <MessageLink task={s.task} message={s.id} />;
    default:
      return s.text;
  }
}

/** A stop or a bracket after a link stays on its line. */
function Words({ spans }: { spans: readonly Span[] }) {
  const out: ReactNode[] = [];
  for (let i = 0; i < spans.length; i++) {
    const span = spans[i]!;
    const next = spans[i + 1];
    const stop =
      next?.type === "text" && ["task", "ticket", "message"].includes(span.type) && /^[.,;:!?)]+/.exec(next.text);
    if (!stop) {
      out.push(<SpanView key={i} span={span} />);
      continue;
    }
    out.push(
      <Fragment key={i}>
        <span className={styles.whole}>
          <SpanView span={span} />
          {stop[0]}
        </span>
        {next.text.slice(stop[0].length)}
      </Fragment>,
    );
    i++;
  }
  return out;
}

function Text({ text }: { text: string }) {
  const spans = useMemo(() => spansOf(text), [text]);
  return <Words spans={spans} />;
}

/** Text whose status is sure: "#1 jar and glow: landed", or a cell that says only "failed". */
function Told({ text, whole }: { text: string; whole?: boolean }) {
  const status = statusIn(text, whole);
  if (!status) return <Text text={text} />;
  return (
    <>
      <Text text={status.before} />
      <span className={styles[status.outcome]}>{status.word}</span>
      <Text text={status.after} />
    </>
  );
}

const MARKS: Partial<Record<TaskState, { icon: string; look?: string }>> = {
  building: { icon: "step-active", look: styles.going },
  testing: { icon: "step-active", look: styles.going },
  review: { icon: "step-active", look: styles.going },
  needsYou: { icon: "warning", look: styles.waits },
  done: { icon: "check", look: styles.good },
};

/** In front of an item: whether it is ticked, or how the task it is about stood by then. */
function Marker({ item }: { item: Item }) {
  const tx = useTx();
  const at = useContext(WrittenAt);
  const state = useFactory((s) => s.factory?.cards.find((c) => c.id === item.task && c.sinceMs <= at)?.state);
  if (item.checked !== undefined)
    return (
      <span
        className={clsx(styles.marker, item.checked ? styles.good : styles.open)}
        role="img"
        aria-label={item.checked ? tx("Done") : tx("To do")}
      >
        {item.checked && <Icon name="check" size={12} />}
      </span>
    );
  const mark = state && MARKS[state];
  if (!mark) return null;
  const word = tx(stateWord(state));
  return (
    <span
      className={clsx(styles.marker, mark.look)}
      role="img"
      aria-label={word}
      {...tooltipAttrs(word, undefined, true)}
    >
      <Icon name={mark.icon} size={12} />
    </span>
  );
}

function ListView({ list }: { list: Extract<Block, { type: "list" }> }) {
  const List = list.ordered ? "ol" : "ul";
  return (
    <List className={styles.list} start={list.ordered ? list.start : undefined}>
      {list.items.map((item, i) => (
        // oxlint-disable-next-line react/no-array-index-key -- items have no identity but their place
        <li key={i} data-number={list.ordered ? list.start + i : undefined}>
          <Marker item={item} />
          <Blocks blocks={item.blocks} inItem />
        </li>
      ))}
    </List>
  );
}

const NUMBER = /^[\d.,]+(?:\s?%)?$/;

/** Numbers stand under each other even where the writer did not say so. */
function alignsOf(b: Extract<Block, { type: "table" }>, written: boolean) {
  return b.header.map(
    (_, i) => b.align[i] ?? (written && i > 0 && b.rows.every((r) => NUMBER.test(r[i] ?? "")) ? "right" : undefined),
  );
}

function BlockView({ block: b, inItem }: { block: Block; inItem?: boolean }) {
  const tx = useTx();
  const named = useContext(Named);
  switch (b.type) {
    case "line":
      return (
        <p className={clsx(b.opener && styles.opener)}>
          {b.label &&
            (inItem && b.text ? (
              <Text text={b.label} />
            ) : (
              <b>
                <Text text={b.label} />
              </b>
            ))}
          {b.label && b.text && " "}
          {inItem ? <Told text={b.text} /> : <Text text={b.text} />}
        </p>
      );
    case "heading":
      return (
        <p className={styles.heading} role="heading" aria-level={4}>
          <Text text={b.text} />
        </p>
      );
    case "list":
      return <ListView list={b} />;
    case "table": {
      const align = alignsOf(b, named);
      return (
        // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a wide table scrolls from the keyboard
        <div className={styles.table} tabIndex={0} role="region" aria-label={tx`Table: ${b.header.join(", ")}`}>
          <table>
            <thead>
              <tr>
                {b.header.map((cell, i) => (
                  // oxlint-disable-next-line react/no-array-index-key -- columns have no identity but their place
                  <th key={i} style={{ textAlign: align[i] }}>
                    <Text text={cell} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {b.rows.map((row, r) => (
                // oxlint-disable-next-line react/no-array-index-key -- as above
                <tr key={r}>
                  {row.map((cell, i) => (
                    // oxlint-disable-next-line react/no-array-index-key -- as above
                    <td key={i} style={{ textAlign: align[i] }}>
                      <Told text={cell} whole />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }
    case "code":
      return <pre>{b.text}</pre>;
    case "quote":
      return (
        <blockquote>
          <Blocks blocks={b.blocks} />
        </blockquote>
      );
    default:
      return <hr />;
  }
}

function Blocks({ blocks, inItem }: { blocks: readonly Block[]; inItem?: boolean }) {
  return blocks.map((b, i) => (
    // oxlint-disable-next-line react/no-array-index-key -- blocks repeat; position in the text is the identity
    <BlockView key={i} block={b} inItem={inItem} />
  ));
}

/** Words of an agent inside something else: one line stays in its sentence, more become blocks. */
export function MessageText({ text }: { text: string }) {
  const voice = useVoice();
  const said = voice(text);
  const blocks = useMemo(() => blocksOf(said), [said]);
  const [first] = blocks;
  if (!first) return null;
  if (blocks.length === 1 && first.type === "line") return <Text text={said.trim()} />;
  return (
    <div className={styles.blocks}>
      <Blocks blocks={blocks} />
    </div>
  );
}

/** A whole message. What an agent wrote in one breath gets an opening line and paragraphs; a person's words stay as typed. */
export function MessageBody({ text, own }: { text: string; own?: boolean }) {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const voice = useVoice();
  // Whom the person addressed is part of what they wrote.
  const said = own ? text : voice(text);
  const { all, start } = useMemo(() => {
    const blocks = blocksOf(said);
    const all = own ? blocks : shaped(blocks, text.length);
    return { all, start: folded(all) };
  }, [said, text, own]);
  return (
    <div className={styles.blocks}>
      <Blocks blocks={start && !open ? start : all} />
      {start && (
        <button type="button" className={styles.unfold} aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon name={open ? "chevron-up" : "chevron-down"} size={14} />
          {open ? tx("Show Less") : tx("Show More")}
        </button>
      )}
    </div>
  );
}

/** "and a table, 3 steps, a quote, code and 2 files". */
function useHeld(blocks: readonly Block[] | undefined): string {
  const tx = useTx();
  if (!blocks) return "";
  const { tables, steps, points, quotes, code, files } = holdsOf(blocks);
  const parts = [
    tables === 1 ? tx("a table") : tables > 1 && tx`${tables} tables`,
    steps === 1 ? tx("1 step") : steps > 1 && tx`${steps} steps`,
    points === 1 ? tx("1 point") : points > 1 && tx`${points} points`,
    quotes === 1 ? tx("a quote") : quotes > 1 && tx`${quotes} quotes`,
    code > 0 && tx("code"),
    files === 1 ? tx("1 file") : files > 1 && tx`${files} files`,
  ].filter((p) => p !== false);
  const last = parts.pop();
  if (last === undefined) return tx("and more text");
  return parts.length ? tx`and ${parts.join(t("factory.listComma"))} and ${last}` : tx`and ${last}`;
}

/**
 * What somebody wrote in Jira or on a pull request, as they wrote it: nothing is reshaped, a long
 * one shows its first words and says what else it holds.
 */
export function WrittenText({ text, onFile }: { text: string; onFile?: (name: string) => void }) {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const { all, first } = useMemo(() => {
    const all = blocksOf(text);
    return { all, first: opening(all) };
  }, [text]);
  const held = useHeld(first?.rest);
  return (
    <Named.Provider value>
      <OpenFile.Provider value={onFile ?? null}>
        <div className={clsx(styles.blocks, styles.written)}>
          <Blocks blocks={first && !open ? first.start : all} />
          {first && (
            <div className={styles.held}>
              <button type="button" className={styles.link} aria-expanded={open} onClick={() => setOpen(!open)}>
                {open ? tx("Show Less") : tx("Show All")}
              </button>
              {!open && <span>{held}</span>}
            </div>
          )}
        </div>
      </OpenFile.Provider>
    </Named.Provider>
  );
}
