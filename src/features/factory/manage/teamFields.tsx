/** The rows of facts on Team and delegation: a value, or the field it becomes in the same place. */
import clsx from "clsx";
import { useId, useState, type ClipboardEvent, type ReactNode } from "react";
import { tx as translate, useI18n, useTx } from "@/platform/i18n";
import type { Delegation, FactoryBranches, FactoryKind, FactorySnapshot } from "@/platform/ipc";
import { EditableCombo, Input, Select, type SelectOption } from "@/ui";
import { useBranches } from "../shared/branches";
import { now } from "../shared/format";
import { kindOptions, useKinds } from "../shared/kinds";
import { TaskRef } from "../shared/ui";
import { dateOf } from "./limits";
import { keyTip } from "./rowKeys";
import type { DraftField, ListField, ReadDraft, TeamDraft } from "./teamDraft";
import styles from "./TeamPage.module.css";

/** What the page is being changed to; `null` everywhere while it only shows. */
export interface Editing {
  draft: TeamDraft;
  read: ReadDraft;
  set: (over: Partial<TeamDraft>) => void;
  choose: (over: Partial<Delegation>) => void;
}

/** Tasks by their names, with a space between them. */
export const Tasks = ({ ids }: { ids: readonly number[] }) =>
  ids.map((id, i) => (
    <span key={id}>
      {i > 0 && " "}
      <TaskRef id={id} />
    </span>
  ));

const wrongId = (id: string) => `${id}-wrong`;

interface FactProps {
  name: string;
  /** Of the field the name belongs to. */
  id?: string;
  wrong?: string;
  /** What saving the field does, under it. */
  does?: string | null;
  children: ReactNode;
}

function Fact({ name, id, wrong, does, children }: FactProps) {
  return (
    <div className={styles.fact}>
      <dt>{id ? <label htmlFor={id}>{name}</label> : name}</dt>
      <dd>{children}</dd>
      {id && wrong && (
        <dd className={styles.wrong}>
          <span id={wrongId(id)} role="alert">
            {wrong}
          </span>
        </dd>
      )}
      {does && (
        <dd className={styles.does}>
          <span role="status">{does}</span>
        </dd>
      )}
    </div>
  );
}

/** Says the rest of a value; it gives way before the value does. */
function Note({ mono, warn, children }: { mono?: boolean; warn?: boolean; children: string }) {
  return (
    <span
      className={clsx(styles.note, mono && styles.mono, warn && styles.warn)}
      {...(mono && { tabIndex: 0, ...keyTip(children) })}
    >
      {children}
    </span>
  );
}

/** Patterns as they are written, each as code. */
const patternsOf = (patterns: readonly string[]): ReactNode =>
  patterns.map((p, i) => (
    <span key={p}>
      {i > 0 && ", "}
      <code>{p}</code>
    </span>
  ));

interface TextFactProps {
  name: string;
  /** What can be wrong with it, where anything can. */
  field?: DraftField;
  /** What it shows while it is no field. */
  shown: ReactNode;
  text: string;
  onText: (text: string) => void;
  edit: Editing | null;
  mono?: boolean;
  onPaste?: (e: ClipboardEvent<HTMLInputElement>) => void;
  note?: string;
  /** Stands in the empty field, translated. */
  placeholder?: string;
}

export function TextFact(props: TextFactProps) {
  const { name, field, shown, text, onText, edit, mono, onPaste, note, placeholder } = props;
  const id = useId();
  const wrong = field && edit?.read.errors[field];
  return (
    <Fact name={name} id={edit ? id : undefined} wrong={wrong}>
      {edit ? (
        <Input
          placeholder={placeholder}
          id={id}
          className={clsx(styles.text, mono && styles.mono)}
          mono={mono}
          spellCheck={mono ? false : undefined}
          value={text}
          invalid={!!wrong}
          aria-invalid={!!wrong}
          aria-describedby={wrong ? wrongId(id) : undefined}
          onPaste={onPaste}
          onChange={(e) => onText(e.target.value)}
        />
      ) : (
        <span className={styles.value}>{shown}</span>
      )}
      {note && <Note>{note}</Note>}
    </Fact>
  );
}

