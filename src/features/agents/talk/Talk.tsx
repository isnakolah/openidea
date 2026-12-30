/** The agents' chat over a conversation another feature keeps (`TalkProps`). */
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type UIEvent } from "react";
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import { Icon, IconButton, Spinner } from "@/ui";
import type { TalkLine, TalkProps } from "@/workbench/contributions";
import { Composer } from "../Composer";
import { canSend, isAttachment } from "../composerModel";
import { composerDraft, removeComposerDraft, updateComposer, useAgents } from "../store";
import { SubmitButton } from "../SubmitButton";
import { RecipientChoice } from "../place/RecipientChoice";
import { Elapsed } from "../session/WorkingRow";
import session from "../Session.module.css";
import styles from "./Talk.module.css";

const NO_COMMANDS: never[] = [];
const NO_CONFIG: never[] = [];
/** So close to the end, new lines take the page along. */
const NEAR_END = 40;
/** So soon after the reader's hand, a scroll is the reader's. */
const HAND_MS = 200;
/** Tab moves the focus, which can scroll too: that is `onFocus`. */
const SCROLL_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "]);

const draftKey = (id: string) => `talk:${id}`;
const carets = new Map<string, () => void>();

export function writeIn(id: string, text: string): void {
  const key = draftKey(id);
  const before = composerDraft(key).text;
  if (text && !before.includes(text.trim())) updateComposer(key, { text: before ? `${text}${before}` : text });
  // The conversation may only now be coming on screen.
  requestAnimationFrame(() => carets.get(key)?.());
}

function Line({ line }: { line: TalkLine }) {
  if (line.kind !== "answered") return line.node;
  return (
    <div className={styles.answered}>
      <Icon name="green-checkmark" size={14} />
      <span>
        {line.question}
        <b>{line.answer}</b>
      </span>
    </div>
  );
}

/** Where the talk rests: at its end, or at the start of news that came last and is too long to see whole. */
const endOf = (el: HTMLElement): number => {
  const news = el.querySelector<HTMLElement>(":scope > [data-news]");
  const said = news?.nextElementSibling?.hasAttribute("data-line");
  return news && !said ? Math.min(news.offsetTop - el.offsetTop, el.scrollHeight) : el.scrollHeight;
};

