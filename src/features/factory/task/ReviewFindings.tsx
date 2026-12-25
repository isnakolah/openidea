/** The comments before they are sent: kept or not, their tag and words, the person's own, and the vote they go with. */
import clsx from "clsx";
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { executeAction } from "@/platform/actions";
import { t, useTx } from "@/platform/i18n";
import type { PullRequestReview, ReviewFinding, ReviewTag } from "@/platform/ipc";
import { hasPrimaryModifier } from "@/platform/keymap";
import { Button, Checkbox, Icon, Input, Menu, Spinner, tooltipAttrs } from "@/ui";
import { FileLabel } from "../shared/FileLabel";
import { clock } from "../shared/format";
import { MessageText, WrittenText } from "../shared/MessageText";
import { useGrow } from "../shared/useGrow";
import { act, dropDraft, setDraft, useFactory } from "../store";
import { isDraft, lostFocus, placeIn, TAGS, voteLabel, VOTES } from "./review";
import styles from "./ReviewPage.module.css";

/** Opens the pull request's own diff in the IDE; `line` counts from 1. */
export const openInDiff = (pr: number, path: string, line: number | null) =>
  void executeAction("azureDevOps.pullRequest.openDiff", { pr, path, line });

const ORDER: readonly ReviewTag[] = ["mustFix", "suggestion", "question"];

/** Saves words that are still being written; whether that worked. */
type Save = () => Promise<boolean>;
/** The boxes that are open in the list: Send takes along what is written in them. */
const Unsaved = createContext(new Set<{ save: Save }>());

/** Where the person's own comment is kept until it is saved: it is still there after a look at the board. */
const ownPlace = (task: number) => `review:${task}:own`;
/** Other words for a finding, as long as they are not saved. */
const changePlace = (task: number, finding: string) => `review:${task}:change:${finding}`;

export function ReviewFindings({ task, review }: { task: number; review: PullRequestReview }) {
  const tx = useTx();
  const own = useFactory((s) => s.drafts[ownPlace(task)] ?? "");
  const [writing, setWriting] = useState<"no" | "kept" | "opened">(own ? "kept" : "no");
  const [unsaved] = useState(() => new Set<{ save: Save }>());
  const asked = useRef(false);
  const title = useId();
  const draft = isDraft(review);
  const open = draft && writing !== "no";
  const add = useFocusBack<HTMLButtonElement>(open);
  const sent = review.findings.filter((f) => f.thread !== null).length;
  const waiting = review.findings.filter((f) => f.thread === null);
  const kept = waiting.filter((f) => f.keep).length;
  // What was sent is a thread below; the list keeps what was not.
  const shown = review.stage === "sent" ? waiting : review.findings;
  const count =
    review.stage === "sent"
      ? waiting.length
        ? tx`${sent} sent, ${waiting.length} kept back`
        : tx`${sent} sent`
      : review.findings.length
        ? tx`${waiting.length} drafted, ${kept} to send`
        : null;
  const send = async () => {
    if (asked.current) return;
    asked.current = true;
    try {
      // oxlint-disable-next-line no-await-in-loop -- the first that can't be saved stops it, its words stay on the page
      for (const { save } of [...unsaved]) if (!(await save())) return;
      await act({ type: "sendReview", task });
    } finally {
      asked.current = false;
    }
  };
  if (!draft && review.stage !== "sending" && review.stage !== "sent" && !shown.length) return null;
  return (
    <Unsaved.Provider value={unsaved}>
      <section className={styles.section} aria-labelledby={title}>
        <header>
          <h2 id={title}>{tx("Comments from the pre-review")}</h2>
          {count && <small>{count}</small>}
          <span className={styles.grow} />
          {draft && !open && (
            <Button ref={add} size="small" variant="ghost" icon="comment-add" onClick={() => setWriting("opened")}>
              {own.trim() ? tx("Finish Your Comment") : tx("Write a Comment")}
            </Button>
          )}
        </header>
        <div className={styles.box}>
          {shown.length > 0 && (
            <ul>
              {shown.map((f) => (
                <Finding key={f.id} task={task} pr={review.id} finding={f} draft={draft} />
              ))}
            </ul>
          )}
          {!shown.length && !open && review.stage !== "sent" && (
            <p className={styles.none}>
              {review.stage === "reading" ? tx("Nothing is drafted yet.") : tx("No comments. You can still vote.")}
            </p>
          )}
          {open && <OwnComment task={task} land={writing === "opened"} onClose={() => setWriting("no")} />}
          <Foot
            task={task}
            review={review}
            kept={kept}
            writing={open && own.trim() !== ""}
            onSend={() => void send()}
          />
        </div>
      </section>
    </Unsaved.Provider>
  );
}