interface ListFactProps {
  name: string;
  field: ListField;
  patterns: readonly string[];
  /** Stands where there is no pattern. */
  none: string;
  edit: Editing | null;
  note?: string;
}

/** A list of patterns in one line, with commas. */
export function ListFact({ name, field, patterns, none, edit, note }: ListFactProps) {
  const text = edit?.draft.lists[field] ?? "";
  const onText = (to: string) => edit?.set({ lists: { ...edit.draft.lists, [field]: to } });
  // A field of one line drops line breaks and would join what stood on two lines.
  const onPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData("text").trim();
    if (!/[\r\n]/.test(pasted)) return;
    e.preventDefault();
    const { selectionStart, selectionEnd } = e.currentTarget;
    const lines = pasted.split(/\s*[\r\n]+\s*/).join(", ");
    onText(text.slice(0, selectionStart ?? text.length) + lines + text.slice(selectionEnd ?? text.length));
  };
  return (
    <TextFact
      name={name}
      field={field}
      shown={patterns.length > 0 ? patternsOf(patterns) : <span className={styles.muted}>{none}</span>}
      text={text}
      onText={onText}
      edit={edit}
      mono
      onPaste={onPaste}
      note={note}
    />
  );
}

export interface Choice<V extends string> {
  value: V;
  /** Already translated, as the note is. */
  name: string;
  note?: string;
  mono?: boolean;
}

interface PickFactProps<V extends string> {
  name: string;
  value: V;
  choices: readonly Choice<V>[];
  edit: Editing | null;
  onPick: (value: V) => void;
  children?: ReactNode;
}

export function PickFact<V extends string>({ name, value, choices, edit, onPick, children }: PickFactProps<V>) {
  const id = useId();
  const picked = choices.find((c) => c.value === value);
  const options: SelectOption<V>[] = choices.map((c) => ({ value: c.value, label: c.name, verbatim: true }));
  return (
    <Fact name={name} id={edit ? id : undefined}>
      {edit ? (
        <Select id={id} className={styles.pick} aria-label={name} value={value} options={options} onChange={onPick} />
      ) : (
        <span className={clsx(styles.value, styles.picked)}>{picked?.name ?? value}</span>
      )}
      {children}
      {picked?.note && <Note mono={picked.mono}>{picked.note}</Note>}
    </Fact>
  );
}

// The kind of software

/** Whose rules the members get, by the kind; one the project describes goes by its name. */
const RULES_OF: Record<string, string> = {
  web: "When you save: members get the rules of a web app at their next turn.",
  service: "When you save: members get the rules of a service at their next turn.",
  library: "When you save: members get the rules of a library or command line tool at their next turn.",
  game: "When you save: members get the rules of a game at their next turn.",
};

/** What saving `to` does. Play tests stay what they are between kinds that both have them. */
function kindDoes(to: FactoryKind, open: number): string {
  const rules = RULES_OF[to.id];
  const again = to.prover === "play" ? 0 : open;
  return [
    rules ? translate(rules) : translate`When you save: members get the rules of “${to.title}” at their next turn.`,
    again === 1 && translate("1 play test still open is asked for again."),
    again > 1 && translate`${again} play tests still open are asked for again.`,
    translate("Finished work and its proofs stay."),
  ]
    .filter(Boolean)
    .join(" ");
}

/** What decided the kind; a factory from before does not know. */
function KindFrom({ kind, kindFrom: from }: Pick<FactorySnapshot, "kind" | "kindFrom">) {
  const tx = useTx();
  if (!from) return null;
  if (from.type === "person") return <Note>{tx("you chose it")}</Note>;
  return (
    <span className={styles.note}>
      {tx`read as ${tx(kind.title)} from`}{" "}
      <code tabIndex={0} {...keyTip(from.path)}>
        {from.path}
      </code>
    </span>
  );
}

