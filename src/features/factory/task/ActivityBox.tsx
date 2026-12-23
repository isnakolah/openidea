/** The box under a task's activity: to the team, to its Jira ticket or to its pull request. */
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
  type RefObject,
} from "react";
import { toBase64 } from "@/platform/base64";
import { useTx } from "@/platform/i18n";
import type { FactorySnapshot, Member, Proof, Role, TaskDetail } from "@/platform/ipc";
import { IconButton, tooltipAttrs } from "@/ui";
import { isFixed } from "../board/model";
import { recorded } from "../shared/attachments";
import { isChecked, refOf } from "../shared/comments";
import { calledIn, mentionsOf } from "../shared/mentions";
import { uncover } from "../shared/reveal";
import { RoleFace } from "../shared/RoleFace";
import { useAddedFiles, useImprove, Where, WriteBox } from "../shared/WriteBox";
import { act, refused, setDraft, useFactory } from "../store";
import styles from "./ActivityBox.module.css";
import {
  boxMounted,
  boxPlace,
  destinationsOf,
  setActivity,
  showEnd,
  useActivity,
  useActivityOf,
  type Destination,
} from "./activityState";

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

function WhereTo({ detail, to, all }: { detail: TaskDetail; to: Destination; all: readonly Destination[] }) {
  const tx = useTx();
  const label = (d: Destination) => (d === "team" ? "" : (refOf(detail, d)?.label ?? ""));
  const short = to === "team" ? tx("Team") : to === "jira" ? label(to) : tx`PR ${label(to)}`;
  const long = (d: Destination) =>
    d === "team" ? tx("The Team, Here") : d === "jira" ? tx`Jira, ${label(d)}` : tx`Pull Request ${label(d)}`;
  return (
    <Where
      to={to}
      all={all.map((id) => ({ id, label: long(id), icon: ICON[id] }))}
      short={short}
      label={tx`Where this comment goes: ${short}`}
      onPick={(next) => setActivity(detail.card.id, { to: next })}
    />
  );
}

// ------------------------------------------------------------------------------------- the box

const pictureOf = async (file: File): Promise<Image> => ({
  name: file.name || null,
  mimeType: file.type,
  data: toBase64(new Uint8Array(await file.arrayBuffer())),
});

/**
 * Whether the factory took it. Words for Jira and the pull request wait as a draft; those for the
 * team are a message, also while a question waits: only its own buttons answer it.
 */
async function send(
  task: number,
  to: Destination,
  text: string,
  added: { files: readonly string[]; images: readonly Image[] },
): Promise<boolean> {
  if (to !== "team") return (await act({ type: "commentWrite", task, source: to, text })) !== null;
  let proof: Proof[];
  try {
    proof = await recorded(added);
  } catch (error) {
    refused("The file could not be added", error);
    return false;
  }
  return (await act({ type: "post", task, text, replyTo: null, proof, pin: null })) !== null;
}

/** Keeps the rows it stood under in view when the box grows, and what has the keyboard free of it. */
function usePage(form: RefObject<HTMLFormElement | null>) {
  useEffect(() => {
    const box = form.current;
    if (!box) return;
    let height = box.offsetHeight;
    const grown = new ResizeObserver(() => {
      const more = box.offsetHeight - height;
      height = box.offsetHeight;
      const page = box.parentElement?.querySelector<HTMLElement>("[data-task-scroll]");
      if (!page || more <= 0) return;
      const left = page.scrollHeight - page.clientHeight - page.scrollTop;
      if (left - more < NEAR_END) page.scrollBy({ top: more, behavior: "instant" });
    });
    grown.observe(box);
    const onFocus = ({ target }: FocusEvent) => {
      // A press goes to what is under the pointer: it must not move away.
      if (!(target instanceof Element) || !target.matches(":focus-visible")) return;
      // The browser scrolls to it after it says so.
      requestAnimationFrame(() => uncover(target));
    };
    document.addEventListener("focusin", onFocus);
    return () => {
      grown.disconnect();
      document.removeEventListener("focusin", onFocus);
    };
  }, [form]);
}

/** So close to its end the page is read from its end. */
const NEAR_END = 24;