/** The button that opened a box has the focus again once the box is closed, unless something else took it. */
function useFocusBack<T extends HTMLElement>(open: boolean) {
  const opener = useRef<T>(null);
  const was = useRef(open);
  useEffect(() => {
    if (was.current && !open && lostFocus(opener.current)) opener.current?.focus();
    was.current = open;
  }, [open]);
  return opener;
}

interface FindingProps {
  task: number;
  pr: number;
  finding: ReviewFinding;
  draft: boolean;
}

function Finding({ task, pr, finding: f, draft }: FindingProps) {
  const tx = useTx();
  const [editing, setEditing] = useState(false);
  const change = useFocusBack<HTMLButtonElement>(editing);
  const editable = draft && f.thread === null;
  const line = f.line === null ? null : f.line + 1;
  const { path } = f;
  const edit = (to: Partial<{ keep: boolean; text: string; tag: ReviewTag }>) =>
    act({ type: "editFinding", task, finding: f.id, change: { keep: null, text: null, tag: null, ...to } });
  const at = changePlace(task, f.id);
  const typed = useFactory((s) => s.drafts[at] ?? f.text);
  const stop = () => setEditing(false);
  return (
    <li className={clsx(styles.finding, !f.keep && f.thread === null && styles.out)} data-finding={f.id}>
      {editable ? (
        <span className={styles.pick} {...tooltipAttrs(f.keep ? tx("Do not send this one") : tx("Send this one"))}>
          <Checkbox checked={f.keep} onChange={(keep) => void edit({ keep })} aria-label={tx`Send “${f.text}”`} />
        </span>
      ) : (
        <span
          className={styles.pick}
          role="img"
          aria-label={f.thread === null ? tx("Not sent") : t("factory.sent")}
          data-sent={f.thread !== null || undefined}
        >
          <Icon name={f.thread === null ? "minus" : "check"} size={14} />
        </span>
      )}
      <div className={styles.what}>
        <div className={styles.row}>
          <TagOf tag={f.tag} onPick={editable ? (tag) => void edit({ tag }) : undefined} />
          {path !== null && (
            <FileLabel
              path={path}
              line={line}
              onOpen={() => openInDiff(pr, path, line)}
              title={tx("Open the line in the diff viewer")}
            />
          )}
          {f.own && <small>{tx("Yours")}</small>}
          {f.edited && <small>{tx("Changed by you")}</small>}
          <span className={styles.grow} />
          {editable && !editing && (
            <Button ref={change} size="small" variant="ghost" onClick={() => setEditing(true)}>
              {typed === f.text ? tx("Change") : tx("Finish Your Change")}
            </Button>
          )}
        </div>
        {editing && editable ? (
          <ChangeWords
            finding={f}
            text={typed}
            onChange={(text) => setDraft(at, text)}
            onClose={stop}
            onSave={async (text) => {
              const taken = text === f.text || !!(await edit({ text }));
              if (taken) dropDraft(at);
              return taken;
            }}
          />
        ) : (
          <div className={styles.text}>
            <WrittenText text={f.text} />
          </div>
        )}
      </div>
    </li>
  );
}