function KindField({ id, factory, edit }: { id: string; factory: FactorySnapshot; edit: Editing }) {
  const tx = useTx();
  const offered = useKinds();
  const { kind: has } = factory;
  const kinds = offered.some((k) => k.id === has.id) ? offered : [has, ...offered];
  const to = kinds.find((k) => k.id === edit.draft.kind);
  return (
    <Fact name={tx("Kind")} id={id} does={to && to.id !== has.id ? kindDoes(to, factory.openPlayTests ?? 0) : null}>
      <Select
        id={id}
        className={styles.kind}
        aria-label="Kind"
        value={edit.draft.kind}
        options={kindOptions(kinds)}
        onChange={(kind) => edit.set({ kind })}
      />
      <KindFrom {...factory} />
    </Fact>
  );
}

export function KindFact({ factory, edit }: { factory: FactorySnapshot; edit: Editing | null }) {
  const tx = useTx();
  const id = useId();
  if (edit) return <KindField id={id} factory={factory} edit={edit} />;
  return (
    <Fact name={tx("Kind")}>
      <span className={clsx(styles.value, styles.kindShown)}>{tx(factory.kind.title)}</span>
      <KindFrom {...factory} />
    </Fact>
  );
}

// The branch the work starts from

/** Each once, the main one and the one the person is on first. */
function branchOptions({ main, here, others }: FactoryBranches): SelectOption[] {
  const named = (value: string, detail?: string): SelectOption => ({ value, label: value, verbatim: true, detail });
  return [
    ...(main ? [named(main, "the main branch")] : []),
    ...(here && here !== main ? [named(here, "you are on it")] : []),
    ...others.filter((b) => b !== main && b !== here).map((b) => named(b)),
  ];
}

/** What saving `to` does to new work, and to what is under way. */
function branchDoes(from: string, to: string, found: FactoryBranches | null): string {
  const [fresh, own] = [found?.untouched.length ?? 0, found?.underWay.length ?? 0];
  return [
    translate`New work starts from ${to} and lands there.`,
    fresh === 1 && translate("1 task with nothing of its own starts over from it."),
    fresh > 1 && translate`${fresh} tasks with nothing of their own start over from it.`,
    own === 1 && translate`1 task under way finishes on ${from}.`,
    own > 1 && translate`${own} tasks under way finish on ${from}.`,
  ]
    .filter(Boolean)
    .join(" ");
}

/** The field keeps Enter to itself, which saves the page in every other one. */
const saveFrom = (id: string) =>
  document.getElementById(id)?.closest("[data-page]")?.querySelector<HTMLElement>("[data-save]")?.click();

interface BranchFactProps {
  /** The one the factory has. */
  branch: string;
  landing: Delegation["landing"];
  edit: Editing | null;
}

function BranchField({ id, branch, landing, edit }: BranchFactProps & { id: string; edit: Editing }) {
  const tx = useTx();
  const found = useBranches();
  const to = edit.draft.branch.trim();
  const wrong = edit.read.errors.branch;
  const asPull = landing?.type === "pullRequest";
  const does = asPull
    ? tx("Work for a pull request still starts from the branch the project's workflow names.")
    : branchDoes(branch, to, found);
  const isChanged = to !== "" && to !== branch;
  return (
    <Fact name={tx("Works from")} id={id} wrong={wrong} does={isChanged ? does : null}>
      <EditableCombo
        id={id}
        className={styles.branch}
        aria-label={tx("Works from")}
        liveEdit
        value={edit.draft.branch}
        options={found ? branchOptions(found) : []}
        invalid={!!wrong}
        onChange={(to) => edit.set({ branch: to })}
        onEnter={() => saveFrom(id)}
      />
      {!isChanged && !asPull && <Note>{tx("work starts there and lands there")}</Note>}
    </Fact>
  );
}

