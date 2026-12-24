/** What each step of a design shows, in the Design view of the Work tab. */
import { useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import clsx from "clsx";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { DesignBook, DesignComment, DesignFrame, DesignPage, TaskCard, TaskDetail } from "@/platform/ipc";
import { Button, Icon, Input, tooltipAttrs } from "@/ui";
import { askLeadAbout } from "../board/leadAsk";
import { clock, day, now } from "../shared/format";
import { taskName, withNames } from "../shared/names";
import { inOneVoice } from "../shared/voice";
import { setDraft, useFactory } from "../store";
import { mediaSource, useProof } from "../task/proof";
import { Composer } from "./Composer";
import { FramePicture } from "./Picture";
import { change, newCommentDraft, useDesign } from "./state";
import { StateWord, ThreadActions, ThreadMessages } from "./Thread";
import type { Point, Size } from "./viewport";
import {
  arranged,
  backDraft,
  briefOf,
  builtPicture,
  changeDraft,
  comparedNow,
  notesOn,
  sketchOf,
  useWorkDesign,
  type OptionView,
  type StageFit,
} from "./work";
import styles from "./WorkDesign.module.css";

interface StageProps {
  measured: Ref<HTMLDivElement>;
  scale: number;
  fit: StageFit;
  page: DesignPage;
}

interface StageLayout extends Pick<StageProps, "measured" | "fit"> {
  /** Between the parts, narrower than usual. */
  tight?: boolean;
  /** Keeps designs at one height when what is under them is not as long. */
  level?: boolean;
  /** What is said about the designs, beside them. */
  words?: ReactNode;
  /** Names the words, else the first `data-cue`: what leads there while it is out of sight. */
  about?: string;
  className?: string;
  children: ReactNode;
}

function Stage({ measured, fit, tight, level, words, about, className, children }: StageLayout) {
  const scroller = useRef<HTMLDivElement>(null);
  const side = useRef<HTMLDivElement>(null);
  const [below, setBelow] = useState(false);
  const target = () => side.current ?? scroller.current?.querySelector<HTMLElement>("[data-cue]");
  const { under, stacked } = fit;
  useEffect(() => {
    const el = target();
    if (!el || typeof IntersectionObserver === "undefined") return;
    // Seen is a line of them, not their edge.
    const observer = new IntersectionObserver(
      ([entry]) => {
        const { isIntersecting, boundingClientRect: box, rootBounds } = entry!;
        setBelow(!isIntersecting && rootBounds !== null && box.top >= rootBounds.bottom);
      },
      { root: scroller.current, rootMargin: "0px 0px -32px 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={measured} className={styles.room}>
      <div ref={scroller} className={styles.stage}>
        <div className={clsx(styles.parts, tight && styles.tight, under && styles.under)}>
          {children && (
            <div className={clsx(styles.designs, level && styles.level, stacked && styles.stacked)}>{children}</div>
          )}
          {words && (
            <div ref={side} tabIndex={-1} role="group" aria-label={about} className={className}>
              {words}
            </div>
          )}
        </div>
      </div>
      {below && about && (
        <Button
          className={styles.cue}
          icon="arrow-down"
          onClick={() => {
            const el = target();
            el?.scrollIntoView({ block: side.current ? "start" : "nearest" });
            (side.current ?? el?.querySelector("button") ?? el)?.focus({ preventScroll: true });
          }}
        >
          {about}
        </Button>
      )}
    </div>
  );
}

const openNote = (id: string) => useWorkDesign.setState((s) => ({ note: s.note === id ? null : id }));

/** A note and its pin are marked together, whichever of them is pointed at or has the keyboard. */
const pointAt = (id: string) => {
  const on = () => useWorkDesign.setState({ lit: id });
  const off = () => useWorkDesign.setState((s) => (s.lit === id ? { lit: null } : s));
  return { onMouseEnter: on, onMouseLeave: off, onFocus: on, onBlur: off };
};
const useMarked = () => {
  const open = useWorkDesign((s) => s.note);
  const lit = useWorkDesign((s) => s.lit);
  return (id: string) => open === id || lit === id;
};

/** A drawing as narrow as this is a phone's. */
const PHONE = 480;

const NO_NOTES: readonly DesignComment[] = [];

/** Drawings as they lie to each other, on their own paper, with the notes that were put on them. */
function Drawing({
  frames,
  scale,
  notes = NO_NOTES,
  children,
}: {
  frames: readonly DesignFrame[];
  scale: number;
  notes?: readonly DesignComment[];
  children?: ReactNode;
}) {
  const tx = useTx();
  const open = useWorkDesign((s) => s.note);
  const marked = useMarked();
  const area = arranged(frames);
  if (!frames.length) return <span className={styles.missing}>{tx("Not drawn yet")}</span>;
  return (
    <span className={styles.drawing} style={{ width: area.width * scale, height: area.height * scale }}>
      {area.frames.map(({ frame, x, y }) => (
        <span
          key={frame.id}
          className={clsx(styles.paper, frame.width <= PHONE && styles.phone)}
          style={{ left: x * scale, top: y * scale }}
        >
          <FramePicture
            html={frame.html}
            title={frame.title}
            width={frame.width}
            height={frame.height}
            scale={scale}
            live
            tabIndex={-1}
          />
        </span>
      ))}
      {area.frames.flatMap(({ frame, x, y }) =>
        notes
          .filter((c) => c.frame === frame.id)
          .map((c) => (
            <button
              key={c.id}
              type="button"
              className={clsx(styles.pin, marked(c.id) && styles.pinOn, c.state === "resolved" && styles.pinDone)}
              style={{ left: (x + c.x * frame.width) * scale, top: (y + c.y * frame.height) * scale }}
              aria-label={tx`Note ${c.number}`}
              aria-pressed={open === c.id}
              onClick={() => openNote(c.id)}
              {...pointAt(c.id)}
              {...tooltipAttrs(tx`Note ${c.number}`, undefined, true)}
            >
              {c.number}
            </button>
          )),
      )}
      {children}
    </span>
  );
}

function Caption({ title, children }: { title: ReactNode; children?: ReactNode }) {
  return (
    <span className={styles.caption}>
      <b>{title}</b>
      {children && <span>{children}</span>}
    </span>
  );
}

/** What was asked, by whom, and what the Designer did with it. */
function Notes({ notes }: { notes: readonly DesignComment[] }) {
  const tx = useTx();
  const open = useWorkDesign((s) => s.note);
  const marked = useMarked();
  const list = useRef<HTMLUListElement>(null);
  const marks = useRef(new Map<string, HTMLButtonElement>());
  useEffect(() => {
    if (open) list.current?.querySelector("[data-open]")?.scrollIntoView?.({ block: "nearest" });
  }, [open]);
  if (!notes.length) return null;
  return (
    <ul ref={list} className={styles.notes} aria-label={tx("Notes on the design")}>
      {notes.map((c) => {
        const on = open === c.id;
        return (
          <li key={c.id} data-open={on || undefined} data-marked={marked(c.id) || undefined} {...pointAt(c.id)}>
            <button
              ref={(el) => void (el ? marks.current.set(c.id, el) : marks.current.delete(c.id))}
              type="button"
              className={clsx(styles.mark, c.state === "resolved" && styles.pinDone)}
              aria-label={tx`Answer note ${c.number}`}
              aria-expanded={on}
              onClick={() => openNote(c.id)}
              {...tooltipAttrs(tx`Answer note ${c.number}`, undefined, true)}
            >
              {c.number}
            </button>
            <div className={styles.thread}>
              <ThreadMessages comment={c} />
              <StateWord comment={c} />
            </div>
            {(on || c.state === "changed") && (
              // What is done with a note opens it: its next step stays in reach.
              <div className={styles.answer} onClickCapture={() => useWorkDesign.setState({ note: c.id })}>
                <ThreadActions
                  comment={c}
                  onBefore={async (compare) => {
                    await executeAction("factory.design.open", { comment: c.id });
                    useDesign.setState({ compare });
                  }}
                  onResolved={() => marks.current.get(c.id)?.focus({ preventScroll: true })}
                />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

// ---------------------------------------------------------------------------
// Brief

/** The task a design came from, by the ticket it has when its card is not known here. */
function cameFrom(task: number, detail: TaskDetail | undefined): string {
  const name = taskName(task);
  return name === `#${task}` ? (detail?.ticket?.key ?? detail?.card.ticket ?? name) : name;
}

export function BriefStage({
  measured,
  scale,
  fit,
  book,
  page,
  detail,
}: StageProps & { book: DesignBook; detail: TaskDetail | undefined }) {
  const tx = useTx();
  const sketch = sketchOf(book, page);
  const lines = detail ? briefOf(detail) : [];
  return (
    <Stage
      measured={measured}
      fit={fit}
      about={tx("Brief")}
      className={styles.brief}
      words={
        <>
          <h3>{tx("Brief")}</h3>
          {detail?.goal && <p>{withNames(inOneVoice(detail.goal))}</p>}
          {lines.length > 0 && (
            <ul>
              {lines.map((line) => (
                <li key={line}>{withNames(line)}</li>
              ))}
            </ul>
          )}
          {page.task === null ? (
            <p>{tx("No task asked for this design. It was started in the design book.")}</p>
          ) : (
            <span className={styles.from}>{tx`From ${cameFrom(page.task, detail)}`}</span>
          )}
        </>
      }
    >
      {sketch && (
        <div className={styles.column}>
          <Drawing frames={[sketch]} scale={scale} />
          <Caption title={sketch.title}>{sketch.note}</Caption>
        </div>
      )}
    </Stage>
  );
}

// ---------------------------------------------------------------------------
// Options

export function OptionsStage({
  measured,
  scale,
  fit,
  page,
  options,
  onChosen,
}: StageProps & { options: readonly OptionView[]; onChosen: (letter: string) => void }) {
  const tx = useTx();
  const [busy, setBusy] = useState(false);
  const place = changeDraft(page.id);
  const words = useFactory((s) => s.drafts[place] ?? "");
  const [writing, setWriting] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const write = useRef<HTMLButtonElement>(null);
  const noting = writing || words !== "";
  const choice = page.choice!;
  const decided = choice.state === "chosen";
  const count = options.length;
  const choose = async (option: string) => {
    setBusy(true);
    const done = await change({
      type: "designChoose",
      page: page.id,
      option,
      note: (!decided && words.trim()) || null,
    });
    setBusy(false);
    if (!done) return;
    setDraft(place, "");
    onChosen(option);
  };
  return (
    <>
      {!decided && (
        <div className={styles.ask}>
          <p>
            <i className={styles.dot} />
            <b>{choice.question}</b>{" "}
            {choice.mix !== null
              ? tx`The Designer draws the mix you asked for: ${choice.mix}`
              : page.task === null
                ? tx`The Designer drew ${count}.`
                : count === 2
                  ? tx("The Designer drew two. The Builder waits for your choice.")
                  : tx`The Designer drew ${count}. The Builder waits for your choice.`}
          </p>
          <Button
            ref={write}
            size="small"
            variant="ghost"
            aria-expanded={noting}
            onClick={() => {
              if (noting) return field.current?.focus();
              setWriting(true);
              setTimeout(() => field.current?.focus());
            }}
          >
            Add a Note
          </Button>
        </div>
      )}
      {!decided && noting && (
        <label className={styles.change}>
          <span>{tx("What to change")}</span>
          <Input
            ref={field}
            value={words}
            placeholder={tx("Optional. The Designer gets it with your choice.")}
            onChange={(e) => {
              setWriting(true);
              setDraft(place, e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key !== "Escape" || words) return;
              e.stopPropagation();
              setWriting(false);
              write.current?.focus();
            }}
          />
        </label>
      )}
      <Stage measured={measured} fit={fit} level about={decided ? undefined : choice.question}>
        {options.map(({ option, frames, notes }) => {
          const chosen = decided && choice.chosen === option.letter;
          return (
            <section
              key={option.letter}
              className={styles.column}
              aria-label={tx`Option ${option.letter}, ${option.title}`}
            >
              <Drawing frames={frames} scale={scale} notes={notes} />
              <Caption title={`${option.letter}. ${option.title}`}>{option.tradeoff}</Caption>
              <div data-cue="" className={styles.decide}>
                {chosen ? (
                  <span className={styles.good}>
                    <Icon name="check" size={16} />
                    {tx("Chosen")}
                  </span>
                ) : (
                  <Button
                    variant={!decided && option.pick ? "primary" : "secondary"}
                    disabled={busy}
                    onClick={() => void choose(option.letter)}
                    aria-description={option.pick ? tx("Recommended") : undefined}
                    {...(option.pick && tooltipAttrs(tx("Recommended"), undefined, true))}
                  >
                    {decided ? tx`Choose ${option.letter} Instead` : tx`Choose ${option.letter}`}
                  </Button>
                )}
              </div>
              <Notes notes={notes} />
            </section>
          );
        })}
      </Stage>
    </>
  );
}

// ---------------------------------------------------------------------------
// Chosen

export function ChosenStage({
  measured,
  scale,
  fit,
  book,
  page,
  frame,
}: StageProps & { book: DesignBook; frame: DesignFrame | undefined }) {
  const tx = useTx();
  const [placing, setPlacing] = useState(false);
  const [at, setAt] = useState<Point | null>(null);
  const spot = useRef<HTMLButtonElement>(null);
  const add = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!placing) return;
    if (!at) spot.current?.focus({ preventScroll: true });
    // In a small window the design and the notes are not on screen together.
    (at ? box : spot).current?.scrollIntoView?.({ block: "nearest" });
  }, [placing, at]);
  const stop = () => {
    setPlacing(false);
    setAt(null);
    add.current?.focus({ preventScroll: true });
  };
  const notes = notesOn(book, frame ? [frame] : [], page.id);
  const letter = page.choice?.chosen;

  return (
    <Stage
      measured={measured}
      fit={fit}
      about={tx("Notes on the design")}
      className={styles.side}
      words={
        <>
          <Notes notes={notes} />
          {frame && at && (
            <div ref={box}>
              <Composer
                autoFocus
                place={newCommentDraft(page.id)}
                label={tx("Your note")}
                placeholder={tx("What should be different here?")}
                onCancel={stop}
                onSend={async (text) => {
                  const receipt = await change({ type: "designComment", page: page.id, frame: frame.id, ...at, text });
                  if (!receipt) return false;
                  stop();
                  useWorkDesign.setState({ note: receipt.made });
                  return true;
                }}
              />
            </div>
          )}
          {placing && !at && (
            <p className={styles.hint} role="status">
              {tx("Click the design where the note belongs.")}
            </p>
          )}
          <div className={styles.buttons}>
            <Button
              ref={add}
              icon="toolwindow-comments"
              disabled={!frame}
              aria-pressed={placing}
              onClick={() => (placing ? stop() : setPlacing(true))}
            >
              Add a Note
            </Button>
            <Button
              onClick={() =>
                askLeadAbout({
                  label: page.title,
                  text: letter ? tx`The design of ${page.title}, option ${letter}` : tx`The design of ${page.title}`,
                  task: page.task,
                  what: "design",
                })
              }
            >
              Ask for a Change
            </Button>
          </div>
        </>
      }
    >
      <Drawing frames={frame ? [frame] : []} scale={scale} notes={notes}>
        {placing && !at && (
          <button
            ref={spot}
            type="button"
            className={styles.spot}
            aria-label={tx("Place the note here")}
            onClick={(e) => {
              const area = e.currentTarget.getBoundingClientRect();
              // Pressed with the keyboard there is no place: the middle.
              if (e.detail === 0 || !area.width || !area.height) return setAt({ x: 0.5, y: 0.5 });
              setAt({ x: (e.clientX - area.left) / area.width, y: (e.clientY - area.top) / area.height });
            }}
            onKeyDown={(e) => {
              if (e.key !== "Escape") return;
              e.stopPropagation();
              stop();
            }}
          />
        )}
        {at && (
          <i className={clsx(styles.pin, styles.pinNew)} style={{ left: `${at.x * 100}%`, top: `${at.y * 100}%` }} />
        )}
      </Drawing>
    </Stage>
  );
}

// ---------------------------------------------------------------------------
// Built

const UNKNOWN: Size = { width: 280, height: 500 };

export function BuiltStage({
  measured,
  scale,
  fit,
  page,
  frame,
  card,
  detail,
  onSentBack,
}: StageProps & {
  frame: DesignFrame | undefined;
  card: TaskCard;
  detail: TaskDetail | undefined;
  onSentBack: (task: number) => void;
}) {
  const tx = useTx();
  const [writing, setWriting] = useState(false);
  const [busy, setBusy] = useState(false);
  const back = useRef<HTMLButtonElement>(null);
  const said = useRef<HTMLParagraphElement>(null);
  const candidate = card.candidate!;
  const compared = comparedNow(page, card);
  const picture = builtPicture(page, detail, candidate);
  const loaded = useProof(picture);
  const media = loaded.state === "ready" ? mediaSource(loaded.data) : null;
  const shot = picture && media?.type === "image" ? media.src : null;
  const size = frame ?? UNKNOWN;
  const box = { width: size.width * scale, height: size.height * scale };
  const differences = compared?.differences ?? [];
  const found = !compared
    ? tx("Not compared yet")
    : compared.accepted
      ? tx("You said it looks right")
      : differences.length === 0
        ? tx("Matches the design")
        : differences.length === 1
          ? tx("One thing differs")
          : tx`${differences.length} things differ`;
  // What the Tester found to match needs no other word.
  const toJudge = !compared || differs(compared);
  const accept = async () => {
    setBusy(true);
    const done = await change({ type: "designAccept", page: page.id, candidate });
    setBusy(false);
    if (done) said.current?.focus({ preventScroll: true });
  };
  return (
    <Stage
      measured={measured}
      fit={fit}
      tight
      about={found}
      className={clsx(styles.side, styles.verdict)}
      words={
        <>
          <p
            ref={said}
            tabIndex={-1}
            role="status"
            className={clsx(differs(compared) ? styles.bad : compared && styles.good)}
          >
            {compared && <Icon name={differs(compared) ? "warning" : "check"} size={16} />}
            {found}
          </p>
          {differences.length > 0 && (
            <ul className={styles.differences} aria-label={tx("Differences from the design")}>
              {differences.map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
          )}
          <span>
            {compared
              ? compared.checked
              : tx("Look at both. The Tester names what differs once it has tried this version.")}
          </span>
          <Button icon="web" onClick={() => void executeAction("factory.browser.open", { task: card.id })}>
            Open in the Browser
          </Button>
          {writing ? (
            <Composer
              autoFocus
              place={backDraft(page.id)}
              label={tx("What is not right")}
              placeholder={tx("What should be different?")}
              onCancel={() => {
                setWriting(false);
                // The button is back once this is drawn.
                setTimeout(() => back.current?.focus({ preventScroll: true }));
              }}
              onSend={async (text) => {
                const pin = {
                  surface: page.title,
                  x: 0.5,
                  y: 0.5,
                  target: null,
                  version: null,
                  momentMs: null,
                  still: picture?.digest ?? null,
                  state: "open" as const,
                };
                const done = await change({ type: "sendPins", task: card.id, pins: [{ text, pin }] });
                if (done) onSentBack(card.id);
                return done !== null;
              }}
            />
          ) : (
            <>
              {shot && toJudge && (
                <Button variant={compared ? "secondary" : "primary"} disabled={busy} onClick={() => void accept()}>
                  Looks Right
                </Button>
              )}
              <Button
                ref={back}
                variant={differs(compared) ? "primary" : "secondary"}
                disabled={busy}
                onClick={() => setWriting(true)}
              >
                Send Back With a Note
              </Button>
            </>
          )}
        </>
      }
    >
      <div className={styles.column}>
        {frame ? <Drawing frames={[frame]} scale={scale} /> : <Missing box={box} text={tx("Not drawn yet")} />}
        <Caption title={tx("Design")}>{page.choice ? tx("What you chose.") : null}</Caption>
      </div>
      <div className={styles.column}>
        {shot ? (
          <span className={styles.drawing} style={box}>
            <span className={clsx(styles.paper, styles.shot, size.width <= PHONE && styles.phone)}>
              <img src={shot} alt={tx`${page.title}, as it was built`} draggable={false} />
            </span>
          </span>
        ) : picture && loaded.state === "loading" ? (
          <span className={styles.missing} style={box} aria-busy="true" />
        ) : (
          <Missing
            box={box}
            text={picture ? tx("This picture is not kept on this host.") : tx("There is no picture of it yet.")}
          />
        )}
        <Caption title={tx("Built")}>
          {picture && (compared?.picture ? <PictureTime atMs={compared.atMs} /> : tx("A picture its checks left."))}
        </Caption>
      </div>
    </Stage>
  );
}

const differs = (compared: ReturnType<typeof comparedNow>) =>
  !!compared && !compared.accepted && compared.differences.length > 0;

function PictureTime({ atMs }: { atMs: number }) {
  const tx = useTx();
  const time = clock(atMs);
  const today = new Date(atMs).toDateString() === new Date(now()).toDateString();
  if (today) return tx`The Tester’s screenshot at ${time}.`;
  const date = day(atMs);
  return tx`The Tester’s screenshot, ${date}, ${time}.`;
}

const Missing = ({ box, text }: { box: Size; text: string }) => (
  <span className={styles.missing} style={box}>
    {text}
  </span>
);
