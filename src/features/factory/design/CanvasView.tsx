/** The Canvas view of the Design tab: a page's frames, the whole book, or the options of a choice. */
import { formatBinding, isMacHost } from "@/platform/keymap";
import { useMemo, useRef, useState } from "react";
import clsx from "clsx";
import { tx as translate, useTx } from "@/platform/i18n";
import type { DesignBook, DesignChoice, DesignFrame, DesignPage } from "@/platform/ipc";
import { notifications } from "@/workbench/contributions";
import {
  Button,
  Icon,
  IconButton,
  Input,
  Menu,
  SegmentedControl,
  showContextMenu,
  Slider,
  Toolbar,
  type MenuItem,
} from "@/ui";
import { when } from "../shared/format";
import { voiceOf, Tag, TaskRef } from "../shared/ui";
import { setDraft, useFactory } from "../store";
import { addFiles } from "./addFiles";
import { Canvas, canvasControls, type CanvasNode } from "./Canvas";
import {
  commentsOn,
  entriesOf,
  framesOn,
  isHeldByOther,
  kindOf,
  layOutBook,
  layOutOptions,
  WHOLE_BOOK,
  type BookItem,
  type OptionGroup,
} from "./model";
import { EntryPicture, FramePicture } from "./Picture";
import { change, openComment, openEntry, placed, useDesign, writeAt, type CompareMode } from "./state";
import { boundsOf, toScreen, type Rect, type View } from "./viewport";
import styles from "./Canvas.module.css";

const presentOn = (book: DesignBook, page: string) => book.present.filter((p) => p.page === page);

// ---------------------------------------------------------------------------
// The tools under the canvas

function zoomItems(): MenuItem[] {
  const run = (f: (c: NonNullable<ReturnType<typeof canvasControls>>) => void) => () => {
    const c = canvasControls();
    if (c) f(c);
  };
  const key = (name: string) => (isMacHost() ? `${formatBinding("Meta+0").slice(0, -1)}${name}` : `Ctrl+${name}`);
  return [
    { label: "Zoom In", shortcut: key("+"), run: run((c) => c.zoomIn()) },
    { label: "Zoom Out", shortcut: key("−"), run: run((c) => c.zoomOut()) },
    { label: "Actual Size", shortcut: key("0"), run: run((c) => c.actualSize()) },
    { kind: "separator" },
    { label: "Fit Page", shortcut: formatBinding("Shift+1"), run: run((c) => c.fit()) },
    { label: "Fit Selection", shortcut: formatBinding("Shift+2"), run: run((c) => c.fitSelection()) },
  ];
}

export function addItems(page: string): MenuItem[] {
  return [
    { label: "Add From Files…", run: () => void addFiles() },
    ...(page === WHOLE_BOOK ? [] : [{ label: "Empty Frame", run: () => void addFrame(page) } satisfies MenuItem]),
  ];
}

/** An empty frame right of everything on the page, for a designer to draw in. */
async function addFrame(page: string) {
  const { book } = useDesign.getState();
  const all = boundsOf(book?.frames.filter((f) => f.page === page) ?? []);
  const frame: DesignFrame = {
    id: crypto.randomUUID(),
    page,
    title: translate("New frame"),
    note: null,
    x: all ? Math.round(all.x + all.width + 60) : 32,
    y: all ? Math.round(all.y) : 54,
    width: 375,
    height: 400,
    html: "",
    holder: null,
    option: null,
    entry: null,
    revision: 0,
  };
  if (await putFrame(frame)) useDesign.setState({ selection: [frame.id] });
}

/** Saves a new frame and lets go of it: whoever saves a frame holds it. */
async function putFrame(frame: DesignFrame): Promise<boolean> {
  if (!(await change({ type: "designFrameSave", frame }))) return false;
  await change({ type: "designHold", frame: frame.id, hold: false });
  return true;
}

