/**
 * The chat at the bottom of a task's or a ticket's page: to the team, to its Jira ticket or to its
 * pull request. What was asked stands over the box with its answer until it is closed.
 */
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
import type { FactoryReceipt, FactorySnapshot, Member, TaskComment, TaskDetail } from "@/platform/ipc";
import { IconButton, tooltipAttrs } from "@/ui";
import { mo, MotionGroup } from "@/ui/motion";
import { RoleFace } from "@/ui/RoleFace";
import { notifications } from "@/workbench/contributions";
import { isFixed } from "../board/model";
import { factoryClient } from "../client";
import { recorded } from "../shared/attachments";
import { authorOf, postDraft, postNow, refOf } from "../shared/comments";
import { now } from "../shared/format";
import { calledIn, DOES, mentionsOf } from "../shared/mentions";
import { nameOf, taskTitle } from "../shared/names";
import { PausedMark } from "../shared/PausedMark";
import { uncover } from "../shared/reveal";
import { useSendKey } from "../shared/sendKey";
import { ticketOf } from "../shared/ticketSummary";
import { useAddedFiles, useImprove, WordButton, WriteBox } from "../shared/WriteBox";
import { act, loadTask, refused, setDraft, useFactory } from "../store";
import styles from "./ActivityBox.module.css";
import {
  boxMounted,
  boxPlace,
  placesOf,
  rewrite,
  setActivity,
  useActivity,
  useActivityOf,
  type Attached,
  type Destination,
  type PageKey,
} from "./activityState";
import { AttachedRow } from "./Attached";
import {
  arrived,
  closeExchange,
  draftedIn,
  exchangeOf,
  isMember,
  keepExchange,
  replyPosted,
  sendingNow,
  takenBack,
  useStanding,
} from "./exchange";
import { readAgain, readTicket } from "./jira";
import { TO_LEAD, useLeadDraft } from "./leadDraft";
import { OpenExchange } from "./OpenExchange";
import { cardOf, idOf, keyOf, type PageOf } from "./pageOf";

interface Image {
  name: string | null;
  mimeType: string;
  data: string;
}

// ------------------------------------------------------------------------------------- whom to ask

