/** Many designs on the canvas: all features of Coming Next, or one feature. A picture opens its design. */
import { useEffect, useMemo, useRef } from "react";
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import type { DesignBook } from "@/platform/ipc";
import { IconButton, showContextMenu, StatusMark, tooltipAttrs } from "@/ui";
import { Canvas, type CanvasNode } from "./Canvas";
import { CanvasTools, zoomItems } from "./CanvasView";
import { featuresOn, type Feature } from "./features";
import { HEADING, layOutFeature, layOutShelf, type OverviewItem, type OverviewSection } from "./overviewLayout";
import { pageItems } from "./PageTree";
import { FrameTop } from "./Picture";
import { countOf, featureSteps, pressStep, rowStep, showOf, standingIn, standingOfFeature, stepTip } from "./standing";
import { openFeature, openPage, useDesign, writeAt } from "./state";
import { boundsOf, drawnArea, intersects, toScreen, type Size, type View } from "./viewport";
import styles from "./Canvas.module.css";

/** Narrower than this on screen a picture has no room for a mark. */
const MARK_ROOM = 36;
const NAME_ROOM = 44;

/** Where the keyboard goes back to when a design or a feature is left for what is over it. */
const placeOf = ({ of }: OverviewSection) =>
  of.type === "feature" ? of.feature.id : of.type === "design" ? of.page.id : null;

export function Overview({ book, feature }: { book: DesignBook; feature: Feature | undefined }) {
  const tx = useTx();
  const only = useDesign((s) => s.only);
  const cameFrom = useDesign((s) => s.cameFrom);
  const sections = useMemo(() => {
    const shown = (f: Feature) => (only === null ? f.pages : f.pages.filter((p) => showOf(book, p) === only));
    return feature
      ? layOutFeature(book, feature, shown(feature))
      : layOutShelf(
          book,
          featuresOn(book).map((f) => ({ ...f, pages: shown(f) })),
        );
  }, [book, feature, only]);
  const nodes = useMemo(
    () =>
      sections.flatMap((s) =>
        s.items.map((item): CanvasNode => ({
          id: item.id,
          x: item.x,
          y: item.y,
          width: item.width,
          height: item.height,
          title: item.page.title,
          titled: "none",
          looks: true,
          heavy: item.frame !== null,
          open: () => openPage(item.page.id),
          content: (
            <span className={styles.paper}>
              {item.frame?.states[0]?.digest != null && (
                <FrameTop frame={item.frame} box={{ width: item.width, height: item.height }} />
              )}
            </span>
          ),
        })),
      ),
    [sections],
  );
  const from =
    cameFrom === null
      ? null
      : boundsOf(
          sections.flatMap((s) => (placeOf(s) === cameFrom ? s.items : s.items.filter((i) => i.page.id === cameFrom))),
        );
  return (
    <Canvas
      page={feature ? `feature:${feature.id}` : "shelf"}
      label={
        feature
          ? tx`Design canvas, ${feature.group?.title ?? tx("Other")}`
          : tx("Design canvas, everything in Coming Next")
      }
      nodes={nodes}
      comments={[]}
      present={[]}
      frame={boundsOf(sections.map(({ x, y, width }) => ({ x, y: y - 8, width, height: HEADING })))}
      look={from}
      // A comment is about one design, so it is written there.
      onPlace={({ frame, x, y }) => {
        const page = book.frames.find((f) => f.id === frame)?.page;
        if (!page) return;
        openPage(page);
        writeAt(page, { frame, x, y });
      }}
      onMenu={(e, node) => {
        const page = sections.flatMap((s) => s.items).find((i) => i.id === node)?.page;
        showContextMenu(e, page ? pageItems(book, page) : zoomItems());
      }}
    >
      {(view, screen) => (
        <>
          <Over book={book} sections={sections} view={view} screen={screen} cameFrom={cameFrom} />
          {!nodes.length && <p className={styles.hint}>{only === null ? tx("Not drawn yet") : tx("Nothing found")}</p>}
          <CanvasTools adds view={view} />
        </>
      )}
    </Canvas>
  );
}