export function BranchFact({ branch, landing, edit }: BranchFactProps) {
  const tx = useTx();
  const id = useId();
  if (edit) return <BranchField id={id} branch={branch} landing={landing} edit={edit} />;
  return (
    <Fact name={tx("Works from")}>
      <span className={clsx(styles.value, styles.mono, styles.branchShown)}>{branch}</span>
      {landing?.type !== "pullRequest" && <Note>{tx("work starts there and lands there")}</Note>}
    </Fact>
  );
}

// The review date

/** "8 January", with the year when it is another one. */
function longDay(ms: number): string {
  const { locale } = useI18n.getState();
  const sameYear = new Date(ms).getFullYear() === new Date(now()).getFullYear();
  return new Intl.DateTimeFormat(locale === "en" ? "en-GB" : locale, {
    day: "numeric",
    month: "long",
    ...(sameYear ? {} : { year: "numeric" }),
  }).format(ms);
}

const OTHER = "other";

/** Days from today, and months, that a review is usually put off by. */
const AHEAD = [
  [7, 0],
  [14, 0],
  [0, 1],
  [0, 3],
] as const;

function daysAhead(): string[] {
  const today = new Date(now());
  return AHEAD.map(([days, months]) => {
    const last = new Date(today.getFullYear(), today.getMonth() + months + 1, 0).getDate();
    const date = Math.min(today.getDate(), last) + days;
    return dateOf(new Date(today.getFullYear(), today.getMonth() + months, date).getTime());
  });
}

const tomorrow = () => {
  const today = new Date(now());
  return dateOf(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1).getTime());
};

/** A few days to choose from, and any other one in a field of dates. */
function ReviewField({ id, had, edit }: { id: string; had: number | null; edit: Editing }) {
  const tx = useTx();
  const [other, setOther] = useState(false);
  const { review } = edit.draft;
  const wrong = !!edit.read.errors.review;
  const onDay = (to: string) => edit.set({ review: to });
  if (other)
    return (
      <Input
        id={id}
        type="date"
        autoFocus
        className={styles.day}
        min={tomorrow()}
        value={review}
        invalid={wrong}
        aria-invalid={wrong}
        aria-describedby={wrong ? wrongId(id) : undefined}
        onChange={(e) => onDay(e.target.value)}
      />
    );
  const days = [...new Set([...(had === null ? [] : [dateOf(had)]), ...daysAhead()])].sort();
  return (
    <Select
      id={id}
      className={styles.day}
      aria-label={tx("Review date")}
      value={review}
      options={[
        ...days.map((d) => ({ value: d, label: longDay(new Date(`${d}T09:00`).getTime()), verbatim: true })),
        { value: "", label: "No date" },
        { value: OTHER, label: "Other Day…" },
      ]}
      onChange={(to) => (to === OTHER ? setOther(true) : onDay(to))}
    />
  );
}

export function ReviewFact({ reviewMs, edit }: { reviewMs: number | null; edit: Editing | null }) {
  const tx = useTx();
  const id = useId();
  const has = edit ? edit.draft.review !== "" : reviewMs !== null;
  const over = !edit && reviewMs !== null && reviewMs <= now();
  return (
    <Fact name={tx("Review date")} id={edit ? id : undefined} wrong={edit?.read.errors.review}>
      {edit ? (
        <ReviewField id={id} had={reviewMs} edit={edit} />
      ) : (
        <span className={styles.value}>{reviewMs === null ? tx("No date") : longDay(reviewMs)}</span>
      )}
      {has && (
        <Note warn={over}>
          {over ? tx("nothing new starts until you renew it") : tx("then nothing new starts until you renew it")}
        </Note>
      )}
    </Fact>
  );
}