function TagOf({ tag, onPick }: { tag: ReviewTag; onPick?: (tag: ReviewTag) => void }) {
  const tx = useTx();
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const { label, tone } = TAGS[tag];
  if (!onPick)
    return (
      <span className={clsx(styles.toned, styles.tag)} data-tone={tone}>
        {tx(label)}
      </span>
    );
  return (
    <>
      <button
        ref={anchor}
        type="button"
        className={clsx(styles.toned, styles.tag)}
        data-tone={tone}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        {...tooltipAttrs(tx("Change how much it matters"))}
      >
        {tx(label)}
      </button>
      <Menu
        open={open}
        onClose={() => setOpen(false)}
        anchor={anchor}
        aria-label={tx("How much it matters")}
        items={ORDER.map((t) => ({ label: TAGS[t].label, checked: t === tag, run: () => onPick(t) }))}
      />
    </>
  );
}

interface WordsProps {
  label: string;
  text: string;
  /** Its field takes the keyboard. */
  land: boolean;
  onChange: (text: string) => void;
  /** Whether it was taken; the box closes then. */
  onSave: (text: string) => Promise<boolean>;
  onDone: () => void;
  /** Closes it; what is written waits until it is opened again. */
  onLeave: () => void;
  /** Whether nothing written is something to save; else the box asks for words. */
  mayBeEmpty?: boolean;
  before?: ReactNode;
  after?: ReactNode;
}

/** The box of a comment: ⌘Enter saves and Escape leaves it, from each of its fields. */
function Words({ label, text, land, onChange, onSave, onDone, onLeave, mayBeEmpty, before, after }: WordsProps) {
  const tx = useTx();
  const field = useRef<HTMLTextAreaElement>(null);
  const [saving, setSaving] = useState(false);
  const unsaved = useContext(Unsaved);
  useEffect(() => {
    const el = field.current;
    if (!land || !el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [land]);
  const save = async () => {
    const said = text.trim();
    if (saving) return false;
    if (!said) {
      if (mayBeEmpty) onDone();
      else field.current?.focus();
      return !!mayBeEmpty;
    }
    setSaving(true);
    const taken = await onSave(said);
    setSaving(false);
    if (taken) onDone();
    return taken;
  };
  useEffect(() => {
    const entry = { save };
    unsaved.add(entry);
    return () => void unsaved.delete(entry);
  });
  useGrow(field, text);
  const onKeyDown = (e: KeyboardEvent<HTMLFormElement>) => {
    // The keys of a menu opened from here come by as well.
    if (e.nativeEvent.isComposing || e.defaultPrevented || !e.currentTarget.contains(e.target as Node)) return;
    if (e.key === "Enter" && hasPrimaryModifier(e)) {
      e.preventDefault();
      if (text.trim()) void save();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onLeave();
    }
  };
  return (
    <form
      className={styles.words}
      aria-label={label}
      onKeyDown={onKeyDown}
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        if (text.trim()) void save();
        else field.current?.focus();
      }}
    >
      {before}
      <textarea ref={field} rows={3} value={text} aria-label={label} onChange={(e) => onChange(e.target.value)} />
      {after}
      <div>
        <Button size="small" variant="primary" type="submit" disabled={saving || !text.trim()}>
          {tx("Save")}
        </Button>
        <Button size="small" onClick={onLeave}>
          {tx("Cancel")}
        </Button>
      </div>
    </form>
  );
}