/** Everything that keeps its size: headings, marks, and what the keyboard can press. */
function Over({
  book,
  sections,
  view,
  screen,
  cameFrom,
}: {
  book: DesignBook;
  sections: readonly OverviewSection[];
  view: View;
  screen: Size;
  cameFrom: string | null;
}) {
  const root = useRef<HTMLDivElement>(null);
  // On every render: what was left may only be drawn once it has come into view.
  useEffect(() => {
    if (cameFrom === null) return;
    const place = [...root.current!.querySelectorAll<HTMLElement>("[data-place]")].find(
      (el) => el.dataset.place === cameFrom,
    );
    if (!place) return;
    place.focus({ preventScroll: true });
    useDesign.setState({ cameFrom: null });
  });
  // Approve is off while something is being approved.
  useDesign((s) => s.approving);
  const area = drawnArea(view, screen);
  return (
    <div ref={root}>
      {screen.width > 0 &&
        sections.map((s) => (
          <section key={keyOf(s)}>
            <Heading book={book} section={s} view={view} />
            {s.items
              .filter((i) => intersects(i, area))
              .map((i) => (
                <PictureButton key={i.id} book={book} item={i} section={s} view={view} />
              ))}
          </section>
        ))}
    </div>
  );
}

const keyOf = (s: OverviewSection) =>
  s.of.type === "part" ? `part:${s.of.title ?? ""}` : `${s.of.type}:${placeOf(s)}`;

function Heading({ book, section, view }: { book: DesignBook; section: OverviewSection; view: View }) {
  const tx = useTx();
  const { of } = section;
  const width = section.width * view.zoom;
  if (width < NAME_ROOM) return null;
  const first = toScreen(view, section.items[0] ?? section);
  if (of.type === "part")
    return (
      <h3 className={styles.rowTitle} style={{ left: first.x, top: first.y - 24 }}>
        {of.title ?? tx("Other")}
      </h3>
    );
  const [title, standing, step, open] =
    of.type === "feature"
      ? ([
          of.feature.group?.title ?? tx("Other"),
          standingOfFeature(of.feature),
          featureSteps(book, of.feature)[0],
          () => openFeature(of.feature.id),
        ] as const)
      : ([of.page.title, standingIn(book, of.page), rowStep(book, of.page), () => openPage(of.page.id)] as const);
  return (
    <div className={styles.section} style={{ left: first.x, top: first.y - 32, width }} data-canvas-ui="">
      <StatusMark kind={standing.icon} label={standing.text} iconOnly />
      <button
        type="button"
        className={styles.title}
        aria-label={tx`Open ${title}`}
        data-place={placeOf(section) ?? undefined}
        onClick={open}
        {...tooltipAttrs(`${title}\n${standing.text}`, undefined, true)}
      >
        <b>{title}</b>
      </button>
      {of.type === "feature" && <span className={styles.count}>{countOf(of.feature)}</span>}
      <span className={styles.sectionGrow} />
      {step && (
        <IconButton
          size="small"
          icon={step.icon}
          title={step.label}
          aria-disabled={step.why !== undefined || undefined}
          aria-description={step.why ?? step.tip}
          onClick={(e) => pressStep(step, e.currentTarget)}
          {...tooltipAttrs(stepTip(step), undefined, true)}
        />
      )}
    </div>
  );
}

/** The pointer opens a picture through the canvas, which also pans over it; this is the keyboard's way. */
function PictureButton({
  book,
  item,
  section,
  view,
}: {
  book: DesignBook;
  item: OverviewItem;
  section: OverviewSection;
  view: View;
}) {
  const tx = useTx();
  const { page, frame } = item;
  const at = toScreen(view, item);
  const [width, height] = [item.width * view.zoom, item.height * view.zoom];
  const standing = standingIn(book, page);
  const design = section.of.type === "design";
  const letter = design && page.choice?.state === "open" ? frame?.option : null;
  const says = page.standing === "drawn" && standing.icon === "neutral" && frame ? tx("Drawn. Open it") : standing.text;
  return (
    <button
      type="button"
      className={styles.picture}
      style={{ left: at.x, top: at.y, width, height }}
      aria-label={design && frame ? `${page.title}, ${frame.title}` : page.title}
      aria-description={standing.text}
      // In a feature its heading has the design's name already.
      data-place={design ? undefined : page.id}
      onClick={(e) => e.detail === 0 && openPage(page.id)}
      {...tooltipAttrs(`${page.title}\n${says}`, undefined, true)}
    >
      {width >= MARK_ROOM && (
        <span className={styles.marks}>
          {standing.icon !== "neutral" && (
            <span className={styles.badge}>
              <StatusMark kind={standing.icon} label={standing.text} iconOnly tip={null} size={12} />
            </span>
          )}
          {letter && <span className={clsx(styles.letter, styles.optionLetter)}>{letter}</span>}
        </span>
      )}
    </button>
  );
}
