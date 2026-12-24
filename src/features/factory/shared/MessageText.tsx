/**
 * What people and agents wrote, in one reading type: a ticket and a comment as their writers set them
 * (`DocText`, `WrittenText`), a message of the team with its shape found (`MessageBody`, `MessageText`).
 */
import clsx from "clsx";
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type RefObject,
} from "react";
import { highlightInto } from "@/editor/lsp/markdown";
import { useTx } from "@/platform/i18n";
import type { JiraAttachment, Member, TaskState } from "@/platform/ipc";
import { openExternalUrl } from "@/platform/openUrl";
import { Icon, selectableText, tooltipAttrs } from "@/ui";
import { useFactory } from "../store";
import { DocTable } from "./DocTable";
import { bytes } from "./format";
import {
  blocksOf,
  firstWords,
  folded,
  plainOf,
  shaped,
  spansOf,
  statusIn,
  writtenBlocksOf,
  writtenSpansOf,
  type Block,
  type Format,
  type Item,
} from "./message-blocks";
import { worded } from "./hostWords";
import { calledIn, memberWord } from "./mentions";
import styles from "./MessageText.module.css";
import { codeName } from "./proof-name";
import type { Span } from "./refs";
import { inOneVoice } from "./voice";
import { codeInFull, inLine, personLabel, refOf, stateWord, TicketRef, useKnowsTicket } from "./ui";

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

/** What is known where a ticket or a comment was written. */
interface Source {
  /** Names of the people by their login. */
  people?: ReadonlyMap<string, string>;
  files?: readonly JiraAttachment[];
  /** Opens a file that is attached there. */
  onFile?: (name: string) => void;
  /** Only its first lines are shown: nothing in them is higher than a line. */
  short?: boolean;
}

/** Set around what a person wrote outside the factory; it is read as it was written. */
const Written = createContext<Source | null>(null);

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

/** Azure DevOps names people by an id, which says nothing to anybody. */
const BY_ID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

/**
 * "@Builder-1" as people say it: "@Builder", or "@Builder 1" when there are more. Somebody outside
 * goes by their name where it is known, else by what was written.
 */
function Mention({ name }: { name: string }) {
  const tx = useTx();
  const members = useMembers();
  const written = useContext(Written);
  const called = () => {
    const person = written?.people?.get(name) ?? (BY_ID.test(name) && tx("somebody"));
    if (person) return person;
    if (name === "You") return tx("You");
    if (members.some((m) => m.name === name)) return calledIn(name, members);
    return written ? name : memberWord(name);
  };
  return <span className={styles.mention}>@{called()}</span>;
}

/** An attached file. Its content stays where the text is. */
function FileChip({ name, href }: { name: string; href?: string }) {
  const tx = useTx();
  const { files, onFile, short } = useContext(Written) ?? {};
  if (short) return name;
  const file = files?.find((f) => f.filename === name);
  const address = href ?? file?.url;
  const here = onFile && (file || !address) ? () => onFile(name) : undefined;
  const open = here ?? (address ? () => void openExternalUrl(address) : undefined);
  const label = (
    <>
      <Icon name="file" size={14} />
      <span className={styles.fileName}>{name}</span>
      {file && <span className={styles.fileSize}>{bytes(file.size)}</span>}
    </>
  );
  if (!open) return <span className={styles.file}>{label}</span>;
  const tip = here && file ? tx("Attached in Jira. Opens here") : tx("Open it where it is attached");
  return (
    <button type="button" className={styles.file} onClick={open} {...tooltipAttrs(tip, undefined, true)}>
      {label}
    </button>
  );
}

const TICKET_PAGE = /\/browse\/([A-Z][A-Z0-9_]+-\d+)\/?$/;

/** A web address; one of a ticket of this project opens the ticket here. */
function Link({ href, text }: { href: string; text: string }) {
  const key = TICKET_PAGE.exec(href)?.[1] ?? "";
  const known = useKnowsTicket(key);
  if (known) return <TicketRef name={key}>{href.endsWith(text) ? undefined : text}</TicketRef>;
  // The window opens web links the way every link in the IDE opens (`installLinkClicks`).
  return (
    <a href={href} {...tooltipAttrs(href, undefined, true)}>
      {text}
    </a>
  );
}

/** A short name breaks nowhere, not even at its hyphens. */
const keeps = (code: string) => code.length <= 24 && styles.whole;

function Code({ text }: { text: string }) {
  return (
    <code className={clsx(styles.code, keeps(text))} {...codeInFull(text)}>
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
      return <Link href={s.href} text={s.text} />;
    case "person":
      return <Person name={s.text} />;
    case "mention":
      return <Mention name={s.text} />;
    case "file":
      return <FileChip name={s.text} href={s.href} />;
    case "task":
    case "ticket":
    case "message":
      return refOf(s);
    default:
      return s.text;
  }
}

const viewOf = (span: Span) => <SpanView span={span} />;

function Words({ spans }: { spans: readonly Span[] }) {
  return inLine(spans, viewOf);
}

