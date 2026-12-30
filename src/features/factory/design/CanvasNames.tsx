/** The names on the canvas: over their lines, at the edge when those have passed it, beside the sheet when it is small. */
import { useMemo, useRef, type CSSProperties } from "react";
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import type { DesignBook, DesignPage } from "@/platform/ipc";
import { Button, Icon, IconButton, StatusMark, tooltipAttrs } from "@/ui";
import {
  bandTop,
  besideNames,
  fitNames,
  heldBand,
  heldNames,
  NAME_OVER,
  namesBeside,
  onScreen,
  titleTop,
  type Around,
} from "./canvasRules";
import { featuresOn, storyOf, type Feature } from "./features";
import { designsIn, type PlacedBand, type PlacedDesign, type PlacedRun, type Placement } from "./place";
import {
  countOf,
  featureSteps,
  pressStep,
  rowStep,
  standingIn,
  standingOfFeature,
  stepTip,
  type NextStep,
  type Standing,
} from "./standing";
import { useDesign } from "./state";
import { StoryField } from "./StoryField";
import { drawnArea, type Size, type View } from "./viewport";
import { builtLine } from "./asBuilt";
import styles from "./Canvas.module.css";

/** Narrower than this a line has no room for the standing in words, or for its step. */
const WORDS_ROOM = 200;
const STEP_ROOM = 90;

export interface NamesProps {
  book: DesignBook;
  placement: Placement;
  view: View;
  screen: Size;
  around: Around;
  /** What stands behind a design's name, by the design's key. */
  notes?: ReadonlyMap<string, string>;
  /** The run a note stands on when its design has more than one. */
  noted?: string | null;
  faded: ReadonlySet<string> | null;
  /** A small window has no steps and no story at its names: its one step is in its bar. */
  large: boolean;
  onBand: (key: string) => void;
  onDesign: (key: string) => void;
}

function Step({ step, words }: { step: NextStep; words?: boolean }) {
  const off = {
    // It keeps the keyboard and says why, which a disabled one can't.
    "aria-disabled": step.why !== undefined || undefined,
    "aria-description": step.why ?? step.tip,
    tabIndex: -1,
    "data-canvas-ui": "",
  };
  return words ? (
    <Button
      size="small"
      onClick={(e) => pressStep(step, e.currentTarget)}
      {...off}
      {...tooltipAttrs(step.why, undefined, true)}
    >
      <span>{step.alone ?? step.label}</span>
    </Button>
  ) : (
    <IconButton
      size="small"
      icon={step.icon}
      aria-label={step.alone ?? step.label}
      onClick={(e) => pressStep(step, e.currentTarget)}
      {...off}
      {...tooltipAttrs(stepTip(step), undefined, true)}
    />
  );
}

function useBandFacts(book: DesignBook, steps: boolean) {
  const tx = useTx();
  const features = useMemo(() => new Map(featuresOn(book).map((f) => [f.id, f])), [book]);
  return (band: PlacedBand) => {
    const feature = band.kind === "coming" ? features.get(band.group ?? "") : undefined;
    const group = book.groups.find((g) => g.id === band.group);
    const title =
      band.kind === "components"
        ? tx("Components")
        : band.kind === "assets"
          ? tx("Assets")
          : group?.title || tx("Other");
    const { count } = band;
    const screens = count === 1 ? tx("1 screen") : tx`${count} screens`;
    return {
      feature,
      title,
      standing: feature ? standingOfFeature(feature) : null,
      count: feature ? countOf(feature) : band.kind === "built" ? screens : String(count),
      step: steps && feature ? featureSteps(book, feature)[0] : undefined,
    };
  };
}

/** Mark, name, how many, and at the right the step. */
function BandLine({
  title,
  standing,
  count,
  step,
  label,
  kind,
  onGo,
}: {
  title: string;
  standing: Standing | null;
  count: string;
  step: NextStep | undefined;
  label: string;
  kind: PlacedBand["kind"];
  onGo: () => void;
}) {
  const tx = useTx();
  return (
    <>
      {standing && <StatusMark kind={standing.icon} label={standing.text} iconOnly />}
      <button
        type="button"
        tabIndex={-1}
        data-canvas-ui=""
        className={styles.title}
        aria-label={label}
        onClick={onGo}
        {...tooltipAttrs([title, standing?.text].filter(Boolean).join("\n"), undefined, true)}
      >
        <b>{title}</b>
        {kind === "built" && <span>{tx("Built")}</span>}
      </button>
      <span className={styles.count}>{count}</span>
      <span className={styles.sectionGrow} />
      {step && <Step step={step} words={step.icon === "check"} />}
    </>
  );
}