function ChangeWords({
  finding,
  text,
  onChange,
  onSave,
  onClose,
}: {
  finding: ReviewFinding;
  text: string;
  onChange: (text: string) => void;
  onSave: (text: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const tx = useTx();
  return (
    <Words
      label={tx("Comment")}
      text={text}
      land
      onChange={onChange}
      onSave={onSave}
      onDone={onClose}
      onLeave={onClose}
      after={
        finding.why && (
          <div className={styles.why}>
            <b>{tx("Why it matters")}</b> <MessageText text={finding.why} />
          </div>
        )
      }
    />
  );
}

function OwnComment({ task, land, onClose }: { task: number; land: boolean; onClose: () => void }) {
  const tx = useTx();
  const at = ownPlace(task);
  const text = useFactory((s) => s.drafts[at] ?? "");
  const place = useFactory((s) => s.drafts[`${at}:place`] ?? "");
  const [tag, setTag] = useState<ReviewTag>("suggestion");
  const done = () => {
    setDraft(at, "");
    setDraft(`${at}:place`, "");
    onClose();
  };
  return (
    <div className={styles.own}>
      <Words
        label={tx("Your comment")}
        text={text}
        land={land}
        mayBeEmpty
        onChange={(next) => setDraft(at, next)}
        onDone={done}
        onLeave={onClose}
        onSave={async (said) => {
          const finding = { ...placeIn(place), text: said, tag, why: null };
          return !!(await act({ type: "addFinding", task, finding }));
        }}
        before={
          <div className={styles.row}>
            <TagOf tag={tag} onPick={setTag} />
            <Input
              mono
              value={place}
              aria-label={tx("File and line")}
              placeholder={tx("File and line, such as src/Menu.cs:41. Empty for the whole pull request")}
              onChange={(e) => setDraft(`${at}:place`, e.target.value)}
            />
          </div>
        }
      />
    </div>
  );
}

/** After Send the keyboard is with the line that says so, or with Send again when it did not work. */
function useLanding(stage: PullRequestReview["stage"]) {
  const line = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const was = useRef(stage);
  useEffect(() => {
    const before = was.current;
    was.current = stage;
    if (before === stage) return;
    const next = stage === "sent" ? line.current : before === "sending" ? button.current : null;
    if (lostFocus(next)) next?.focus();
  }, [stage]);
  return { line, button };
}

/** What Send does, or when it was done. */
function Foot({
  task,
  review,
  kept,
  writing,
  onSend,
}: {
  task: number;
  review: PullRequestReview;
  kept: number;
  /** A comment of the person's own is being written: it is sent as well. */
  writing: boolean;
  onSend: () => void;
}) {
  const tx = useTx();
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const { line, button } = useLanding(review.stage);
  if (review.stage === "sent") {
    const at = review.sentMs === null ? "" : clock(review.sentMs);
    const vote = tx(voteLabel(review.sentVote ?? review.vote));
    return (
      <div ref={line} className={styles.done} role="status" tabIndex={-1}>
        <Icon name="check" size={14} />
        {tx`Sent to Azure DevOps at ${at}. You voted ${vote}.`}
      </div>
    );
  }
  if (review.state !== "open") return null;
  const sending = review.stage === "sending";
  // The two contradict each other; the person may still mean it.
  const doubt =
    review.vote === "approve" && review.findings.some((f) => f.keep && f.thread === null && f.tag === "mustFix");
  const count = kept + (writing ? 1 : 0);
  return (
    <footer className={styles.send}>
      <p data-doubt={doubt || undefined}>
        {doubt
          ? tx("A must fix is among them. Approve anyway?")
          : writing
            ? tx("Sends the comment you are writing too")
            : tx`Posts to pull request ${review.id} in Azure DevOps, as you`}
      </p>
      <Button
        ref={anchor}
        size="small"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={tx`Your vote: ${tx(voteLabel(review.vote))}`}
        className={clsx(doubt && styles.doubt)}
        disabled={sending}
        onClick={() => setOpen(!open)}
      >
        <span>{tx(voteLabel(review.vote))}</span>
        <Icon name="chevron-down" size={12} />
      </Button>
      <Menu
        open={open}
        onClose={() => setOpen(false)}
        anchor={anchor}
        placement="top-end"
        aria-label={tx("Your vote")}
        items={VOTES.map(({ vote, label }) => ({
          label,
          checked: vote === review.vote,
          run: () => void act({ type: "setReviewVote", task, vote }),
        }))}
      />
      <Button ref={button} size="small" variant="primary" disabled={sending || review.commit === null} onClick={onSend}>
        {sending && <Spinner size={12} />}
        {count === 0 ? tx("Send Vote") : count === 1 ? tx("Send 1 Comment") : tx`Send ${count} Comments`}
      </Button>
    </footer>
  );
}