function Text({ text }: { text: string }) {
  const written = useContext(Written) !== null;
  const spans = useMemo(() => (written ? writtenSpansOf(text) : spansOf(text)), [text, written]);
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

/** Numbers stand under each other by their stops. */
const markWidth = (list: Extract<Block, { type: "list" }>): CSSProperties | undefined =>
  list.ordered
    ? ({ "--mark": `${String(list.start + list.items.length - 1).length + 1}ch` } as CSSProperties)
    : undefined;

function ListView({ list, at }: { list: Extract<Block, { type: "list" }>; at: string }) {
  const List = list.ordered ? "ol" : "ul";
  return (
    <List className={styles.list} start={list.ordered ? list.start : undefined} style={markWidth(list)}>
      {list.items.map((item, i) => (
        // oxlint-disable-next-line react/no-array-index-key -- items have no identity but their place
        <li key={i} data-mark={list.ordered ? `${list.start + i}.` : "•"}>
          <Marker item={item} />
          <div className={styles.item}>
            <Blocks blocks={item.blocks} at={`${at}.${i}`} inItem />
          </div>
        </li>
      ))}
    </List>
  );
}

function TableView({ table: b, at }: { table: Extract<Block, { type: "table" }>; at: string }) {
  const written = useContext(Written);
  const people = written?.people;
  const own = written !== null;
  const { head, rows, plain, caption } = useMemo(() => {
    const words = (text: string) => plainOf(own ? writtenSpansOf(text) : spansOf(text), people);
    return {
      head: b.header?.map((cell) => <Text text={cell} />) ?? null,
      rows: b.rows.map((row) => row.map((cell) => (own ? <Text text={cell} /> : <Told text={cell} whole />))),
      plain: [...(b.header ? [b.header] : []), ...b.rows].map((row) => row.map(words)),
      caption: b.caption ? words(b.caption) : "",
    };
  }, [b, own, people]);
  return <DocTable id={at} caption={caption} head={head} rows={rows} plain={plain} align={b.align} />;
}

/** Code in the colours of its language; one nobody knows stays plain. */
function CodeBlock({ text, lang }: { text: string; lang?: string }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (ref.current && lang) void highlightInto(ref.current, text, lang);
  }, [text, lang]);
  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- long lines scroll from the keyboard
    <pre tabIndex={0}>
      {/* The colours replace what React put in: other code gets an element of its own. */}
      <code key={`${lang ?? ""}\n${text}`} ref={ref}>
        {text}
      </code>
    </pre>
  );
}

/** Attachments with nothing said between them. */
const filesOnly = (spans: readonly Span[]) =>
  spans.some((s) => s.type === "file") &&
  spans.every((s) => s.type === "file" || (s.type === "text" && /^[\s,;]*$/.test(s.text)));

function WrittenLine({ text }: { text: string }) {
  const spans = useMemo(() => writtenSpansOf(text), [text]);
  if (!filesOnly(spans))
    return (
      <p>
        <Words spans={spans} />
      </p>
    );
  return (
    <div className={styles.files}>
      <Words spans={spans.filter((s) => s.type === "file")} />
    </div>
  );
}

/** The page's own headings are the first and the second level. */
const HEADINGS = ["h3", "h4", "h5", "h6"] as const;

function BlockView({ block: b, at, inItem }: { block: Block; at: string; inItem?: boolean }) {
  const written = useContext(Written) !== null;
  switch (b.type) {
    case "line":
      if (written) return <WrittenLine text={b.text} />;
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
    case "heading": {
      const Heading = HEADINGS[Math.min(b.level, HEADINGS.length) - 1]!;
      return (
        <Heading className={styles.heading}>
          <Text text={b.text} />
        </Heading>
      );
    }
    case "list":
      return <ListView list={b} at={at} />;
    case "table":
      return <TableView table={b} at={at} />;
    case "code":
      return <CodeBlock text={b.text} lang={b.lang} />;
    case "quote":
      return (
        <blockquote>
          <Blocks blocks={b.blocks} at={at} />
          {b.by && (
            <footer>
              <Text text={b.by} />
            </footer>
          )}
        </blockquote>
      );
    default:
      return <hr />;
  }
}

/** `at`: the text and the place in it, where a table keeps its widths. */
function Blocks({ blocks, at, inItem }: { blocks: readonly Block[]; at: string; inItem?: boolean }) {
  return blocks.map((b, i) => (
    // oxlint-disable-next-line react/no-array-index-key -- blocks repeat; position in the text is the identity
    <BlockView key={i} block={b} at={`${at}.${i}`} inItem={inItem} />
  ));
}

/** Words of an agent inside something else: one line stays in its sentence, more become blocks. */
export function MessageText({ text }: { text: string }) {
  const voice = useVoice();
  const at = useId();
  const named = useContext(Named);
  const said = voice(text);
  const blocks = useMemo(() => blocksOf(said), [said]);
  const [first] = blocks;
  if (!first) return null;
  if (blocks.length === 1 && first.type === "line") return <Text text={said.trim()} />;
  return (
    <div className={clsx(styles.blocks, named && styles.reading)}>
      <Blocks blocks={blocks} at={at} />
    </div>
  );
}

