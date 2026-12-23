/** The Design view of the Work tab: what the person decides about a design, from its brief to what was built. */
import { useCallback, useEffect, useRef, useState } from "react";
import clsx from "clsx";
import { executeAction } from "@/platform/actions";
import { t, useTx } from "@/platform/i18n";
import type { DesignBook, DesignPage, TaskCard } from "@/platform/ipc";
import { Button, EmptyState, Icon, IconButton, Select, Spinner, tooltipAttrs } from "@/ui";
import { notifications } from "@/workbench/contributions";
import { useSaySeen } from "../place/seen";
import { nameOf, taskName } from "../shared/names";
import { TaskRef } from "../shared/ui";
import { loadTask, useFactory } from "../store";
import { lettersOf } from "./model";
import { loadBook, openEntry, useDesign, wantBook } from "./state";
import { zoomStep, type Size } from "./viewport";
import {
  arranged,
  builtNow,
  cardOf,
  chosenFrames,
  comparedNow,
  isReached,
  optionsOf,
  showStep,
  showWorkPage,
  stageFit,
  stepNow,
  stepsOf,
  useWorkDesign,
  waits,
  workPages,
  type Around,
  type WorkStep,
} from "./work";
import { BriefStage, BuiltStage, ChosenStage, OptionsStage } from "./WorkStage";
import styles from "./WorkDesign.module.css";

const openBook = async () => {
  await executeAction("factory.design.open");
  openEntry(null);
};

export function WorkDesign() {
  const tx = useTx();
  const book = useDesign((s) => s.book);
  const error = useDesign((s) => s.error);
  const factory = useFactory((s) => s.factory);
  const wanted = useWorkDesign((s) => s.page);
  useEffect(wantBook, []);
  const pages = book ? workPages(book) : [];
  const page = pages.find((p) => p.id === wanted) ?? pages[0];
  const shown = page?.id ?? null;
  useSaySeen("work:design", page ? tx`Design, ${page.title}` : null);
  // It stays on this one when another starts to wait.
  useEffect(() => {
    if (shown !== null && shown !== wanted) showWorkPage(shown);
  }, [shown, wanted]);

  if (!book)
    return (
      <div className={styles.work}>
        {error ? (
          <EmptyState
            title={tx("The design book could not be read")}
            actions={<Button onClick={() => void loadBook()}>Try Again</Button>}
          >
            {error}
          </EmptyState>
        ) : (
          <span className={styles.empty}>
            <Spinner />
          </span>
        )}
      </div>
    );
  if (!page)
    return (
      <div className={styles.work}>
        <div className={styles.empty}>
          <Icon name="layers" size={24} />
          <b>{tx("No design yet")}</b>
          <p>
            {tx("A task gets one when it changes what people see. The Designer draws it before the Builder starts.")}
          </p>
          <Button onClick={() => void openBook()}>Open the Design Book</Button>
        </div>
      </div>
    );
  return (
    <div className={styles.work}>
      <div className={styles.columns}>
        <nav className={styles.list} aria-label={tx("Designs")}>
          <ul>
            {pages.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  className={styles.row}
                  aria-current={p === page ? "page" : undefined}
                  onClick={() => showWorkPage(p.id)}
                >
                  <span className={styles.name}>
                    <span>{p.title}</span>
                    <span className={clsx(styles.standing, waits(p) && styles.waiting)}>
                      <Standing book={book} page={p} card={cardOf(factory, p)} />
                    </span>
                  </span>
                  {p.task !== null && <span className={styles.ref}>{taskName(p.task)}</span>}
                </button>
              </li>
            ))}
          </ul>
          <div className={styles.more}>
            <Button size="small" variant="ghost" icon="toolwindow-documentation" onClick={() => void openBook()}>
              Open the Design Book
            </Button>
            <Button
              size="small"
              variant="ghost"
              icon="layers"
              onClick={() => void executeAction("factory.design.open", { page: page.id })}
            >
              Open the Canvas
            </Button>
          </div>
        </nav>
        <Viewer key={page.id} book={book} page={page} card={cardOf(factory, page)} />
      </div>
    </div>
  );
}

