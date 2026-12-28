/** Over the canvas: the way to what is shown, where it stands and what comes next, and what is wrong with its files. */
import { useMemo, useRef, type ReactNode } from "react";
import { useTx } from "@/platform/i18n";
import type { DesignBook, DesignPage } from "@/platform/ipc";
import { Button, Icon, IconButton, StatusMark, tooltipAttrs } from "@/ui";
import { worded } from "../shared/hostWords";
import { calledIn } from "../shared/mentions";
import { useMembers } from "../shared/people";
import { RoleFace } from "../shared/RoleFace";
import { LinkedText } from "../shared/ui";
import { MakeTask } from "./MakeTask";
import { featureOf, featuresOn, storyOf, wantedPages, type Feature } from "./features";
import { openBookFile } from "./Picture";
import {
  besideFeature,
  besideStanding,
  designsText,
  featuresText,
  featureSteps,
  nextSteps,
  pressStep,
  severalStep,
  showOf,
  SHOWS,
  standingIn,
  standingOfFeature,
  stepTip,
  waitText,
  type NextStep,
  type Standing,
} from "./standing";
import { openFeature, openPage, openShelf, settleCopy, useDesign } from "./state";
import { StoryField } from "./StoryField";
import styles from "./Design.module.css";

/** Marks the steps: what is approved from a menu has its box at the last one. */
const HEAD = "data-page-steps";

interface Crumb {
  title: string;
  open: () => void;
}

/** The way from all of Coming Next to what is shown; in a narrow window only the last name, with the way in its tooltip. */
function Path({ over, title }: { over: readonly Crumb[]; title: string }) {
  const way = [...over.map((c) => c.title), title].join(" › ");
  return (
    <span className={styles.crumbs}>
      {over.map((c) => (
        <span key={c.title} className={styles.crumb}>
          <button type="button" className={styles.link} onClick={c.open}>
            {c.title}
          </button>
          <Icon name="chevron-right" size={12} />
        </span>
      ))}
      <h2 {...tooltipAttrs(way, undefined, true)}>{title}</h2>
    </span>
  );
}

function Steps({ steps }: { steps: readonly NextStep[] }) {
  return (
    <span className={styles.steps} {...{ [HEAD]: "" }}>
      {steps.map((step) => {
        const name = step.alone ?? step.label;
        const off = {
          // It keeps the keyboard and says why, which a disabled one can't.
          "aria-disabled": step.why !== undefined || undefined,
          "aria-description": step.why ?? step.tip,
        };
        return step.look ? (
          <Button
            key={step.icon}
            size="small"
            variant={step.look === "primary" ? "primary" : "secondary"}
            onClick={(e) => pressStep(step, e.currentTarget)}
            {...off}
            {...tooltipAttrs(step.why, undefined, true)}
          >
            <span>{name}</span>
          </Button>
        ) : (
          <IconButton
            key={step.icon}
            size="small"
            icon={step.icon}
            aria-label={name}
            onClick={(e) => pressStep(step, e.currentTarget)}
            {...off}
            {...tooltipAttrs(stepTip({ ...step, label: name }), undefined, true)}
          />
        );
      })}
    </span>
  );
}

function Stands({ standing: { icon, text } }: { standing: Standing }) {
  return (
    <span className={styles.stands} {...tooltipAttrs(text, undefined, true)}>
      <StatusMark kind={icon} label={text} iconOnly tip={null} />
      <span className={styles.standWords}>
        <LinkedText>{text}</LinkedText>
      </span>
    </span>
  );
}

const Beside = ({ children }: { children: string | null }) =>
  children && (
    <span className={styles.beside} {...tooltipAttrs(children, undefined, true)}>
      {children}
    </span>
  );

/** The Builder who has picked up the story. */
function PickedUp({ pages }: { pages: readonly DesignPage[] }) {
  const tx = useTx();
  const members = useMembers();
  const by = pages.find((p) => p.approval?.pickedUp && p.standing !== "built")?.approval?.pickedUp?.by;
  if (!by) return null;
  const name = tx(calledIn(by, members));
  const said = tx`Picked up by ${name}`;
  return (
    <span className={styles.who} {...tooltipAttrs(said, undefined, true)}>
      <RoleFace role="builder" size={18} />
      <span className={styles.standWords}>{said}</span>
    </span>
  );
}