export function ActivityBox({ detail, factory }: { detail: TaskDetail; factory: FactorySnapshot }) {
  const tx = useTx();
  const listId = useId();
  const task = detail.card.id;
  const place = boxPlace(task);
  const text = useFactory((s) => s.drafts[place] ?? "");
  const set = useActivityOf(task);
  const destinations = destinationsOf(detail);
  const to = destinations.includes(set.to) ? set.to : "team";
  const form = useRef<HTMLFormElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const toBox = () => field.current?.focus();
  const improving = useImprove(place, [set.own, (own) => setActivity(task, { own })], toBox);
  const { files, chips, add, clear } = useAddedFiles(toBox);
  const [sending, setSending] = useState(false);
  const [images, setImages] = useState<readonly Image[]>([]);
  const [mention, setMention] = useState<{ from: number; query: string } | null>(null);
  const [active, setActive] = useState(0);
  const off = isFixed(factory);
  const found = mention ? mentionable(factory.members, mention.query) : [];
  const team = to === "team";
  const listing = team && found.length > 0;
  const focus = useActivity((s) => (s.focus?.task === task ? s.focus.turn : 0));

  usePage(form);
  useEffect(() => boxMounted(task), [task]);
  useEffect(() => {
    const el = field.current;
    if (!focus || !el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
    el.scrollTop = el.scrollHeight;
    // Taken: a box drawn later does not take the keyboard for it again.
    useActivity.setState((s) => (s.focus?.task === task ? { focus: null } : s));
  }, [focus, task]);

  /** Where the caret goes in words that were put in: at once when they are drawn, before the next key. */
  const caretTo = useRef<number | null>(null);
  useLayoutEffect(() => {
    const at = caretTo.current;
    if (at === null) return;
    caretTo.current = null;
    field.current?.focus();
    field.current?.setSelectionRange(at, at);
  });

  const write = (next: string, caret: number | null) => {
    setDraft(place, next);
    setActive(0);
    setMention(caret === null ? null : mentionAt(next, caret));
  };
  const pick = (member: Member) => {
    if (!mention) return;
    const caret = field.current?.selectionStart ?? text.length;
    const before = `${text.slice(0, mention.from)}@${member.name} `;
    caretTo.current = before.length;
    write(before + text.slice(caret).replace(/^ /, ""), null);
  };
  const startMention = () => {
    const el = field.current;
    if (!el) return;
    el.focus();
    if (mention) return setMention(null);
    const at = el.selectionStart;
    const lead = at === 0 || /\s/.test(text[at - 1]!) ? "@" : " @";
    caretTo.current = at + lead.length;
    write(text.slice(0, at) + lead + text.slice(at), null);
    setMention({ from: at + lead.length - 1, query: "" });
  };

  const added = files.length + images.length;
  const canSend = !sending && !improving.busy && !off && (team ? !!text.trim() || added > 0 : !!text.trim() && !added);
  const submit = async () => {
    if (!canSend) return;
    setSending(true);
    const sent = await send(task, to, text.trim(), { files, images }).catch((e: unknown) => {
      refused("The comment was not sent", e);
      return false;
    });
    setSending(false);
    if (!sent) return;
    setDraft(place, "");
    setActivity(task, { own: null });
    clear();
    setImages([]);
    showEnd(task);
    toBox();
  };

  const onPaste = (e: ClipboardEvent) => {
    const pictures = [...e.clipboardData.files].filter((f) => f.type.startsWith("image/"));
    if (to !== "team" || !pictures.length) return;
    e.preventDefault();
    void Promise.all(pictures.map(pictureOf)).then((more) => setImages((now) => [...now, ...more]));
  };

  /** The keys of the open list of people. */
  const onKeyDown = (e: KeyboardEvent): boolean => {
    if (!listing) return false;
    if (e.key === "ArrowDown" || e.key === "ArrowUp")
      setActive((i) => (i + (e.key === "ArrowDown" ? 1 : -1) + found.length) % found.length);
    else if (e.key === "Enter" || e.key === "Tab") pick(found[Math.min(active, found.length - 1)]!);
    else if (e.key === "Escape") {
      e.stopPropagation();
      setMention(null);
    } else return false;
    e.preventDefault();
    return true;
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
    : improving.busy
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
  const pictures = images.map((image, i) => ({
    key: `image-${i}`,
    name: image.name ?? tx`Picture ${i + 1}`,
    drop: () => setImages((now) => now.filter((other) => other !== image)),
  }));
  return (
    <WriteBox
      ref={form}
      aria-label={tx("Write a Comment")}
      data-activity-box={to}
      fieldRef={field}
      text={text}
      placeholder={placeholder}
      hint={hint}
      area={{
        "aria-autocomplete": "list",
        "aria-controls": listing ? listId : undefined,
        "aria-activedescendant": listing ? `${listId}-${active}` : undefined,
        onChange: (e) => write(e.target.value, e.target.selectionStart),
        onBlur: () => setMention(null),
        onPaste,
        onKeyDown,
      }}
      added={[...chips, ...pictures]}
      onAdd={() => void add()}
      addOff={team ? null : "Files go only to the team"}
      improving={improving}
      // Words for the team alone are read by nobody else.
      improves={destinations.length > 1}
      sending={sending}
      canSend={canSend}
      onSend={() => void submit()}
      over={
        listing && (
          <Mentions id={listId} members={found} all={factory.members} task={task} active={active} onPick={pick} />
        )
      }
      tools={
        <>
          <IconButton
            icon="mention"
            title="Mention Someone"
            disabled={!team}
            aria-expanded={listing}
            aria-haspopup="listbox"
            // The caret stays where the name goes.
            onMouseDown={(e) => e.preventDefault()}
            onClick={startMention}
            {...(team ? {} : tooltipAttrs("Only the team is called with an @"))}
          />
          {destinations.length > 1 && <WhereTo detail={detail} to={to} all={destinations} />}
        </>
      }
    />
  );
}
