/** What each step of a design shows, in the Design view of the Work tab. */
import { useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import clsx from "clsx";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { DesignBook, DesignComment, DesignFrame, DesignPage, Proof, TaskCard, TaskDetail } from "@/platform/ipc";
import { Button, Icon, Input, tooltipAttrs } from "@/ui";
import { askLeadAbout } from "../board/leadAsk";
import { openWorkView } from "../board/workViews";
import { clock, day, now } from "../shared/format";
import { Tag } from "../shared/ui";
import { setDraft, useFactory } from "../store";
import { mediaSource, useProof } from "../task/proof";
import { Composer } from "./Composer";
import { FramePicture } from "./Picture";
import { change, newCommentDraft, useDesign } from "./state";
import { PinMark, StateWord, ThreadActions, ThreadMessages } from "./Thread";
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
} from "./work";
import styles from "./WorkDesign.module.css";

interface StageProps {
  measured: Ref<HTMLDivElement>;
  scale: number;
  page: DesignPage;
}

/** `level` keeps designs at one height when what is under them is not as long. */
function Stage({
  measured,
  level,
  children,
}: {
  measured: Ref<HTMLDivElement>;
  level?: boolean;
  children: ReactNode;
}) {
  return (
    <div ref={measured} className={styles.room}>
      <div className={styles.stage}>
        <div className={clsx(styles.parts, level && styles.level)}>{children}</div>
      </div>
    </div>
  );
}