/** What is shown of Coming Next, or what is chosen together in the list. */
export function PageHead({
  book,
  page,
  feature,
}: {
  book: DesignBook;
  page: DesignPage | undefined;
  feature: Feature | undefined;
}) {
  const tx = useTx();
  // Approve is off while something is being approved.
  useDesign((s) => s.approving);
  const picked = useDesign((s) => s.picked);
  const only = useDesign((s) => s.only);
  const shelf: Crumb = { title: tx("Coming Next"), open: openShelf };
  const titleOf = (f: Feature) => f.group?.title ?? tx("Other");
  const line = (path: ReactNode, about: ReactNode, steps: readonly NextStep[]) => (
    <header className={styles.pageHead}>
      {path}
      {about}
      <span className={styles.grow} />
      <Steps steps={steps} />
    </header>
  );

  if (picked) {
    const designs = designsText(wantedPages(book, picked).length);
    const features = picked.groups.length > 0 && !picked.pages.length;
    return line(
      <Path over={[shelf]} title={features ? featuresText(picked.groups.length) : designs} />,
      <Beside>{features ? designs : null}</Beside>,
      [severalStep(picked)],
    );
  }
  if (page) {
    const over = featureOf(book, page.id);
    return line(
      <Path
        over={[shelf, ...(over ? [{ title: titleOf(over), open: () => openFeature(over.id, true) }] : [])]}
        title={page.title}
      />,
      <>
        <Stands standing={standingIn(book, page)} />
        <Beside>{besideStanding(book, page)}</Beside>
        <PickedUp pages={[page]} />
      </>,
      nextSteps(book, page),
    );
  }
  if (feature)
    return line(
      <Path over={[shelf]} title={titleOf(feature)} />,
      <>
        <Stands standing={standingOfFeature(feature)} />
        <Beside>{besideFeature(feature)}</Beside>
        <PickedUp pages={feature.pages} />
      </>,
      featureSteps(book, feature),
    );
  const all = featuresOn(book);
  const pages = all.flatMap((f) => f.pages);
  const shown = pages.filter((p) => showOf(book, p) === only).length;
  const [features, designs] = [all.filter((f) => f.group).length, pages.length];
  return line(
    <Path over={[]} title={shelf.title} />,
    <Beside>
      {only === "offered"
        ? waitText(shown)
        : only !== null
          ? `${tx(SHOWS.find((s) => s.show === only)!.label)}: ${shown}`
          : features === 0
            ? designsText(designs)
            : features === 1 || designs === 1
              ? `${featuresText(features)}, ${designsText(designs)}`
              : tx`${features} features, ${designs} designs`}
    </Beside>,
    [],
  );
}

/** Who wants the feature, and why, in one sentence that is changed in its place. */
export function StoryLine({ feature }: { feature: Feature }) {
  const tx = useTx();
  const telling = useDesign((s) => s.telling);
  const edit = useRef<HTMLButtonElement>(null);
  const story = storyOf(feature);
  const start = () => useDesign.setState({ telling: true });
  const end = (toButton: boolean) => {
    useDesign.setState({ telling: false });
    // The button is only there again after this.
    if (toButton) requestAnimationFrame(() => edit.current?.focus({ preventScroll: true }));
  };
  return (
    <div className={styles.story}>
      <Icon name="ticket-story" size={14} />
      {telling ? (
        <StoryField feature={feature} autoFocus onEnd={end} />
      ) : story === null ? (
        <button ref={edit} type="button" className={styles.quiet} onClick={start}>
          {tx("Say who wants this and why")}
        </button>
      ) : (
        <>
          <p>{story}</p>
          <IconButton ref={edit} size="small" icon="edit" title="Change the Story" onClick={start} />
        </>
      )}
    </div>
  );
}

/** The box of an approval, at the button that asked for it. */
export function Making({ book }: { book: DesignBook }) {
  const making = useDesign((s) => s.making);
  const root = useRef<HTMLSpanElement>(null);
  const anchor = useMemo(
    () => ({
      // Looked up when it is placed: what asked may be gone by then.
      get current(): HTMLElement | null {
        if (making?.anchor?.isConnected) return making.anchor;
        const view = root.current?.parentElement;
        const row = document.querySelector<HTMLElement>(`.${styles.tree} [role="treeitem"][aria-selected="true"]`);
        const step = view?.querySelector<HTMLElement>(`[${HEAD}] button:last-child`);
        return (making?.toList ? (row ?? step) : (step ?? row)) ?? view ?? null;
      },
    }),
    [making],
  );
  return (
    <>
      <span ref={root} hidden />
      {making && (
        <MakeTask
          book={book}
          wanted={making}
          anchor={anchor}
          onClose={() =>
            useDesign.setState((s) => ({
              making: null,
              // A button of the list goes with the pointer; the list itself takes the keyboard.
              toList: s.toList + (making.toList || making.anchor?.closest("[role=tree]") ? 1 : 0),
            }))
          }
        />
      )}
    </>
  );
}

/** What is wrong with the files, and that a page is there twice. */
export function Notices({ book, page }: { book: DesignBook; page: DesignPage | undefined }) {
  const tx = useTx();
  const other = page && book.pages.find((p) => p.id === page.copyOf || p.copyOf === page.id);
  const trouble = book.trouble.filter((t) => t.page === null || (t.page === page?.id && page.problem === null));
  return (
    <>
      {page && other && (
        <div className={styles.notice} role="status">
          <Icon name="warning" size={14} />
          <span>{tx("This page was changed here and on disk. Both are kept.")}</span>
          {[page, other].map((p) => (
            <button
              key={p.id}
              type="button"
              className={styles.link}
              aria-current={p === page || undefined}
              onClick={() => openPage(p.id)}
            >
              {p.title}
            </button>
          ))}
          <span className={styles.grow} />
          <IconButton
            size="small"
            icon="check"
            title="Keep Both"
            onClick={() => void settleCopy(page.copyOf === null ? other.id : page.id)}
          />
        </div>
      )}
      {trouble.slice(0, 3).map((t) => (
        <div key={`${t.path}:${t.text}`} className={styles.notice} role="status">
          <Icon name="warning" size={14} />
          <span>{worded(t.text)}</span>
          <span className={styles.path} {...tooltipAttrs(t.path, undefined, true)}>
            {t.path.slice(t.path.lastIndexOf("/") + 1)}
          </span>
          <Button size="small" variant="ghost" onClick={() => openBookFile(t.path)}>
            Open File
          </Button>
        </div>
      ))}
    </>
  );
}