export function Talk(props: TalkProps) {
  const { id, root, lines, working, placeholder, off, show, news, after, dock, above, people, send } = props;
  const tx = useTx();
  const key = draftKey(id);
  const sendable = useAgents((s) => {
    const draft = s.composers.get(key);
    return !!draft && canSend(draft);
  });
  const [sending, setSending] = useState(false);
  const [away, setAway] = useState(false);
  const [focus, setFocus] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const lastTop = useRef(0);
  /** When the reader's hand was last on the conversation; `Infinity` while it is pressed. */
  const hand = useRef(-Infinity);
  const offId = useId();

  const toEnd = useCallback(() => {
    const el = list.current;
    if (!el) return;
    el.scrollTop = endOf(el);
    atEnd.current = true;
    setAway(false);
  }, []);
  // Your own message always comes into view; others only when you are not reading further up.
  const last = lines.at(-1);
  useLayoutEffect(() => {
    if (atEnd.current || last?.kind === "you") toEnd();
  }, [last?.id, last?.kind, working?.text, toEnd]);
  // The end stays in view while the window, the dock or the box changes height, or a row does.
  const sizes = useRef<ResizeObserver | null>(null);
  /** The `ref` of each row: watched from when it is there until it leaves. */
  const watched = useCallback((row: HTMLElement | null) => {
    if (!row || typeof ResizeObserver === "undefined") return () => {};
    const observer = (sizes.current ??= new ResizeObserver(() => {
      const el = list.current;
      if (el && atEnd.current) el.scrollTop = endOf(el);
    }));
    observer.observe(row);
    return () => observer.unobserve(row);
  }, []);
  useEffect(() => (list.current ? watched(list.current) : undefined), [watched]);
  const byHand = () => {
    hand.current = Math.max(hand.current, performance.now());
  };
  useEffect(() => {
    const release = (e: Event) => {
      if (hand.current !== Infinity) return;
      // The scroll bar may still be on its way; a click in the text scrolls nothing.
      hand.current = e.target === list.current ? performance.now() : -Infinity;
    };
    window.addEventListener("pointerup", release, true);
    window.addEventListener("pointercancel", release, true);
    // Of the window itself: a press here also takes the focus from the message field.
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("pointerup", release, true);
      window.removeEventListener("pointercancel", release, true);
      window.removeEventListener("blur", release);
    };
  }, []);
  const onScroll = (e: UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    const short = Math.min(endOf(el), el.scrollHeight - el.clientHeight) - el.scrollTop;
    const near = short < NEAR_END;
    const up = el.scrollTop < lastTop.current;
    lastTop.current = el.scrollTop;
    if (short > 0 && performance.now() - hand.current < HAND_MS) byHand();
    // Not the reader: something came and went under the conversation, and the browser moved it. Only so near that
    // no Jump to Latest shows: a longer way may be a screen reader's, which sends no input.
    else if (atEnd.current && short > 0 && near) return toEnd();
    // Not the reader: the window became smaller again before this scroll was told.
    if (atEnd.current && !near && !up) return toEnd();
    atEnd.current = near;
    setAway(!near);
  };
  useEffect(() => {
    if (!show) return;
    const row = list.current?.querySelector<HTMLElement>(`[data-line="${CSS.escape(show.id)}"]`);
    if (!row) return;
    atEnd.current = false;
    row.scrollIntoView({ block: "center" });
  }, [show]);
  useEffect(() => {
    const caret = () => setFocus((n) => n + 1);
    carets.set(key, caret);
    return () => {
      if (carets.get(key) === caret) carets.delete(key);
    };
  }, [key]);

  const mentions = useMemo(() => people?.map((p) => ({ group: "members" as const, ...p })), [people]);
  const history = useMemo(() => lines.flatMap((l) => (l.kind === "you" && l.text ? [l.text] : [])).reverse(), [lines]);
  const submit = async () => {
    const draft = composerDraft(key);
    if (off || sending || !canSend(draft)) return;
    setSending(true);
    try {
      const { text, files, images } = draft;
      const sent = await send({ text: text.trim(), files: files.filter(isAttachment).map((f) => f.path), images });
      if (sent) removeComposerDraft(key);
    } finally {
      setSending(false);
    }
  };
  const since = news ? lines.findIndex((l) => l.kind !== "answered" && l.atMs !== null && l.atMs > news.atMs) : -1;
  const before = since < 0 ? lines : lines.slice(0, since);

  return (
    <div className={clsx(session.session, styles.talk)}>
      <div className={session.conversation}>
        <div className={clsx(session.streamArea, styles.streams)}>
          <div
            ref={list}
            className={clsx(session.stream, styles.stream)}
            role="log"
            aria-label={tx("Conversation")}
            tabIndex={0}
            onScroll={onScroll}
            onWheel={byHand}
            onTouchMove={byHand}
            onKeyDown={(e) => {
              if (SCROLL_KEYS.has(e.key)) byHand();
            }}
            onFocus={(e) => {
              if (e.target.matches(":focus-visible")) byHand();
            }}
            onPointerDown={() => {
              hand.current = Infinity;
            }}
          >
            {before.map((line) => (
              <div key={line.id} ref={watched} className={session.conversationRow} data-line={line.id}>
                <Line line={line} />
              </div>
            ))}
            {news && (
              <div ref={watched} data-news="">
                {news.node}
              </div>
            )}
            {lines.slice(before.length).map((line) => (
              <div key={line.id} ref={watched} className={session.conversationRow} data-line={line.id}>
                <Line line={line} />
              </div>
            ))}
            {working && (
              <div ref={watched} className={session.working} role="status">
                <Spinner size={12} />
                <span className={styles.now}>{working.text}</span>
                {working.sinceMs !== null && <Elapsed since={working.sinceMs} />}
              </div>
            )}
            {after && (
              <div ref={watched} data-after="">
                {after}
              </div>
            )}
          </div>
          {away && (
            <IconButton icon="arrow-down" title="Jump to Latest" className={session.jumpToLatest} onClick={toEnd} />
          )}
        </div>
        {dock}
        <div className={clsx(session.composerArea, styles.area)}>
          {off && (
            <div id={offId} className={clsx(session.banner, session.bannerNeutral)} role="status">
              <span className={session.bannerText}>{off}</span>
            </div>
          )}
          <div className={session.messageFrame}>
            {above}
            <Composer
              id={key}
              className={clsx(session.framedComposer, styles.box)}
              placeholder={placeholder}
              root={root}
              projectRoot={root}
              commands={NO_COMMANDS}
              history={history}
              config={NO_CONFIG}
              focusRequest={focus}
              hideStash
              imagesApart
              mentions={mentions}
              toolbar={<RecipientChoice />}
              readOnly={sending}
              onSubmit={() => void submit()}
              actions={
                <SubmitButton
                  label="Send"
                  pending={sending}
                  disabled={!sendable || sending || off !== null}
                  onClick={() => void submit()}
                />
              }
            />
          </div>
        </div>
      </div>
    </div>
  );
}
