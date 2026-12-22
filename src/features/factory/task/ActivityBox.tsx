/** The box under a task's activity: to the team, to its Jira ticket or to its pull request. */
import clsx from "clsx";
import { useEffect, useId, useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import { toBase64 } from "@/platform/base64";
import { open as pickFiles } from "@/platform/dialog";
import { useTx } from "@/platform/i18n";
import type { FactorySnapshot, Member, Proof, Role, TaskDetail } from "@/platform/ipc";
import { basename } from "@/platform/project";
import { Icon, IconButton, Menu, tooltipAttrs } from "@/ui";
import { notifications } from "@/workbench/contributions";
import { isFixed, waitingDecisions } from "../board/model";
import { recorded } from "../shared/attachments";
import { isChecked, refOf } from "../shared/comments";
import { answerDecision, ticketIn, wantsTicket } from "../shared/decide";
import { calledIn, mentionsOf } from "../shared/mentions";
import { RoleFace } from "../shared/RoleFace";
import { useSendKey } from "../shared/sendKey";
import { act, loadTask, refused, setDraft, useFactory } from "../store";
import styles from "./ActivityBox.module.css";
import {
  boxMounted,
  boxPlace,
  destinationsOf,
  setActivity,
  useActivity,
  useActivityOf,
  type Destination,
} from "./activityState";
import { improve, MOST_TO_IMPROVE } from "./improve";
import { questionsOf } from "./stream";

interface Image {
  name: string | null;
  mimeType: string;
  data: string;
}

const ICON: Record<Destination, string> = { team: "people", jira: "ticket", pullRequest: "toolwindow-pull-requests" };

const DOES: Record<Role, string> = {
  lead: "plans and decides",
  builder: "builds one task at a time",
  tester: "runs the checks",
  reviewer: "keeps the code simple",
  designer: "draws the screens",
  architect: "reads hard problems",
  specialist: "knows one subject",
};

// ------------------------------------------------------------------------------------- whom to ask

/** The word being typed after an `@`, up to the caret. */
export function mentionAt(text: string, caret: number): { from: number; query: string } | null {
  const m = /(?:^|[\s([{,;:])@([\w-]*)$/.exec(text.slice(0, caret));
  return m ? { from: caret - m[1]!.length - 1, query: m[1]!.toLowerCase() } : null;
}

const spoken = (name: string) => name.toLowerCase().replace(/-/g, " ");

const mentionable = (members: readonly Member[], query: string) =>
  members.filter((m) => m.state !== "gone" && [m.name, m.label].some((n) => spoken(n).includes(spoken(query))));

function Mentions({
  id,
  members,
  all,
  task,
  active,
  onPick,
}: {
  id: string;
  members: readonly Member[];
  all: readonly Member[];
  task: number;
  active: number;
  onPick: (member: Member) => void;
}) {
  const tx = useTx();
  return (
    <div className={styles.mentions} role="listbox" id={id} aria-label={tx("Mention someone")}>
      {members.map((m, i) => (
        <div
          key={m.name}
          id={`${id}-${i}`}
          role="option"
          tabIndex={-1}
          aria-selected={i === active}
          className={styles.option}
          // The caret stays in the box.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onPick(m)}
          onKeyDown={(e) => e.key === "Enter" && onPick(m)}
        >
          <RoleFace role={m.role} />
          <span>{tx(calledIn(m.name, all))}</span>
          <small>{m.task === task && m.state === "working" ? tx("has it in hand") : tx(DOES[m.role])}</small>
        </div>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------------------------- where it goes

function Where({ detail, to, all }: { detail: TaskDetail; to: Destination; all: readonly Destination[] }) {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const task = detail.card.id;
  const label = (d: Destination) => (d === "team" ? "" : (refOf(detail, d)?.label ?? ""));
  const short = to === "team" ? tx("Team") : to === "jira" ? label(to) : tx`PR ${label(to)}`;
  const long = (d: Destination) =>
    d === "team" ? tx("The Team, Here") : d === "jira" ? tx`Jira, ${label(d)}` : tx`Pull Request ${label(d)}`;
  return (
    <>
      <button
        ref={anchor}
        type="button"
        className={styles.where}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={tx`Where this comment goes: ${short}`}
        onClick={() => setOpen(!open)}
        {...tooltipAttrs("Where this comment goes")}
      >
        <Icon name={ICON[to]} size={14} />
        {short}
        <Icon name="chevron-down" size={12} />
      </button>
      <Menu
        open={open}
        onClose={() => setOpen(false)}
        anchor={anchor}
        placement="top-start"
        aria-label={tx("Where this comment goes")}
        items={all.map((d) => ({
          id: d,
          label: long(d),
          verbatim: true,
          icon: ICON[d],
          checked: d === to,
          run: () => setActivity(task, { to: d }),
        }))}
      />
    </>
  );
}

// ------------------------------------------------------------------------------------- the box

const pictureOf = async (file: File): Promise<Image> => ({
  name: file.name || null,
  mimeType: file.type,
  data: toBase64(new Uint8Array(await file.arrayBuffer())),
});

/** Words typed while a question waits: a question of theirs goes to the team, all else is the answer. */
const asksBack = (text: string): boolean => /[?？]["'”’)]*$/.test(text.trim());

/** Whether the factory took it. Words for Jira and the pull request wait as a draft. */
async function send(
  detail: TaskDetail,
  factory: FactorySnapshot,
  to: Destination,
  text: string,
  added: { files: readonly string[]; images: readonly Image[] },
): Promise<boolean> {
  const task = detail.card.id;
  if (to !== "team") {
    if (await act({ type: "commentWrite", task, source: to, text })) return loadTask(task).then(() => true);
    return false;
  }
  const plain = text && !added.files.length && !added.images.length && !mentionsOf(text).length && !asksBack(text);
  const [asked] = waitingDecisions({ decisions: questionsOf(detail, factory.decisions) });
  if (plain && asked) {
    // A plain sentence while a question waits is its answer.
    const ticket = asked.options.some(wantsTicket) ? ticketIn(text) : null;
    const outcome = await answerDecision(asked, ticket ? "link" : "own", ticket ?? text);
    if (outcome !== "stale") return outcome === "done";
  }
  let proof: Proof[];
  try {
    proof = await recorded(added);
  } catch (error) {
    refused("The file could not be added", error);
    return false;
  }
  return (await act({ type: "post", task, text, replyTo: null, proof, pin: null })) !== null;
}

export function ActivityBox({ detail, factory }: { detail: TaskDetail; factory: FactorySnapshot }) {
  const tx = useTx();
  const sends = useSendKey();
  const listId = useId();
  const task = detail.card.id;
  const place = boxPlace(task);
  const text = useFactory((s) => s.drafts[place] ?? "");
  const set = useActivityOf(task);
  const destinations = destinationsOf(detail);
  const to = destinations.includes(set.to) ? set.to : "team";
  const field = useRef<HTMLTextAreaElement>(null);
  const improving = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState<"send" | "improve" | null>(null);
  const [files, setFiles] = useState<readonly string[]>([]);
  const [images, setImages] = useState<readonly Image[]>([]);
  const [mention, setMention] = useState<{ from: number; query: string } | null>(null);
  const [active, setActive] = useState(0);
  const off = isFixed(factory);
  const found = mention ? mentionable(factory.members, mention.query) : [];
  const listing = to === "team" && found.length > 0;
  const focus = useActivity((s) => (s.focus?.task === task ? s.focus.turn : 0));

  useEffect(() => boxMounted(task), [task]);
  useEffect(() => {
    const el = field.current;
    if (!focus || !el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
    // Taken: a box drawn later does not take the keyboard for it again.
    useActivity.setState((s) => (s.focus?.task === task ? { focus: null } : s));
  }, [focus, task]);
  useEffect(() => () => improving.current?.abort(), []);

  const write = (next: string, caret: number | null) => {
    setDraft(place, next);
    setActive(0);
    setMention(caret === null ? null : mentionAt(next, caret));
  };
  const pick = (member: Member) => {
    if (!mention) return;
    const el = field.current;
    const caret = el?.selectionStart ?? text.length;
    const before = `${text.slice(0, mention.from)}@${member.name} `;
    write(before + text.slice(caret).replace(/^ /, ""), null);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(before.length, before.length);
    });
  };
  const startMention = () => {
    const el = field.current;
    if (!el) return;
    el.focus();
    if (mention) return setMention(null);
    const at = el.selectionStart;
    const lead = at === 0 || /\s/.test(text[at - 1]!) ? "@" : " @";
    write(text.slice(0, at) + lead + text.slice(at), null);
    setMention({ from: at + lead.length - 1, query: "" });
    requestAnimationFrame(() => el.setSelectionRange(at + lead.length, at + lead.length));
  };

  const added = files.length + images.length;
  const canSend = !busy && !off && (!!text.trim() || (to === "team" && added > 0)) && (to === "team" || added === 0);
  const submit = async () => {
    if (!canSend) return;
    setBusy("send");
    const sent = await send(detail, factory, to, text.trim(), { files, images }).catch((e: unknown) => {
      refused("The comment was not sent", e);
      return false;
    });
    setBusy(null);
    if (!sent) return;
    setDraft(place, "");
    setActivity(task, { own: null });
    setFiles([]);
    setImages([]);
    field.current?.focus();
  };

  const attach = async () => {
    try {
      const picked = await pickFiles({ multiple: true, title: tx("Add Files") });
      if (picked?.length) setFiles((now) => [...new Set([...now, ...picked])]);
    } catch (e) {
      refused("The files could not be picked", e);
    }
    field.current?.focus();
  };
  const onPaste = (e: ClipboardEvent) => {
    const pictures = [...e.clipboardData.files].filter((f) => f.type.startsWith("image/"));
    if (to !== "team" || !pictures.length) return;
    e.preventDefault();
    void Promise.all(pictures.map(pictureOf)).then((more) => setImages((now) => [...now, ...more]));
  };

  const better = async () => {
    if (busy === "improve") return improving.current?.abort();
    const before = text;
    if (before.length > MOST_TO_IMPROVE)
      return refused("Claude can't improve it", tx("The comment is too long. Improve a part of it."));
    const turn = new AbortController();
    improving.current = turn;
    setBusy("improve");
    try {
      const next = await improve(before, turn.signal);
      if (turn.signal.aborted) return;
      if (next === null) {
        notifications().notify({
          level: "warning",
          title: tx("No agent can improve it now"),
          body: tx("Sign in to Claude under Settings › Agents, then try again."),
          userInitiated: true,
        });
        return;
      }
      setDraft(place, next);
      setActivity(task, { own: before });
    } catch (e) {
      if (!turn.signal.aborted) refused("Claude can't improve it", e);
    } finally {
      if (improving.current === turn) {
        improving.current = null;
        setBusy(null);
        field.current?.focus();
      }
    }
  };
  const putBack = () => {
    if (set.own === null) return;
    setDraft(place, set.own);
    setActivity(task, { own: null });
    field.current?.focus();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (listing && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      setActive((i) => (i + (e.key === "ArrowDown" ? 1 : -1) + found.length) % found.length);
    } else if (listing && (e.key === "Enter" || e.key === "Tab")) {
      e.preventDefault();
      pick(found[Math.min(active, found.length - 1)]!);
    } else if (e.key === "Escape" && (listing || busy === "improve")) {
      e.preventDefault();
      e.stopPropagation();
      if (listing) setMention(null);
      else improving.current?.abort();
    } else if (sends(e)) {
      e.preventDefault();
      void submit();
    }
  };

  const ref = to === "team" ? "" : (refOf(detail, to)?.label ?? "");
  const placeholder =
    to === "team"
      ? tx("Leave a comment, or @ someone on the team")
      : to === "jira"
        ? tx`Comment on ${ref} in Jira`
        : tx`Comment on pull request ${ref}`;
  const checked = isChecked(detail, factory.members);
  const hint = off
    ? tx("The factory can't be reached. Your words stay here")
    : busy === "improve"
      ? tx("Claude is improving it. Escape stops it")
      : to !== "team" && added > 0
        ? tx("Files go only to the team")
        : to === "team"
          ? mentionsOf(text).length
            ? ""
            : tx("No @ goes to the Lead")
          : to === "jira"
            ? checked
              ? tx("Posts in Jira as you, after the team has checked it")
              : tx("Posts in Jira as you, once you confirm it")
            : checked
              ? tx("Posts on the pull request as you, after the team has checked it")
              : tx("Posts on the pull request as you, once you confirm it");
  const chips = [
    ...files.map((path) => ({
      key: path,
      name: basename(path),
      drop: () => setFiles((now) => now.filter((f) => f !== path)),
    })),
    ...images.map((image, i) => ({
      key: `image-${i}`,
      name: image.name ?? tx`Picture ${i + 1}`,
      drop: () => setImages((now) => now.filter((other) => other !== image)),
    })),
  ];
  return (
    <form
      className={styles.box}
      data-activity-box={to}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      {listing && (
        <Mentions id={listId} members={found} all={factory.members} task={task} active={active} onPick={pick} />
      )}
      <textarea
        ref={field}
        rows={1}
        className={clsx(text.length > 150 ? styles.tall : (text.length > 70 || text.includes("\n")) && styles.middle)}
        value={text}
        readOnly={busy === "improve"}
        placeholder={placeholder}
        aria-label={placeholder}
        aria-autocomplete="list"
        aria-controls={listing ? listId : undefined}
        aria-activedescendant={listing ? `${listId}-${active}` : undefined}
        onChange={(e) => write(e.target.value, e.target.selectionStart)}
        onBlur={() => setMention(null)}
        onPaste={onPaste}
        onKeyDown={onKeyDown}
      />
      {chips.length > 0 && (
        <ul className={styles.chips}>
          {chips.map((c) => (
            <li key={c.key}>
              <Icon name="paperclip" size={12} />
              <span>{c.name}</span>
              <IconButton icon="close" size="small" title={tx`Remove ${c.name}`} onClick={c.drop} />
            </li>
          ))}
        </ul>
      )}
      <div className={styles.tools}>
        {to === "team" && (
          <>
            <IconButton icon="plus" title="Add Files" onClick={() => void attach()} />
            <IconButton
              icon="mention"
              title="Mention Someone"
              aria-expanded={listing}
              aria-haspopup="listbox"
              // The caret stays where the name goes.
              onMouseDown={(e) => e.preventDefault()}
              onClick={startMention}
            />
          </>
        )}
        {destinations.length > 1 && <Where detail={detail} to={to} all={destinations} />}
        <span className={styles.hint} role="status">
          {hint}
        </span>
        {set.own !== null && busy !== "improve" && (
          <button type="button" className={styles.undo} onClick={putBack} {...tooltipAttrs("Put your own words back")}>
            {tx("Undo Improve")}
          </button>
        )}
        {destinations.length > 1 && (
          <IconButton
            icon={busy === "improve" ? "stop" : "optimize-prompt"}
            title={busy === "improve" ? "Stop Improving" : "Improve With Claude"}
            disabled={!text.trim() || busy === "send"}
            onClick={() => void better()}
            {...(busy === "improve"
              ? {}
              : tooltipAttrs("Improve With Claude: the same content, clearer. You read it before it goes anywhere"))}
          />
        )}
        <button
          type="submit"
          className={styles.send}
          disabled={!canSend}
          aria-label={tx("Send")}
          {...tooltipAttrs("Send")}
        >
          <Icon name="arrow-up" size={14} />
        </button>
      </div>
    </form>
  );
}
