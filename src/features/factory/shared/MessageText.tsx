/** The words of a message: its lines, lists and code, and the people, tasks and names in them. */
import clsx from "clsx";
import { createContext, Fragment, useContext, useMemo, useState, type ReactNode } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { Member, TaskState } from "@/platform/ipc";
import { Icon, tooltipAttrs } from "@/ui";
import { useFactory } from "../store";
import { blocksOf, folded, shaped, spansOf, statusIn, type Block, type Item, type Span } from "./message-blocks";
import styles from "./MessageText.module.css";
import { codeName } from "./proof-name";
import { inOneVoice } from "./voice";
import { codeInFull, personLabel, stateWord, TaskRef } from "./ui";

const NO_MEMBERS: readonly Member[] = [];

/** The people of the conversation around a part, for their names. */
export const People = createContext<readonly Member[]>(NO_MEMBERS);
/** When the words were written: a task is marked with its state only if it was in it by then. */
export const WrittenAt = createContext(-Infinity);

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

/** A short name breaks nowhere, not even at its hyphens. */
const keeps = (code: string) => code.length <= 24 && styles.whole;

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
      return (
        <code className={clsx(styles.code, keeps(s.text))} {...codeInFull(s.text)}>
          {codeName(s.text)}
        </code>
      );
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
    case "mention":
      return <span className={styles.mention}>@{s.text}</span>;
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
      next?.type === "text" && (span.type === "task" || span.type === "message") && /^[.,;:!?)]+/.exec(next.text);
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

function BlockView({ block: b, inItem }: { block: Block; inItem?: boolean }) {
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
    case "table":
      return (
        <div className={styles.table}>
          <table>
            <thead>
              <tr>
                {b.header.map((cell, i) => (
                  // oxlint-disable-next-line react/no-array-index-key -- columns have no identity but their place
                  <th key={i} style={{ textAlign: b.align[i] ?? undefined }}>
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
                    <td key={i} style={{ textAlign: b.align[i] ?? undefined }}>
                      <Told text={cell} whole />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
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
  const blocks = useMemo(() => blocksOf(inOneVoice(text)), [text]);
  const [first] = blocks;
  if (!first) return null;
  if (blocks.length === 1 && first.type === "line") return <Text text={inOneVoice(text.trim())} />;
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
  const { all, start } = useMemo(() => {
    const blocks = blocksOf(inOneVoice(text));
    const all = own ? blocks : shaped(blocks, text.length);
    return { all, start: folded(all) };
  }, [text, own]);
  return (
    <div className={styles.blocks}>
      <Blocks blocks={start && !open ? start : all} />
      {start && (
        <button type="button" className={styles.unfold} aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon name={open ? "chevron-up" : "chevron-down"} size={14} />
          {open ? tx("Show less") : tx("Show more")}
        </button>
      )}
    </div>
  );
}