function Story({ feature, style }: { feature: Feature; style: CSSProperties }) {
  const tx = useTx();
  const telling = useDesign((s) => s.telling === feature.id);
  const story = storyOf(feature);
  const edit = useRef<HTMLButtonElement>(null);
  const start = () => useDesign.setState({ telling: feature.id });
  if (telling)
    return (
      <div className={clsx(styles.say, styles.saying)} style={style} data-canvas-ui="scrolls">
        <StoryField
          feature={feature}
          autoFocus
          onEnd={(toButton) => {
            useDesign.setState({ telling: null });
            // The button is only there again after this.
            if (toButton) requestAnimationFrame(() => edit.current?.focus({ preventScroll: true }));
          }}
        />
      </div>
    );
  return (
    <div className={styles.say} style={style} data-canvas-ui="">
      <Icon name="ticket-story" size={14} />
      <button
        ref={edit}
        type="button"
        tabIndex={-1}
        aria-label={story === null ? undefined : tx("Change the Story")}
        aria-description={story ?? undefined}
        // One press is for reading: only without a story does it begin one.
        onClick={(e) => (story === null || e.detail === 0) && start()}
        onDoubleClick={start}
        {...tooltipAttrs(story ?? undefined, undefined, true)}
      >
        {story ?? tx("Say who wants this and why")}
      </button>
    </div>
  );
}

interface RunFacts {
  title: string;
  standing: Standing | null;
  /** Behind the name. */
  said: string | null;
  step: NextStep | undefined;
}

function useRunFacts(book: DesignBook, steps: boolean) {
  const tx = useTx();
  return (design: PlacedDesign, run: PlacedRun | null): RunFacts => {
    if (design.entry !== null) {
      const entry = book.entries.find((e) => e.id === design.entry);
      return { title: entry?.name ?? "", standing: null, said: null, step: undefined };
    }
    const page = book.pages.find((p) => p.id === design.page) as DesignPage;
    if (!run) {
      const isNext = page.shelf === "next";
      return {
        title: page.title,
        standing: isNext ? standingIn(book, page) : null,
        said: isNext ? null : tx("Built"),
        step: steps && isNext ? rowStep(book, page) : undefined,
      };
    }
    const frame = book.frames.find((f) => f.id === run.of[0]);
    if (run.role === "built")
      return { title: frame?.title ?? page.title, standing: null, said: tx("Built"), step: undefined };
    if (run.role === "asBuilt")
      return { title: tx("As built"), standing: null, said: builtLine(page), step: undefined };
    // The first of a design's own lines has its name; the others are told apart by their screen.
    const own = design.stacks.flatMap((s) => s.runs.filter((r) => r.role === "proposal" || r.role === "option"));
    const several = own.length > 1 && run.role === "proposal" && frame && frame.title !== page.title;
    const isFirst = own[0] === run;
    return {
      title: several ? `${page.title}, ${frame.title}` : page.title,
      standing: isFirst ? standingIn(book, page) : null,
      said: null,
      step: steps && isFirst ? rowStep(book, page) : undefined,
    };
  };
}

interface NameProps {
  facts: RunFacts;
  /** For a press: `null` for a built screen, which has nowhere else to go. */
  onGo: (() => void) | null;
  label: string;
  note?: string;
  style: CSSProperties & { width: number };
  held?: boolean;
  name: string;
}

function Name({ facts: { title, standing, said, step }, onGo, label, note, style, held, name }: NameProps) {
  const words = [said, note].filter(Boolean).join(", ");
  const tip = tooltipAttrs([title, words, standing?.text].filter(Boolean).join("\n"), undefined, true);
  return (
    <div className={clsx(styles.line, held && styles.held)} data-name={name} style={style}>
      {standing && <StatusMark kind={standing.icon} label={standing.text} iconOnly size={12} />}
      {onGo ? (
        <button
          type="button"
          tabIndex={-1}
          data-canvas-ui=""
          className={styles.title}
          aria-label={label}
          onClick={onGo}
          {...tip}
        >
          <b>{title}</b>
          {words && <span>{words}</span>}
        </button>
      ) : (
        <span className={styles.title} {...tip}>
          <b>{title}</b>
          {words && <span>{words}</span>}
        </span>
      )}
      {standing && !held && style.width >= WORDS_ROOM && <span className={styles.standing}>{standing.text}</span>}
      <span className={styles.sectionGrow} />
      {step && !held && style.width >= STEP_ROOM && <Step step={step} />}
    </div>
  );
}