const openNote = (id: string) => useWorkDesign.setState((s) => ({ note: s.note === id ? null : id }));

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
              className={clsx(styles.pin, c.state === "resolved" && styles.pinDone)}
              style={{ left: (x + c.x * frame.width) * scale, top: (y + c.y * frame.height) * scale }}
              aria-label={tx`Note ${c.number}`}
              aria-pressed={open === c.id}
              onClick={() => openNote(c.id)}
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
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (open) list.current?.querySelector("[data-open]")?.scrollIntoView?.({ block: "nearest" });
  }, [open]);
  if (!notes.length) return null;
  return (
    <ul ref={list} className={styles.notes} aria-label={tx("Notes on the design")}>
      {notes.map((c) => {
        const on = open === c.id;
        return (
          <li key={c.id} data-open={on || undefined}>
            <button
              type="button"
              className={styles.mark}
              aria-label={tx`Answer note ${c.number}`}
              aria-expanded={on}
              onClick={() => openNote(c.id)}
              {...tooltipAttrs(tx`Answer note ${c.number}`, undefined, true)}
            >
              <PinMark comment={c} open={on} />
            </button>
            <div className={styles.thread}>
              <ThreadMessages comment={c} />
              <StateWord comment={c} />
              {(on || c.state === "changed") && (
                <ThreadActions
                  comment={c}
                  onBefore={async (compare) => {
                    await executeAction("factory.design.open", { comment: c.id });
                    useDesign.setState({ compare });
                  }}
                />
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

// ---------------------------------------------------------------------------
// Brief

export function BriefStage({
  measured,
  scale,
  book,
  page,
  detail,
}: StageProps & { book: DesignBook; detail: TaskDetail | undefined }) {
  const tx = useTx();
  const sketch = sketchOf(book, page);
  const lines = detail ? briefOf(detail) : [];
  const ticket = detail?.ticket?.key ?? detail?.card.ticket;
  return (
    <Stage measured={measured}>
      {sketch && (
        <div className={styles.column}>
          <Drawing frames={[sketch]} scale={Math.min(1, scale)} />
          <Caption title={sketch.title}>{sketch.note}</Caption>
        </div>
      )}
      <div className={styles.brief}>
        <h3>{tx("Brief")}</h3>
        {detail?.goal && <p>{detail.goal}</p>}
        {lines.length > 0 && (
          <ul>
            {lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        )}
        {page.task === null ? (
          <p>{tx("No task asked for this design. It was started in the design book.")}</p>
        ) : (
          <span className={styles.from}>
            {ticket ? tx`From #${page.task} and ${ticket}` : tx`From #${page.task}`}
          </span>
        )}
      </div>
    </Stage>
  );
}

// ---------------------------------------------------------------------------
// Options

export function OptionsStage({
  measured,
  scale,
  page,
  options,
  onChosen,
}: StageProps & { options: readonly OptionView[]; onChosen: (letter: string) => void }) {
  const tx = useTx();
  const [busy, setBusy] = useState(false);
  const place = changeDraft(page.id);
  const words = useFactory((s) => s.drafts[place] ?? "");
  const choice = page.choice!;
  const decided = choice.state === "chosen";
  const count = options.length;
  const choose = async (option: string) => {
    setBusy(true);
    const done = await change({ type: "designChoose", page: page.id, option, note: words.trim() || null });
    setBusy(false);
    if (!done) return;
    setDraft(place, "");
    onChosen(option);
  };
  return (
    <>
      {!decided && (
        <p className={styles.ask}>
          <i className={styles.dot} />
          <b>{choice.question}</b>
          <span>
            {choice.mix !== null
              ? tx`The Designer draws the mix you asked for: ${choice.mix}`
              : page.task === null
                ? tx`The Designer drew ${count}.`
                : count === 2
                  ? tx("The Designer drew two. The Builder waits for your choice.")
                  : tx`The Designer drew ${count}. The Builder waits for your choice.`}
          </span>
        </p>
      )}
      <Stage measured={measured} level>
        {options.map(({ option, frames, notes }) => {
          const chosen = decided && choice.chosen === option.letter;
          return (
            <section
              key={option.letter}
              className={styles.column}
              aria-label={tx`Option ${option.letter}, ${option.title}`}
            >
              <Drawing frames={frames} scale={scale} notes={notes} />
              <Caption
                title={
                  <>
                    {option.letter}. {option.title}
                    {option.pick && <Tag tone="accent">{tx("Recommended")}</Tag>}
                  </>
                }
              >
                {option.tradeoff}
              </Caption>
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
                >
                  {decided ? tx`Choose ${option.letter} Instead` : tx`Choose ${option.letter}`}
                </Button>
              )}
              <Notes notes={notes} />
            </section>
          );
        })}
      </Stage>
      <label className={styles.change}>
        <span>{tx("What to change")}</span>
        <Input
          value={words}
          placeholder={tx("Optional. The Designer gets it with your choice.")}
          onChange={(e) => setDraft(place, e.target.value)}
        />
      </label>
    </>
  );
}

// ---------------------------------------------------------------------------
// Chosen

const THUMB = 64;

export function ChosenStage({
  measured,
  scale,
  book,
  page,
  frame,
  onOptions,
}: StageProps & { book: DesignBook; frame: DesignFrame | undefined; onOptions: () => void }) {
  const tx = useTx();
  const [placing, setPlacing] = useState(false);
  const [at, setAt] = useState<Point | null>(null);
  const spot = useRef<HTMLButtonElement>(null);
  const add = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (placing && !at) spot.current?.focus({ preventScroll: true });
  }, [placing, at]);
  const stop = () => {
    setPlacing(false);
    setAt(null);
    add.current?.focus({ preventScroll: true });
  };
  const notes = notesOn(book, frame ? [frame] : [], page.id);
  const others = page.choice?.options.filter((o) => o.letter !== page.choice?.chosen) ?? [];
  const letter = page.choice?.chosen;

  return (
    <Stage measured={measured}>
      <Drawing frames={frame ? [frame] : []} scale={scale} notes={notes}>
        {placing && !at && (
          <button
            ref={spot}
            type="button"
            className={styles.spot}
            aria-label={tx("Place the note here")}
            onClick={(e) => {
              const box = e.currentTarget.getBoundingClientRect();
              // Pressed with the keyboard there is no place: the middle.
              if (e.detail === 0 || !box.width || !box.height) return setAt({ x: 0.5, y: 0.5 });
              setAt({ x: (e.clientX - box.left) / box.width, y: (e.clientY - box.top) / box.height });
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
      <div className={styles.side}>
        <Notes notes={notes} />
        {frame && at && (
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
        )}
        {placing && !at && (
          <p className={styles.hint} role="status">
            {tx("Click the design where the note belongs.")}
          </p>
        )}
        <div className={styles.buttons}>
          <Button
            ref={add}
            icon="comment-add"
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
              })
            }
          >
            Ask for a Change
          </Button>
        </div>
        {others.map((o) => {
          const frames = book.frames.filter((f) => f.page === page.id && f.option === o.letter);
          const area = arranged(frames);
          return (
            <button key={o.letter} type="button" className={styles.other} onClick={onOptions}>
              {area.width > 0 && <Thumb frames={frames} scale={THUMB / area.width} />}
              <span>
                <b>
                  {o.letter}. {o.title}
                </b>
                <span>{tx("Not chosen")}</span>
              </span>
            </button>
          );
        })}
      </div>
    </Stage>
  );
}

/** A small picture of the drawings, for looking at only. */
function Thumb({ frames, scale }: { frames: readonly DesignFrame[]; scale: number }) {
  const area = arranged(frames);
  return (
    <span
      className={styles.thumb}
      style={{ width: area.width * scale, height: area.height * scale }}
      aria-hidden="true"
    >
      {area.frames.map(({ frame, x, y }) => (
        <span key={frame.id} className={styles.paper} style={{ left: x * scale, top: y * scale }}>
          <FramePicture html={frame.html} title={frame.title} width={frame.width} height={frame.height} scale={scale} />
        </span>
      ))}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Built

const UNKNOWN: Size = { width: 280, height: 500 };

export function BuiltStage({
  measured,
  scale,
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
  const size = frame ?? UNKNOWN;
  const box = { width: size.width * scale, height: size.height * scale };
  const differences = compared?.differences ?? [];
  const accept = async () => {
    setBusy(true);
    const done = await change({ type: "designAccept", page: page.id, candidate });
    setBusy(false);
    if (done) said.current?.focus({ preventScroll: true });
  };
  return (
    <Stage measured={measured}>
      <div className={styles.column}>
        {frame ? <Drawing frames={[frame]} scale={scale} /> : <Missing box={box} text={tx("Not drawn yet")} />}
        <Caption title={tx("Design")}>{page.choice ? tx("What you chose.") : null}</Caption>
      </div>
      <div className={styles.column}>
        <BuiltPicture
          picture={picture}
          box={box}
          phone={size.width <= PHONE}
          title={tx`${page.title}, as it was built`}
        />
        <Caption title={tx("Built")}>
          {picture && (compared?.picture ? <PictureTime atMs={compared.atMs} /> : tx("A picture its checks left."))}
        </Caption>
      </div>
      <div className={clsx(styles.side, styles.verdict)}>
        <p
          ref={said}
          tabIndex={-1}
          role="status"
          className={clsx(differs(compared) ? styles.bad : compared && styles.good)}
        >
          {compared && <Icon name={differs(compared) ? "warning" : "check"} size={16} />}
          {!compared
            ? tx("Not compared yet")
            : compared.accepted
              ? tx("You said it looks right")
              : differences.length === 0
                ? tx("Matches the design")
                : differences.length === 1
                  ? tx("One thing differs")
                  : tx`${differences.length} things differ`}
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
          <div className={styles.buttons}>
            {!compared?.accepted && (
              <Button variant="primary" disabled={busy} onClick={() => void accept()}>
                Looks Right
              </Button>
            )}
            <Button ref={back} disabled={busy} onClick={() => setWriting(true)}>
              Send Back With a Note
            </Button>
          </div>
        )}
        <Button icon="web" onClick={() => void openWorkView("browser")}>
          Open in Browser
        </Button>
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

/** The running product as it was recorded, as wide as its design. */
function BuiltPicture({
  picture,
  box,
  phone,
  title,
}: {
  picture: Proof | undefined;
  box: Size;
  phone: boolean;
  title: string;
}) {
  const tx = useTx();
  const loaded = useProof(picture);
  if (!picture) return <Missing box={box} text={tx("There is no picture of it yet.")} />;
  if (loaded.state === "loading") return <span className={styles.missing} style={box} aria-busy="true" />;
  const media = loaded.state === "ready" ? mediaSource(loaded.data) : null;
  if (media?.type !== "image") return <Missing box={box} text={tx("This picture is not kept on this host.")} />;
  return (
    <span className={styles.drawing} style={box}>
      <span className={clsx(styles.paper, styles.shot, phone && styles.phone)}>
        <img src={media.src} alt={title} draggable={false} />
      </span>
    </span>
  );
}