/** A whole message. What an agent wrote in one breath gets an opening line and paragraphs; a person's words stay as typed. */
export function MessageBody({ text, own }: { text: string; own?: boolean }) {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const at = useId();
  const named = useContext(Named);
  const voice = useVoice();
  // Whom the person addressed is part of what they wrote.
  const said = own ? text : voice(text);
  const { all, start } = useMemo(() => {
    const blocks = blocksOf(said);
    const all = own ? blocks : shaped(blocks, text.length);
    return { all, start: folded(all) };
  }, [said, text, own]);
  return (
    <div className={clsx(styles.blocks, named && styles.reading)}>
      <Blocks blocks={start && !open ? start : all} at={at} />
      {start && (
        <button type="button" className={styles.unfold} aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon name={open ? "chevron-up" : "chevron-down"} size={14} />
          {open ? tx("Show Less") : tx("Show More")}
        </button>
      )}
    </div>
  );
}

interface DocTextProps {
  text: string;
  /** Names of the people by their login: `noor.bakr` → Noor Bakr. */
  people?: ReadonlyMap<string, string>;
  /** What is attached where the text was written, for the sizes. */
  files?: readonly JiraAttachment[];
  onFile?: (name: string) => void;
  /** Of the ticket or the comment. Its tables keep their widths by it while the window is open. */
  id: string;
  /** Only so many lines of the first paragraph. */
  lines?: number;
  /** What the text is written in. */
  format?: Format;
}

const LINE = 20;

/** A ticket or a comment, all of it and as it was written: nothing is reshaped, folded or left out. */
export function DocText({ text, people, files, onFile, id, lines, format = "jira" }: DocTextProps) {
  const blocks = useMemo(() => writtenBlocksOf(text, format), [text, format]);
  const short = lines !== undefined;
  const source = useMemo(() => ({ people, files, onFile, short }), [people, files, onFile, short]);
  return (
    <Written.Provider value={source}>
      {short ? (
        <p className={styles.start} style={{ WebkitLineClamp: lines, maxHeight: lines * LINE }}>
          <Text text={firstWords(blocks)} />
        </p>
      ) : (
        <div className={clsx(styles.blocks, styles.reading, styles.doc, selectableText)}>
          <Blocks blocks={blocks} at={id} />
        </div>
      )}
    </Written.Provider>
  );
}

/** Up to here a text is whole. A longer one shows its first ten lines, so that opening it is worth it. */
const WHOLE = 280;
const FIRST = 10 * LINE;

function useIsLong(words: RefObject<HTMLElement | null>): boolean {
  const [long, setLong] = useState(false);
  useLayoutEffect(() => {
    const el = words.current!;
    const measure = () => setLong(el.scrollHeight > WHOLE);
    measure();
    const seen = new ResizeObserver(measure);
    seen.observe(el);
    return () => seen.disconnect();
  }, [words]);
  return long;
}

/** `DocText` for a place with other texts around it: a long one shows its start until it is opened. */
export function WrittenText({
  text,
  onFile,
  people,
  files,
  id,
  format = "markdown",
}: Pick<DocTextProps, "text" | "onFile" | "people" | "files" | "format"> & { id?: string }) {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const made = useId();
  const blocks = useMemo(() => writtenBlocksOf(text, format), [text, format]);
  const source = useMemo(() => ({ people, files, onFile }), [people, files, onFile]);
  const shown = useRef<HTMLDivElement>(null);
  const words = useRef<HTMLDivElement>(null);
  const long = useIsLong(words);
  const cut = long && !open;
  /** The keyboard went to something under the cut. */
  const onFocus = (e: FocusEvent) => {
    const box = shown.current!;
    if (!cut || e.target.getBoundingClientRect().bottom <= box.getBoundingClientRect().bottom) return;
    box.scrollTop = 0;
    setOpen(true);
  };
  const turn = () => {
    setOpen(!open);
    // The start of a long text can be far above its end.
    if (open) requestAnimationFrame(() => shown.current?.scrollIntoView({ block: "nearest" }));
  };
  return (
    <Written.Provider value={source}>
      <div className={styles.written}>
        <div
          ref={shown}
          className={clsx(cut && styles.cut)}
          style={cut ? { maxHeight: FIRST } : undefined}
          onFocus={onFocus}
        >
          <div ref={words} className={clsx(styles.blocks, styles.reading, styles.doc, selectableText)}>
            <Blocks blocks={blocks} at={id ?? made} />
          </div>
        </div>
        {long && (
          <button type="button" className={clsx(styles.link, styles.all)} aria-expanded={open} onClick={turn}>
            {open ? tx("Show Less") : tx("Show All")}
          </button>
        )}
      </div>
    </Written.Provider>
  );
}