export function Names(props: NamesProps) {
  const { book, placement, view, screen, around, notes, noted, faded, large, onBand, onDesign } = props;
  const tx = useTx();
  // Approve is off while something is being approved.
  useDesign((s) => s.approving);
  const bandFacts = useBandFacts(book, large);
  const runFacts = useRunFacts(book, large);
  const beside = namesBeside(placement, view.zoom, screen, around);
  if (!screen.width) return null;

  const isNear = (y: number) => y > -60 && y < screen.height + 10;
  const left = Math.max(view.x, 8);
  const width = Math.min(view.x + placement.width * view.zoom, screen.width - 12) - left;
  // The names stand up to a design's height over its rectangle, so a little more is looked at.
  const area = drawnArea(view, screen, 0.2);
  const designs = designsIn(placement, area);
  const noteOf = (design: PlacedDesign, run: PlacedRun | null) => {
    const note = notes?.get(design.key);
    if (note === undefined || !run) return note;
    const runs = design.stacks.flatMap((s) => s.runs);
    const on = runs.find((r) => noted != null && r.frames.includes(noted)) ?? runs[0];
    return on === run ? note : undefined;
  };
  const lines = new Map<
    number,
    (Parameters<typeof fitNames>[0][number] & { design: PlacedDesign; run: PlacedRun | null })[]
  >();
  if (!beside)
    for (const design of designs) {
      const runs = design.stacks.length ? design.stacks.flatMap((s) => s.runs) : [null];
      for (const run of runs) {
        const r = onScreen(view, run ?? design);
        const y = Math.round(r.y - NAME_OVER);
        if (!isNear(y) || r.x > screen.width || r.x + r.width < 0) continue;
        const name = {
          key: run?.key ?? design.key,
          left: Math.max(r.x, 8),
          right: Math.min(r.x + r.width, screen.width - 8),
          y,
        };
        const level = lines.get(y);
        if (level) level.push({ ...name, design, run });
        else lines.set(y, [{ ...name, design, run }]);
      }
    }
  const held = heldBand(placement, view, around);
  const heldFacts = held && bandFacts(held.band);

  return (
    <>
      {placement.bands.map((band) => {
        const y = bandTop(placement, band, view);
        if (!isNear(y) || held?.band === band) return null;
        const { feature, ...facts } = bandFacts(band);
        return (
          <section key={band.key} aria-label={facts.title}>
            <div className={styles.section} data-band={band.key} style={{ left, top: y, width }}>
              <BandLine {...facts} kind={band.kind} label={tx`Open ${facts.title}`} onGo={() => onBand(band.key)} />
            </div>
            {large && feature?.group && !beside && (
              <Story feature={feature} style={{ left, top: y + 26, maxWidth: width }} />
            )}
          </section>
        );
      })}

      {!beside &&
        placement.titles.map((title) => {
          const r = onScreen(view, title);
          const y = r.y > screen.height || r.y + r.height < -200 ? -Infinity : titleTop(placement, title, view);
          return isNear(y) && r.x < screen.width && r.x + r.width > 0 ? (
            <h3
              key={title.key}
              className={styles.rowTitle}
              style={{ left: Math.max(r.x, 8), top: y, maxWidth: Math.max(60, r.x + r.width - Math.max(r.x, 8)) }}
            >
              {title.text}
            </h3>
          ) : null;
        })}

      {[...lines].flatMap(([, level]) =>
        fitNames(level, screen).map(({ key, design, run, left, right, y }) => {
          const facts = runFacts(design, run);
          return (
            <div key={key} style={faded?.has(design.key) ? { opacity: 0.4 } : undefined}>
              <Name
                name={design.key}
                facts={facts}
                note={noteOf(design, run)}
                label={tx`Open ${facts.title}`}
                onGo={run?.role === "built" || run?.role === "asBuilt" ? null : () => onDesign(design.key)}
                style={{ left, top: y, width: right - left }}
              />
            </div>
          );
        }),
      )}

      {besideNames(placement, view, screen, around).map(({ y, designs, more }) => (
        <div key={designs[0]!.key} className={styles.besides} style={{ top: y, width: Math.max(60, view.x - 20) }}>
          {designs.map((design, i) => {
            const { title, standing } = runFacts(design, null);
            const note = noteOf(design, null);
            return (
              <button
                key={design.key}
                type="button"
                tabIndex={-1}
                data-canvas-ui=""
                data-name={design.key}
                className={styles.title}
                aria-label={tx`Open ${title}`}
                onClick={() => onDesign(design.key)}
                {...tooltipAttrs([title, note, standing?.text].filter(Boolean).join("\n"), undefined, true)}
              >
                <b>{title}</b>
                {note && <span>{note}</span>}
                {more > 0 && i === designs.length - 1 && <span>+{more}</span>}
              </button>
            );
          })}
        </div>
      ))}

      {heldNames(placement, view, screen, around).map(({ key, left, right, y }) => {
        const design = placement.designByKey.get(key)!;
        const facts = runFacts(design, null);
        return (
          <Name
            key={key}
            held
            name={key}
            facts={facts}
            note={noteOf(design, null)}
            label={tx`${facts.title}, back to its start`}
            onGo={() => onDesign(key)}
            style={{ left, top: y, width: right - left }}
          />
        );
      })}

      {held && heldFacts && (
        <div className={styles.stay} data-band={held.band.key} data-canvas-ui="" style={{ top: held.y }}>
          <BandLine
            title={heldFacts.title}
            standing={heldFacts.standing}
            count={heldFacts.count}
            step={heldFacts.step}
            kind={held.band.kind}
            label={tx`${heldFacts.title}, back to its start`}
            onGo={() => onBand(held.band.key)}
          />
        </div>
      )}
    </>
  );
}