/** The word being typed after an `@`, up to the caret. */
export function mentionAt(text: string, caret: number): { from: number; query: string } | null {
  const m = /(?:^|[\s([{,;:])@([\w-]*)$/.exec(text.slice(0, caret));
  return m ? { from: caret - m[1]!.length - 1, query: m[1]!.toLowerCase() } : null;
}

const spoken = (name: string) => name.toLowerCase().replace(/-/g, " ");

const mentionable = (members: readonly Member[], query: string) =>
  members.filter(
    (m) =>
      m.state !== "gone" && m.role !== "committer" && [m.name, m.label].some((n) => spoken(n).includes(spoken(query))),
  );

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
  task: number | null;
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

function Pills({
  to,
  all,
  ticket,
  onPick,
}: {
  to: Destination;
  all: readonly Destination[];
  ticket: string;
  onPick: (to: Destination) => void;
}) {
  const tx = useTx();
  const pills: Record<Destination, { label: string; tip: string }> = {
    team: { label: tx("Team"), tip: tx("Write to the team. Nothing is posted outside") },
    jira: { label: tx("Jira"), tip: tx`Comment on ${ticket} in Jira, as you` },
    pullRequest: { label: tx("PR"), tip: tx("Comment on the pull request, as you") },
  };
  return (
    <div className={styles.pills} role="group" aria-label={tx("Where this comment goes")}>
      {all.map((d) => (
        <button
          key={d}
          type="button"
          className={styles.pill}
          aria-pressed={d === to}
          onClick={() => onPick(d)}
          {...tooltipAttrs(pills[d].tip, undefined, true)}
        >
          {d === to && <span className={styles.mark} {...mo("pill:dest")} />}
          {pills[d].label}
        </button>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------------------------- the box

const pictureOf = async (file: File): Promise<Image> => ({
  name: file.name || null,
  mimeType: file.type,
  data: toBase64(new Uint8Array(await file.arrayBuffer())),
});

/** Words that come back stand before what was written since. */
const before = (words: string, since: string) => (since.trim() ? `${words}\n\n${since}` : words);

/** The person's words as a message in the talk of the task; `null` when the factory did not take them. */
async function ask(
  { card }: TaskDetail,
  text: string,
  attached: Attached | null,
  added: { files: readonly string[]; images: readonly Image[] },
): Promise<FactoryReceipt | null> {
  try {
    const proof = await recorded(added);
    const about = attached && {
      label: taskTitle(card),
      task: card.id,
      ticket: ticketOf(card),
      file: null,
      quote: { label: attached.who, text: attached.text, task: card.id },
      place: attached.place,
      of: attached.of,
    };
    return await act({ type: "askInTask", task: card.id, text, about, proof });
  } catch (error) {
    refused("The file could not be added", error);
    return null;
  }
}

/** A comment on a ticket that has no card: Jira alone has it. */
async function postOnTicket(
  key: string,
  text: string,
  said: (undo: () => void) => void,
  putBack: () => void,
): Promise<boolean> {
  try {
    const { id } = await factoryClient().ticketComment(key, text);
    said(() => {
      factoryClient()
        .ticketCommentDelete(key, id)
        .then(() => {
          putBack();
          return readAgain(key);
        })
        .catch((e: unknown) => refused("The comment is still in Jira", e));
    });
    void readTicket(key);
    return true;
  } catch (e) {
    refused("The comment was not posted", e);
    return false;
  }
}

/** So close to its end the page is read from its end. */
const NEAR_END = 24;

/** What scrolls over the chat. */
function pageAround(dock: HTMLElement | null): HTMLElement | null {
  const around = dock?.closest("[data-factory-task], [data-ticket]") ?? dock?.parentElement?.parentElement;
  return around?.querySelector<HTMLElement>("[data-task-scroll]") ?? null;
}

/**
 * Keeps what has the keyboard free of the chat. When the chat grows, the page stays where it is read; only one whose
 * newest rows are at its end (`follows`), and that is read there, goes on with them.
 */
function usePage(dock: RefObject<HTMLDivElement | null>, follows: boolean) {
  const goesOn = useRef(follows);
  useEffect(() => {
    goesOn.current = follows;
  }, [follows]);
  useEffect(() => {
    const el = dock.current;
    if (!el) return;
    let height = el.offsetHeight;
    const grown = new ResizeObserver(() => {
      const more = el.offsetHeight - height;
      height = el.offsetHeight;
      const page = pageAround(el);
      if (!page || more <= 0 || !goesOn.current) return;
      const left = page.scrollHeight - page.clientHeight - page.scrollTop;
      if (page.scrollTop > 0 && left - more < NEAR_END) page.scrollBy({ top: more, behavior: "instant" });
    });
    grown.observe(el);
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
  }, [dock]);
}

/** The chat of a task's or a ticket's page, at the bottom of its column. */
export function Chat({ page }: { page: PageOf }) {
  const factory = useFactory((s) => s.factory);
  const id = cardOf(page)?.id ?? null;
  const read = useFactory((s) => (id === null ? undefined : s.details.get(id)));
  const missing = page.kind === "ticket" && id !== null && !read;
  useEffect(() => {
    // Without it the ticket can still be commented on.
    if (missing && id !== null) loadTask(id).catch(() => undefined);
  }, [missing, id]);
  if (!factory) return null;
  const key = idOf(page);
  return (
    <Box key={key} page={page} place={key} detail={page.kind === "ticket" ? read : page.detail} factory={factory} />
  );
}

function Box({
  page,
  place: key,
  detail,
  factory,
}: {
  page: PageOf;
  place: PageKey;
  detail: TaskDetail | undefined;
  factory: FactorySnapshot;
}) {
  const tx = useTx();
  const sends = useSendKey();
  const listId = useId();
  const { members } = factory;
  const card = cardOf(page);
  const ticket = keyOf(page);
  const place = boxPlace(key);
  const set = useActivityOf(key);
  const attached = set.attached ?? null;
  const places = placesOf(page, detail);
  const to = places.includes(set.to) ? set.to : places[0]!;
  const team = to === "team";
  const notes = factory.tickets?.find((t) => t.key === ticket);
  const box = useLeadDraft(to === "jira" ? ticket : null, notes, place);
  const text = box.value;

  const dock = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const toBox = () => field.current?.focus();
  const improving = useImprove(place, [set.own, (own) => setActivity(key, { own })], toBox);
  const { files, chips, add, clear, putBack } = useAddedFiles(toBox);
  const [sending, setSending] = useState(false);
  const [images, setImages] = useState<readonly Image[]>([]);
  const [mention, setMention] = useState<{ from: number; query: string } | null>(null);
  const [active, setActive] = useState(0);
  const off = isFixed(factory);
  const lead = members.some((m) => m.role === "lead" && m.state !== "gone");
  // On a ticket that is the person's own, only the Lead is asked.
  const callable = team && !card?.mirror;
  const found = mention && callable ? mentionable(members, mention.query) : [];
  const listing = found.length > 0;
  const focus = useActivity((s) => (s.focus?.task === key ? s.focus.turn : 0));

  const standing = useStanding((s) => s.pages[key]);
  const exchange = detail ? exchangeOf(detail, standing, members) : null;
  const drafted = exchange && detail ? draftedIn(exchange, detail.comments ?? []) : null;
  const asked = exchange?.id ?? null;
  useEffect(() => {
    if (asked !== null && !(standing && "turn" in standing)) keepExchange(key, asked);
  }, [asked, standing, key]);

  usePage(dock, set.oldestFirst);
  useEffect(() => boxMounted(key), [key]);

  /** Where the caret goes in words that were put in: at once when they are drawn, before the next key. */
  const caretTo = useRef<number | null>(null);
  useLayoutEffect(() => {
    const at = caretTo.current;
    if (at === null) return;
    caretTo.current = null;
    field.current?.focus();
    field.current?.setSelectionRange(at, at);
  });

  /** The member whose message is attached: an answer begins with their name. */
  const speaker = attached && detail?.messages.find((m) => m.id === attached.of)?.author;
  const calls = callable && speaker && isMember(speaker, members) ? `@${speaker} ` : "";
  useEffect(() => {
    const el = field.current;
    if (!focus || !el) return;
    if (calls && !el.value.trim()) {
      setDraft(place, calls);
      caretTo.current = calls.length;
    } else {
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
      el.scrollTop = el.scrollHeight;
    }
    // Taken: a box drawn later does not take the keyboard for it again.
    useActivity.setState((s) => (s.focus?.task === key ? { focus: null } : s));
  }, [focus, key, calls, place]);

  const seenDraft = useRef(box.draftMs);
  useEffect(() => {
    if (seenDraft.current === box.draftMs) return;
    seenDraft.current = box.draftMs;
    const el = field.current;
    // The person waits for the Lead's draft in the box: they go on at its end.
    if (el && document.activeElement === el) el.setSelectionRange(el.value.length, el.value.length);
  }, [box.draftMs]);

  const write = (next: string, caret: number | null) => {
    box.write(next);
    setActive(0);
    setMention(caret === null ? null : mentionAt(next, caret));
  };
  const pick = (member: Member) => {
    if (!mention) return;
    const caret = field.current?.selectionStart ?? text.length;
    const start = `${text.slice(0, mention.from)}@${member.name} `;
    caretTo.current = start.length;
    write(start + text.slice(caret).replace(/^ /, ""), null);
  };
  const startMention = () => {
    const el = field.current;
    if (!el) return;
    el.focus();
    if (mention) return setMention(null);
    const at = el.selectionStart;
    const sign = at === 0 || /\s/.test(text[at - 1]!) ? "@" : " @";
    caretTo.current = at + sign.length;
    write(text.slice(0, at) + sign + text.slice(at), null);
    setMention({ from: at + sign.length - 1, query: "" });
  };

  const drop = () => {
    // A name that only the attachment put there goes with it.
    if (calls && text.trim() === calls.trim()) box.write("");
    setActivity(key, { attached: null });
    toBox();
  };

  const added = files.length + images.length;
  const words = text.trim();
  /** Under which comment it goes. Words for somewhere else than where the comment is are a comment of their own. */
  const replies = !team && attached?.source === to ? attached : null;
  const forLead = to === "jira" && lead && TO_LEAD.test(text);
  const canSend =
    !sending && !improving.busy && !off && (team ? !!detail && (!!words || added > 0) : !!words && added === 0);

  const draftIt = async (note: string) => {
    if (ticket === null) return false;
    const about = replies ? `It answers ${replies.who}, who wrote: "${replies.text}"\n${note}`.trim() : note;
    return (await act({ type: "askAboutTicket", ticket, ask: "draft", note: about })) !== null;
  };

  const said = (undo: () => void) =>
    notifications().notify({
      level: "info",
      title: tx("Posted in Jira as you."),
      userInitiated: true,
      system: false,
      actions: [{ label: tx("Undo"), undo: true, run: undo }],
    });

  const post = async (source: "jira" | "pullRequest"): Promise<boolean> => {
    // Taken back, the words are in the box again with what they answered: they are corrected there, not typed again.
    const again = () => rewrite(key, source, words, attached);
    if (!card) return ticket !== null && postOnTicket(ticket, words, said, again);
    // A reply the Lead drafted there stays until this one is posted: the factory puts it back otherwise.
    // The page of a ticket the team does not have shows what Jira holds: it is read again.
    const readBack = () => void (card.mirror && ticket !== null && source === "jira" && readTicket(ticket));
    const undone = () => {
      again();
      readBack();
    };
    if (!(await postNow(card.id, source, words, replies?.of ?? null, undone))) return false;
    readBack();
    // What was asked before goes up into the activity, as if it was closed.
    if (exchange) closeExchange(key, exchange.id);
    return true;
  };

  const submit = async () => {
    if (!canSend) return;
    if (forLead) {
      if (await draftIt(words.replace(TO_LEAD, " ").trim())) box.write("");
      return toBox();
    }
    const stood = useStanding.getState().pages[key];
    const about = attached && { who: attached.who, text: attached.text };
    setSending(true);
    // The box is free at once; what was not taken comes back.
    box.leave();
    setActivity(key, { own: null, attached: null });
    clear();
    setImages([]);
    setMention(null);
    toBox();
    let taken: boolean;
    if (to === "team") {
      const known = new Set(detail!.messages.map((m) => m.id));
      const turn = sendingNow(key, { text: words, atMs: now(), about, known });
      const receipt = await ask(detail!, words, attached, { files, images });
      taken = receipt !== null;
      if (receipt) arrived(key, turn, receipt.message);
      else takenBack(key, turn, stood);
    } else {
      taken = await post(to).catch((e: unknown) => {
        refused("The comment was not posted", e);
        return false;
      });
    }
    setSending(false);
    if (taken) return void box.posted();
    setDraft(place, before(words, useFactory.getState().drafts[place] ?? ""));
    if (attached) setActivity(key, { attached, to });
    putBack(files);
    setImages((since) => [...images, ...since]);
  };

  const onPaste = (e: ClipboardEvent) => {
    const pictures = [...e.clipboardData.files].filter((f) => f.type.startsWith("image/"));
    if (!team || !pictures.length) return;
    e.preventDefault();
    void Promise.all(pictures.map(pictureOf)).then((more) => setImages((since) => [...since, ...more]));
  };

  /** The keys of the open list of people, and Escape, which takes the innermost. */
  const onKeyDown = (e: KeyboardEvent): boolean => {
    if (e.key === "Escape") {
      if (listing) setMention(null);
      else if (improving.busy) return false;
      else if (attached) drop();
      else {
        const around = pageAround(dock.current);
        if (around) around.focus({ preventScroll: true });
        else field.current?.blur();
      }
      e.stopPropagation();
    } else if (listing && (e.key === "ArrowDown" || e.key === "ArrowUp"))
      setActive((i) => (i + (e.key === "ArrowDown" ? 1 : -1) + found.length) % found.length);
    else if (listing && (e.key === "Enter" || e.key === "Tab")) pick(found[Math.min(active, found.length - 1)]!);
    // Words nobody has read yet are not posted by a key pressed once too often.
    else if (!(box.untouched && sends(e) && !e.metaKey && !e.ctrlKey)) return false;
    e.preventDefault();
    return true;
  };

  const editDraft = (comment: TaskComment) => {
    const next = before(comment.draft?.text ?? "", useFactory.getState().drafts[place] ?? "");
    caretTo.current = next.length;
    setDraft(place, next);
    setActivity(key, {
      to: comment.source === "teamReview" ? "team" : comment.source,
      attached: {
        place: "comment",
        of: comment.id,
        who: authorOf(comment, members),
        text: comment.text,
        source: comment.source === "teamReview" ? null : comment.source,
      },
    });
  };
  const postDrafted = async (comment: TaskComment) => {
    if (card && (await postDraft(card.id, comment, false)))
      replyPosted(key, { comment: comment.id, text: comment.draft?.text ?? "" });
    toBox();
  };
  const putQuestionBack = () => {
    if (!exchange) return;
    const next = before(exchange.text, useFactory.getState().drafts[place] ?? "");
    caretTo.current = next.length;
    setDraft(place, next);
    setActivity(key, { to: "team" });
    closeExchange(key, exchange.id);
  };

  const ref = ticket ?? "";
  const pr = (detail && refOf(detail, "pullRequest")?.label) ?? "";
  const name = card ? nameOf(card) : ref;
  const placeholder = team
    ? tx`Write to the team about ${name}, or @ someone`
    : to === "jira"
      ? tx`Comment in ${ref}`
      : tx("Comment on the pull request");

  const hint = ((): readonly [short: string, whole: string] => {
    if (off) return [tx("Out of reach"), tx("The factory can't be reached. Your words stay here")];
    if (improving.busy) return [tx("Improving…"), tx("Claude is improving it. Escape stops it")];
    if (sending && !team) return [tx("Posting…"), ""];
    if (!team && added > 0) return [tx("Files go only to the team"), ""];
    if (mention?.query && callable && !listing) return [tx("Not on the team"), tx("Only the team is called with an @")];
    if (team) {
      const named = callable ? mentionsOf(text).filter((n) => isMember(n, members)) : [];
      if (!named.length && !lead)
        return [tx("Nobody answers"), tx("There is no Lead to answer it. It is kept in the activity.")];
      if (!named.length)
        return [
          tx("To the Lead"),
          attached
            ? tx("Goes to the Lead, with the comment")
            : callable
              ? tx("Goes to the Lead unless you @ someone")
              : tx("Goes to the Lead. The ticket stays yours"),
        ];
      const who = named.map((n) => tx(calledIn(n, members))).join(", ");
      return [tx`To the ${who}`, attached ? tx`Goes to the ${who}, with the comment` : tx`Goes to the ${who}`];
    }
    if (box.drafting)
      return [tx("The Lead is writing"), tx("The Lead is writing it. You read it here before it is posted")];
    if (forLead) return [tx("To the Lead"), tx("Goes to the Lead, who drafts it here. Nothing is posted")];
    if (box.byLead) return [tx("Lead's draft"), tx("Drafted by the Lead. Change it, then post")];
    if (replies) {
      const { who } = replies;
      return [
        tx`To ${who}`,
        to === "jira"
          ? tx`Posts in ${ref} as you, for ${who}. Jira has no threads`
          : tx`Replies to ${who} on pull request ${pr} as you`,
      ];
    }
    return [tx("As you"), to === "jira" ? tx`Posts in ${ref} as you` : tx`Posts on pull request ${pr} as you`];
  })();

  const pictures = images.map((image, i) => ({
    key: `image-${i}`,
    name: image.name ?? tx`Picture ${i + 1}`,
    drop: () => setImages((since) => since.filter((other) => other !== image)),
  }));
  const stages = exchange?.told.map((t) => t.stage).join() ?? "";
  const draftState = drafted ? (drafted.posted ? "posted" : "waits") : "";
  return (
    <MotionGroup
      className={styles.chat}
      when={[exchange?.turn ?? -1, stages, draftState, attached?.of ?? null, to, places.length]}
    >
      <div ref={dock} className={styles.dock} {...mo("dock", undefined, { size: true, list: "dock" })}>
        {exchange && detail && (
          <OpenExchange
            key={exchange.turn}
            exchange={exchange}
            detail={detail}
            members={members}
            draft={drafted}
            onClose={() => {
              closeExchange(key, exchange.id);
              toBox();
            }}
            onPost={postDrafted}
            onEdit={editDraft}
            onPutBack={putQuestionBack}
          />
        )}
        <WriteBox
          docked
          aria-label={tx("Write a Comment")}
          data-activity-box={to}
          fieldRef={field}
          text={text}
          placeholder={placeholder}
          hint={hint[0]}
          hintTip={hint[1]}
          moName="chat"
          top={attached && <AttachedRow what={attached} onDrop={drop} />}
          start={
            <>
              {places.length > 1 && (
                <Pills to={to} all={places} ticket={ref} onPick={(next) => setActivity(key, { to: next })} />
              )}
              {team && <PausedMark />}
            </>
          }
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
          improves={places.length > 1 || !team}
          sending={sending}
          canSend={canSend}
          onSend={() => void submit()}
          over={
            listing && (
              <Mentions
                id={listId}
                members={found}
                all={members}
                task={card?.id ?? null}
                active={active}
                onPick={pick}
              />
            )
          }
          tools={
            <>
              {team ? (
                callable && (
                  <IconButton
                    icon="mention"
                    title="Mention Someone"
                    aria-expanded={listing}
                    aria-haspopup="listbox"
                    // The caret stays where the name goes.
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={startMention}
                  />
                )
              ) : (
                <IconButton
                  icon="mention"
                  title="Mention Someone"
                  disabled
                  {...tooltipAttrs("Only the team is called with an @")}
                />
              )}
              {to === "jira" && lead && (
                <IconButton
                  icon="role-lead"
                  title="Lead Drafts It"
                  disabled={off || box.drafting || sending}
                  onClick={() => {
                    const note = box.untouched ? "" : words;
                    box.keep();
                    // The button rests while the Lead writes; the draft comes into the box.
                    toBox();
                    void draftIt(note);
                  }}
                  {...tooltipAttrs("Lead Drafts It: the Lead writes the comment. You read it and post it")}
                />
              )}
              {box.replaced && (
                <WordButton
                  label="Put My Words Back"
                  tip="In place of the Lead's draft"
                  onClick={() => {
                    box.putBack();
                    toBox();
                  }}
                />
              )}
              {box.offered && (
                <WordButton
                  label="Use the Lead's Draft"
                  tip="Replaces what you wrote"
                  onClick={() => {
                    box.takeDraft();
                    toBox();
                  }}
                />
              )}
            </>
          }
        />
      </div>
    </MotionGroup>
  );
}