function CanvasTools({ page, view }: { page: string; view: View }) {
  const tx = useTx();
  const tool = useDesign((s) => s.tool);
  const [open, setOpen] = useState<"add" | "zoom" | null>(null);
  const add = useRef<HTMLButtonElement>(null);
  const zoom = useRef<HTMLButtonElement>(null);
  return (
    <div className={styles.tools} data-canvas-ui="">
      <Toolbar aria-label={tx("Canvas tools")}>
        <button
          type="button"
          className={clsx(styles.tool, tool === "select" && styles.toolOn)}
          aria-pressed={tool === "select"}
          aria-label={tx("Select and move")}
          data-tooltip={tx("Select and move")}
          data-tooltip-shortcut="V"
          onClick={() => useDesign.setState({ tool: "select" })}
        >
          <svg width="14" height="16" viewBox="0 0 14 16" aria-hidden="true">
            <path d="M1 1l12 6-5.5 1.5L5 14z" />
          </svg>
        </button>
        <IconButton
          size="large"
          icon="comment-add"
          title="Comment"
          shortcut="C"
          pressed={tool === "comment"}
          onClick={() => useDesign.setState({ tool: tool === "comment" ? "select" : "comment" })}
        />
        <IconButton
          ref={add}
          size="large"
          icon="plus"
          title="Add a Frame, a Picture or a File"
          aria-haspopup="menu"
          aria-expanded={open === "add"}
          onClick={() => setOpen("add")}
        />
        <i className={styles.divider} aria-hidden="true" />
        <Button
          ref={zoom}
          size="small"
          variant="ghost"
          aria-haspopup="menu"
          aria-expanded={open === "zoom"}
          aria-label={tx`Zoom, ${Math.round(view.zoom * 100)} %`}
          onClick={() => setOpen("zoom")}
        >
          {`${Math.round(view.zoom * 100)} %`}
        </Button>
      </Toolbar>
      <Menu open={open === "add"} onClose={() => setOpen(null)} anchor={add} placement="top" items={addItems(page)} />
      <Menu open={open === "zoom"} onClose={() => setOpen(null)} anchor={zoom} placement="top" items={zoomItems()} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// A page of frames

async function removeFrame(frame: DesignFrame) {
  if (!(await change({ type: "designFrameRemove", frame: frame.id }))) return;
  notifications().notify({
    level: "info",
    title: translate`Removed ${frame.title}.`,
    key: `design-remove-${frame.id}`,
    system: false,
    actions: [{ label: "Undo", undo: true, run: () => void putFrame({ ...frame, holder: null }) }],
  });
}

function frameItems(book: DesignBook, page: string, id: string): MenuItem[] {
  const frame = book.frames.find((f) => f.id === id);
  if (!frame) return [];
  const entry = book.entries.find((e) => e.id === frame.entry || e.frame === frame.id);
  const taken = isHeldByOther(frame);
  return [
    { label: "Comment", shortcut: "C", run: () => writeAt(page, { frame: id, x: 0.5, y: 0.5 }) },
    ...(entry
      ? ([
          { label: "Show in the Book", run: () => openEntry(entry.id, entry.kind) },
          {
            label: "Earlier Versions",
            disabled: !entry.versions.some((v) => v.number < entry.version),
            run: () => useDesign.setState({ compare: { entry: entry.id, version: 0 } }),
          },
        ] satisfies MenuItem[])
      : []),
    { kind: "separator" },
    frame.holder === "You"
      ? { label: "Let Go of the Frame", run: () => void change({ type: "designHold", frame: id, hold: false }) }
      : {
          label: "Hold the Frame",
          disabled: taken,
          run: () => void change({ type: "designHold", frame: id, hold: true }),
        },
    { label: "Remove Frame", danger: true, disabled: taken, run: () => void removeFrame(frame) },
  ];
}

export function PageCanvas({ book, page }: { book: DesignBook; page: DesignPage }) {
  const tx = useTx();
  const moves = useDesign((s) => s.moves);
  const frames = useMemo(() => framesOn(book, page), [book, page]);
  const pictures = useMemo(() => new Map(frames.map((f) => [f.id, <FrameCard key={f.id} frame={f} />])), [frames]);
  const nodes = useMemo(
    () =>
      frames.map((frame): CanvasNode => {
        const f = placed(frame, moves);
        return {
          id: f.id,
          x: f.x,
          y: f.y,
          width: f.width,
          height: f.height,
          title: f.title,
          note: f.note,
          holder: f.holder,
          movable: !isHeldByOther(f),
          content: pictures.get(f.id),
        };
      }),
    [frames, moves, pictures],
  );
  return (
    <Canvas
      key={page.id}
      page={page.id}
      label={tx`Design canvas, page ${page.title}`}
      nodes={nodes}
      comments={commentsOn(book, page.id)}
      present={presentOn(book, page.id)}
      onMenu={(e, node) =>
        showContextMenu(
          e,
          node ? frameItems(book, page.id, node) : [...addItems(page.id), { kind: "separator" }, ...zoomItems()],
        )
      }
    >
      {(view) => (
        <>
          {!frames.length && (
            <p className={styles.hint}>{tx("Nothing is drawn on this page yet. Say what you want with a comment.")}</p>
          )}
          <CanvasTools page={page.id} view={view} />
        </>
      )}
    </Canvas>
  );
}

function FrameCard({ frame }: { frame: DesignFrame }) {
  return (
    <span className={styles.paper}>
      {frame.html ? (
        <FramePicture html={frame.html} title={frame.title} width={frame.width} height={frame.height} />
      ) : null}
    </span>
  );
}

// ---------------------------------------------------------------------------
// The whole book

function BookCard({ item }: { item: BookItem }) {
  const { entry, width, height } = item;
  const box = { width, height };
  return entry.kind === "screen" ? (
    <span className={styles.paper}>
      <EntryPicture entry={entry} box={box} crop />
    </span>
  ) : (
    <EntryPicture entry={entry} box={box} />
  );
}

export function BookCanvas({ book }: { book: DesignBook }) {
  const tx = useTx();
  const sections = useMemo(() => layOutBook(book), [book]);
  const nodes = useMemo(
    () =>
      sections.flatMap((s) =>
        s.items.map((item): CanvasNode => ({
          id: item.entry.id,
          x: item.x,
          y: item.y,
          width: item.width,
          height: item.height,
          title: item.entry.name,
          titled: s.card ? "none" : "below",
          content: <BookCard item={item} />,
        })),
      ),
    [sections],
  );
  const cards = sections.flatMap((s) => (s.card ? [s.card] : []));
  return (
    <Canvas
      page={WHOLE_BOOK}
      label={tx("Design canvas: everything in the book")}
      nodes={nodes}
      frame={boundsOf([...cards, ...nodes])}
      comments={commentsOn(book, WHOLE_BOOK)}
      present={presentOn(book, WHOLE_BOOK)}
      onMenu={(e, node) => {
        const entry = book.entries.find((x) => x.id === node);
        showContextMenu(
          e,
          entry
            ? [
                {
                  label: "Comment",
                  shortcut: "C",
                  run: () => writeAt(WHOLE_BOOK, { frame: entry.id, x: 0.5, y: 0.5 }),
                },
                { label: "Show in the Book", run: () => openEntry(entry.id, entry.kind) },
              ]
            : [...addItems(WHOLE_BOOK), { kind: "separator" }, ...zoomItems()],
        );
      }}
      backdrop={sections.map((s) => (
        <section key={s.kind} aria-hidden="true">
          <h3 className={styles.heading} style={{ left: s.x, top: s.y }}>
            {tx(kindOf(s.kind).title)}
          </h3>
          {s.card && (
            <span
              className={styles.paper}
              style={{ left: s.card.x, top: s.card.y, width: s.card.width, height: s.card.height }}
            />
          )}
        </section>
      ))}
    >
      {(view) => <CanvasTools page={WHOLE_BOOK} view={view} />}
    </Canvas>
  );
}

/** Brings one kind of the book onto the screen. */
export function showKind(book: DesignBook, kind: string | null) {
  useDesign.setState({
    selection: kind === null ? [] : entriesOf(book).flatMap((e) => (e.kind === kind ? [e.id] : [])),
  });
  const controls = canvasControls();
  if (kind === null) controls?.fit();
}

// ---------------------------------------------------------------------------
// Choosing

export const COMPARE_MODES: readonly { value: CompareMode; label: string; detail: string }[] = [
  { value: "side", label: "Side by side", detail: "All options at the same zoom" },
  { value: "one", label: "One at a time", detail: "The options in the same place, one over the other" },
  { value: "try", label: "Try them", detail: "Scroll, hover and type in each. Scripts do not run here" },
];

export function ChoiceCanvas({ book, page, choice }: { book: DesignBook; page: DesignPage; choice: DesignChoice }) {
  const tx = useTx();
  const mode = useDesign((s) => s.compareMode);
  const pick = choice.options.find((o) => o.pick)?.letter ?? null;
  const first = choice.chosen ?? pick ?? choice.options[0]?.letter ?? "A";
  const [top, setTop] = useState(first);
  const [through, setThrough] = useState(0);
  const [busy, setBusy] = useState(false);
  const one = mode === "one";
  const groups = useMemo(() => layOutOptions(book, page, one), [book, page, one]);
  const other = choice.options.find((o) => o.letter !== top)?.letter;
  const nodes = useMemo(() => {
    const strength = (letter: string) => (!one || letter === top ? 1 : letter === other ? through / 100 : 0);
    // The one shown through lies over the one on top.
    const order = one ? [...groups].sort((a, b) => Number(a.letter !== top) - Number(b.letter !== top)) : groups;
    return order.flatMap((g) =>
      g.frames.map((f): CanvasNode => ({
        id: f.id,
        x: f.x,
        y: f.y,
        width: f.width,
        height: f.height,
        title: f.title,
        titled: "none",
        marked: choice.state === "chosen" ? g.letter === choice.chosen : g.letter === pick && !one,
        opacity: strength(g.letter),
        content: (
          <span className={styles.paper}>
            <FramePicture
              html={f.html}
              title={`${g.letter}: ${f.title}`}
              width={f.width}
              height={f.height}
              live={mode === "try"}
            />
          </span>
        ),
      })),
    );
  }, [groups, one, top, other, through, choice, pick, mode]);

  const choose = async (option: string) => {
    setBusy(true);
    // The options stay on screen, with the chosen one marked.
    useDesign.setState({ options: true });
    await change({ type: "designChoose", page: page.id, option });
    setBusy(false);
  };
  const extent = boundsOf(groups.map((g): Rect => ({ x: g.x, y: 0, width: g.width, height: g.y + g.height + 130 })));

  return (
    <Canvas
      key={`${page.id}:${one}`}
      page={one ? `${page.id}:one` : page.id}
      label={tx`Choose between the options of ${page.title}`}
      nodes={nodes}
      frame={extent}
      comments={commentsOn(book, page.id)}
      present={presentOn(book, page.id)}
    >
      {(view) => (
        <>
          <div className={styles.question}>
            <h2>{choice.question}</h2>
            {page.task !== null && (
              <span data-canvas-ui="">
                {tx("Feeds")} <Fed task={page.task} />
              </span>
            )}
            {choice.state === "chosen" && (
              <span>
                {tx`${tx(voiceOf(choice.by ?? "You"))} chose ${choice.chosen ?? ""}`}
                {choice.atMs !== null && ` · ${when(choice.atMs)}`}
              </span>
            )}
          </div>
          {one && choice.options.length > 1 && (
            <div className={styles.flip} data-canvas-ui="">
              <SegmentedControl
                aria-label="Option shown"
                value={top}
                options={choice.options.map((o) => ({ value: o.letter, label: o.letter, detail: o.title }))}
                onChange={(letter) => {
                  setTop(letter);
                  setThrough(0);
                }}
              />
              {other && (
                <span className={styles.through}>
                  {tx`Show ${other} over it`}
                  <Slider
                    aria-label={tx`Show ${other} over it`}
                    min={0}
                    max={100}
                    unit=" %"
                    value={through}
                    onChange={setThrough}
                  />
                </span>
              )}
            </div>
          )}
          {groups
            .filter((g) => !one || g.letter === top)
            .map((g) => (
              <OptionChrome
                key={g.letter}
                group={g}
                view={view}
                choice={choice}
                pick={pick}
                busy={busy}
                onChoose={choose}
              />
            ))}
          {choice.state === "open" && <MixBar page={page} choice={choice} groups={groups} />}
        </>
      )}
    </Canvas>
  );
}

/** The task a choice is for: what is built from the chosen one. */
function Fed({ task }: { task: number }) {
  const title = useFactory(({ factory }) =>
    factory ? [...factory.cards, ...factory.setAside].find((c) => c.id === task)?.title : undefined,
  );
  return <TaskRef id={task} title={title} />;
}

function OptionChrome({
  group,
  view,
  choice,
  pick,
  busy,
  onChoose,
}: {
  group: OptionGroup;
  view: View;
  choice: DesignChoice;
  pick: string | null;
  busy: boolean;
  onChoose: (letter: string) => Promise<void>;
}) {
  const tx = useTx();
  const option = choice.options.find((o) => o.letter === group.letter)!;
  const at = toScreen(view, group);
  const width = Math.max(200, group.width * view.zoom);
  const bottom = at.y + group.height * view.zoom;
  const decided = choice.state === "chosen";
  const chosen = decided && choice.chosen === option.letter;
  const strong = decided ? chosen : option.letter === pick;
  return (
    <section aria-label={tx`Option ${option.letter}, ${option.title}`}>
      <div className={styles.optionHead} style={{ left: at.x, top: at.y - 34, width }}>
        <span className={clsx(styles.letter, strong && styles.letterOn)}>{option.letter}</span>
        <b>{option.title}</b>
        {option.pick && <Tag tone="accent">{tx("Recommended")}</Tag>}
        {decided && (chosen ? <Tag tone="success">{tx("Chosen")}</Tag> : <Tag>{tx("Kept in history")}</Tag>)}
      </div>
      <div className={styles.optionFoot} style={{ left: at.x, top: bottom + 14, width }} data-canvas-ui="">
        <p>{option.tradeoff}</p>
        {!chosen && (
          <Button
            variant={strong ? "primary" : "secondary"}
            disabled={busy}
            onClick={() => void onChoose(option.letter)}
          >
            {decided ? tx`Choose ${option.letter} Instead` : tx`Choose ${option.letter}`}
          </Button>
        )}
      </div>
    </section>
  );
}

/** "Take from A … and from B …" as one request. */
export const mixText = (parts: readonly { letter: string; take: string }[]) =>
  parts
    .filter((p) => p.take.trim())
    .map((p) => translate`From ${p.letter}: ${p.take.trim().replace(/\.$/, "")}.`)
    .join(" ");

function MixBar({ page, choice, groups }: { page: DesignPage; choice: DesignChoice; groups: readonly OptionGroup[] }) {
  const tx = useTx();
  const place = `design:mix:${page.id}`;
  const text = useFactory((s) => s.drafts[place] ?? "");
  const [parts, setParts] = useState<Record<string, string> | null>(null);
  const [busy, setBusy] = useState(false);
  const request = parts
    ? mixText(choice.options.map((o) => ({ letter: o.letter, take: parts[o.letter] ?? "" })))
    : text.trim();
  const send = async () => {
    if (!request || busy) return;
    setBusy(true);
    const receipt = await change({ type: "designMix", page: page.id, text: request });
    setBusy(false);
    if (!receipt) return;
    setDraft(place, "");
    setParts(null);
  };
  const last = groups.at(-1);
  const [a, b] = choice.options;
  return (
    <form
      data-canvas-ui=""
      aria-label={tx("Other answers")}
      className={styles.mix}
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      {choice.mix && (
        <p className={styles.asked} role="status">
          <Icon name="check" size={14} />
          {tx`You asked for a mix: “${choice.mix}”. It is being drawn as another option.`}
        </p>
      )}
      {parts && (
        <div className={styles.parts}>
          {choice.options.map((o, i) => (
            <label key={o.letter}>
              <span>{tx`From ${o.letter}, ${o.title}`}</span>
              <Input
                autoFocus={i === 0}
                value={parts[o.letter] ?? ""}
                placeholder={tx("What to take")}
                onChange={(e) => setParts({ ...parts, [o.letter]: e.target.value })}
              />
            </label>
          ))}
        </div>
      )}
      <div className={styles.mixRow}>
        <Icon name="toolwindow-comments" size={14} />
        {parts ? (
          <span className={styles.mixText}>{request || tx("Say what to take from each")}</span>
        ) : (
          <Input
            variant="bare"
            className={styles.mixText}
            value={text}
            aria-label={tx("Mix them")}
            placeholder={
              a && b
                ? tx`Or mix them: “${b.letter}, with the best part of ${a.letter} on top”`
                : tx("Or ask for a change")
            }
            onChange={(e) => setDraft(place, e.target.value)}
          />
        )}
        <Button size="small" variant="ghost" aria-pressed={parts !== null} onClick={() => setParts(parts ? null : {})}>
          Take From Each
        </Button>
        <Button
          size="small"
          variant="ghost"
          icon="plus"
          onClick={() => {
            openComment(null);
            writeAt(
              page.id,
              { frame: null, x: last ? last.x + last.width + 40 : 32, y: last?.y ?? 98 },
              tx("Please draw another option: "),
            );
          }}
        >
          Draw Another
        </Button>
        <IconButton type="submit" icon="arrow-up" title="Send" disabled={!request || busy} />
      </div>
    </form>
  );
}