/** Where a design stands, in a few words. */
function Standing({ book, page, card }: { book: DesignBook; page: DesignPage; card: TaskCard | undefined }) {
  const tx = useTx();
  if (waits(page)) {
    const count = page.choice!.options.length;
    return tx`${count} options, waits for you`;
  }
  if (page.choice?.state === "open") return tx("A mix is being drawn");
  const screens = chosenFrames(book, page).length;
  const compared = comparedNow(page, card);
  if (compared) {
    const differ = compared.accepted ? 0 : compared.differences.length;
    if (differ === 0) return tx("Built, matches");
    return differ === 1 ? tx("Built, one difference") : tx`Built, ${differ} differences`;
  }
  if (builtNow(card) !== null) return screens > 1 ? tx`${screens} screens, built` : tx("Built");
  if (card?.state === "building" && page.built && page.built.candidate === card.candidate)
    return tx("Sent back, being built again");
  if (page.choice) {
    const letter = page.choice.chosen ?? "";
    return tx`Option ${letter} chosen`;
  }
  if (screens === 0) return tx("Being drawn");
  return screens === 1 ? tx("One screen") : tx`${screens} screens`;
}

/** The padding of the stage, on both sides. */
const PADDING = 48;

/** The room the stage has, whatever is scrolled in it. */
function useRoom() {
  const [room, setRoom] = useState<Size>({ width: 0, height: 0 });
  const measured = useCallback((el: HTMLElement | null) => {
    if (!el) return;
    const measure = () => setRoom({ width: el.clientWidth - PADDING, height: el.clientHeight - PADDING });
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [measured, room] as const;
}

const AROUND: Record<WorkStep, Around> = {
  brief: { gap: 48, words: 300, below: 70 },
  options: { gap: 48, words: 0, below: 112 },
  chosen: { gap: 48, words: 280, below: 0 },
  built: { gap: 32, words: 190, below: 70 },
};

function Viewer({ book, page, card }: { book: DesignBook; page: DesignPage; card: TaskCard | undefined }) {
  const tx = useTx();
  const asked = useWorkDesign((s) => s.step);
  const wantedFrame = useWorkDesign((s) => s.frame);
  const wantedZoom = useWorkDesign((s) => s.zoom);
  const detail = useFactory((s) => (page.task === null ? undefined : s.details.get(page.task)));
  const [measured, room] = useRoom();
  const current = useRef<HTMLButtonElement>(null);
  const [moved, setMoved] = useState(0);

  useEffect(() => {
    if (page.task !== null && !useFactory.getState().details.has(page.task)) loadTask(page.task).catch(() => undefined);
  }, [page.task]);
  // The button that was pressed is gone with the step it was on.
  useEffect(() => {
    if (moved) current.current?.focus({ preventScroll: true });
  }, [moved]);

  const now = stepNow(book, page, card);
  const step = asked && stepsOf(page).includes(asked) && isReached(page, asked, now) ? asked : now;
  const frames = chosenFrames(book, page);
  const frame = frames.find((f) => f.id === wantedFrame) ?? frames[0];
  const options = step === "options" ? optionsOf(book, page) : [];
  const parts =
    step === "options"
      ? options.map((o) => arranged(o.frames))
      : frame
        ? step === "built"
          ? [frame, frame]
          : [frame]
        : [];
  const fit = stageFit(room, parts, AROUND[step]);
  const scale = wantedZoom ?? fit.scale;
  const stage = { measured, scale, fit, page };
  const zoom = (by: 1 | -1) => useWorkDesign.setState({ zoom: zoomStep(scale, by) });

  /** Another step is shown because of what was just done; the keyboard goes on from there. */
  const goOn = (next: WorkStep) => {
    showStep(page.id, next);
    setMoved((n) => n + 1);
  };
  const say = (title: string, body?: string) =>
    notifications().notify({
      level: "info",
      title,
      ...(body && { body }),
      key: "factory.design.step",
      userInitiated: true,
      system: false,
    });
  const go = (next: WorkStep) => {
    if (isReached(page, next, now)) return showStep(page.id, next);
    if (page.choice && now === "options") {
      const letters = lettersOf(page.choice, (a, b) => tx`${a} or ${b}`);
      return say(tx`Choose ${letters} first.`);
    }
    if (next === "chosen") return say(tx("It is not drawn yet."));
    say(
      tx("It is not built yet."),
      card === undefined
        ? undefined
        : card.state === "building"
          ? tx`${nameOf(card)} is being built now.`
          : tx`The Builder starts when ${nameOf(card)} is in Building.`,
    );
  };

  return (
    <section className={styles.viewer} aria-label={page.title}>
      <header className={styles.head}>
        <div className={styles.about}>
          <h2>{page.title}</h2>
          {page.task !== null && (
            <span className={styles.task}>
              <TaskRef id={page.task} />
            </span>
          )}
          {(step === "chosen" || step === "built") && frame && frames.length > 1 && (
            <Select
              aria-label="Screen shown"
              variant="chip"
              value={frame.id}
              options={frames.map((f) => ({ value: f.id, label: f.title }))}
              onChange={(id) => useWorkDesign.setState({ frame: id, note: null })}
            />
          )}
        </div>
        <ol className={styles.steps} aria-label={tx("Steps of the design")}>
          {stepsOf(page).map((s) => (
            <li key={s}>
              <button
                ref={s === step ? current : undefined}
                type="button"
                aria-current={s === step ? "step" : undefined}
                aria-disabled={!isReached(page, s, now) || undefined}
                onClick={() => go(s)}
              >
                {s === "options" && waits(page) ? (
                  <i className={styles.dot} />
                ) : isDone(page, card, s, now) ? (
                  <Icon name="check" size={12} />
                ) : null}
                <StepName page={page} step={s} />
              </button>
            </li>
          ))}
        </ol>
        <div className={styles.zoom}>
          <IconButton icon="minus" title="Zoom Out" onClick={() => zoom(-1)} />
          <button
            type="button"
            onClick={() => useWorkDesign.setState({ zoom: null })}
            {...tooltipAttrs("Fit to Window")}
          >
            {Math.round(scale * 100)}%
          </button>
          <IconButton icon="plus" title="Zoom In" onClick={() => zoom(1)} />
        </div>
      </header>
      {step === "brief" ? (
        <BriefStage {...stage} book={book} detail={detail} />
      ) : step === "options" ? (
        <OptionsStage
          {...stage}
          options={options}
          onChosen={(letter) => {
            goOn("chosen");
            say(tx`Option ${letter} is chosen.`, page.task === null ? undefined : tx("The Builder has it."));
          }}
        />
      ) : step === "chosen" ? (
        <ChosenStage key={frame?.id} {...stage} book={book} frame={frame} />
      ) : (
        <BuiltStage
          {...stage}
          frame={frame}
          card={card!}
          detail={detail}
          onSentBack={(id) => {
            goOn("chosen");
            say(tx("Sent back with your note."), tx`The Builder works on ${taskName(id)} again.`);
          }}
        />
      )}
    </section>
  );
}

/** A step is done when the next one is reached; the last one when what was built is right. */
function isDone(page: DesignPage, card: TaskCard | undefined, step: WorkStep, now: WorkStep): boolean {
  if (step === "built") {
    const compared = comparedNow(page, card);
    return !!compared && (compared.accepted || !compared.differences.length);
  }
  return isReached(page, step, now) && step !== now;
}

function StepName({ page, step }: { page: DesignPage; step: WorkStep }) {
  const tx = useTx();
  switch (step) {
    case "brief":
      return tx("Brief");
    case "options":
      return t("factory.design.options");
    case "chosen":
      return page.choice ? tx("Chosen") : tx("Design");
    case "built":
      return tx("Built");
  }
}
