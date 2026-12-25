/** Work › Factory: Health and everything that is managed, one list of sections beside one page. */
import clsx from "clsx";
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type UIEvent,
} from "react";
import { createPortal } from "react-dom";
import { create } from "zustand";
import { useTx } from "@/platform/i18n";
import type { FactorySnapshot } from "@/platform/ipc";
import { CountText, Icon, IconButton, mo, MotionGroup, tooltipAttrs } from "@/ui";
import { refusedIn, useModels, wantModels } from "../shared/models";
import { FactoryRow } from "../shared/ui";
import { useFactory } from "../store";
import { changedSections, useDrafts } from "./drafts";
import { iconOfSection, SECTIONS, tipOfSection, titleOfSection, type SectionCount, type SectionId } from "./sections";
import { showPopup, showSection, useSection } from "./state";
import styles from "./FactoryView.module.css";

interface SectionView {
  render: () => ReactNode;
  count?: (factory: FactorySnapshot) => SectionCount | null;
  tip?: (factory: FactorySnapshot) => string;
}

const useViews = create<Partial<Record<SectionId, SectionView>>>(() => ({}));

/** What `id` shows. Its page stands in the frame's own column: it brings no scroller, width or padding. */
export function registerSection(id: SectionId, view: SectionView): void {
  useViews.setState({ [id]: view });
}

/** `undefined`: outside of the view; `null`: not drawn yet. */
const Foot = createContext<HTMLElement | null | undefined>(undefined);

/** What a section keeps in sight under its page while that scrolls. */
export function SectionFoot({ children }: { children: ReactNode }) {
  const foot = useContext(Foot);
  if (foot === undefined) return children;
  return foot && createPortal(children, foot);
}

/** From this width on the list is a rail of icons; the same number is in the stylesheet. */
const RAIL = 700;

/** For the words of the tooltips only: how it looks is up to the stylesheet. */
function useRail() {
  const view = useRef<HTMLDivElement>(null);
  const [rail, setRail] = useState(false);
  useLayoutEffect(() => {
    const el = view.current;
    if (!el) return;
    const measure = () => {
      // Behind another tab it has no width.
      if (el.clientWidth > 0) setRail(el.clientWidth <= RAIL);
    };
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(el);
    return () => resized.disconnect();
  }, []);
  return [view, rail] as const;
}

function SectionList({ factory, section, rail }: { factory: FactorySnapshot; section: SectionId; rail: boolean }) {
  const tx = useTx();
  const views = useViews();
  // The team's entry warns by it.
  useModels();
  const list = useRef<HTMLElement>(null);
  const changed = useDrafts((drafts) => changedSections(drafts).join());
  const move = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    const at = SECTIONS.indexOf(section);
    const steps: Record<string, number> = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: SECTIONS.length - 1 };
    const to = steps[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = SECTIONS[to];
    if (!next) return;
    showSection(next);
    list.current?.querySelector<HTMLElement>(`[data-section="${next}"]`)?.focus();
  };
  return (
    <MotionGroup when={section} className={styles.side}>
      <nav ref={list} aria-label={tx("Factory sections")} onKeyDown={move}>
        {SECTIONS.map((id) => {
          const title = titleOfSection(id);
          const count = views[id]?.count?.(factory);
          const tip = views[id]?.tip?.(factory) ?? tipOfSection(id, factory);
          const more = tip === title ? undefined : tip;
          const unsaved = changed.split(",").includes(id);
          const lines = [rail && more ? `${title}\n${more}` : tip, unsaved && tx("Unsaved changes")];
          return (
            <button
              key={id}
              type="button"
              data-section={id}
              tabIndex={id === section ? 0 : -1}
              aria-current={id === section ? "page" : undefined}
              aria-description={more}
              onClick={() => showSection(id)}
              {...tooltipAttrs(lines.filter(Boolean).join("\n"), undefined, true)}
              data-tooltip-focus=""
            >
              {id === section && <span {...mo("pill:factory-section")} className={styles.mark} aria-hidden="true" />}
              <Icon name={iconOfSection(id)} size={16} />
              <span className={styles.name}>{title}</span>
              {unsaved && <span role="img" aria-label={tx("Unsaved changes")} className={styles.unsaved} />}
              {!!count && count.n > 0 && (
                <span className={clsx(styles.count, count.tone === "warning" && styles.waits)}>
                  <CountText value={count.n} />
                </span>
              )}
            </button>
          );
        })}
      </nav>
    </MotionGroup>
  );
}

export function FactoryView() {
  const factory = useFactory((s) => s.factory);
  return factory ? <Sections factory={factory} /> : null;
}

function Sections({ factory }: { factory: FactorySnapshot }) {
  const section = useSection((s) => s.section);
  // Its pages stand in one another's place; the list is come back to where it was left.
  const place = useSection((s) => (s.section === "repos" ? s.part : null));
  const listAt = useRef(0);
  const render = useViews((s) => s[section]?.render);
  const [view, rail] = useRail();
  const [foot, setFoot] = useState<HTMLElement | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const runsHere = factory.external !== "inspect";
  const refused = refusedIn(factory);
  useEffect(() => {
    if (runsHere) wantModels(refused);
  }, [runsHere, refused]);
  useLayoutEffect(() => {
    listAt.current = 0;
    // A section that was asked for one of its parts goes there by itself.
    if (scroller.current && !useSection.getState().part) scroller.current.scrollTop = 0;
  }, [section]);
  useLayoutEffect(() => {
    if (section === "repos" && scroller.current) scroller.current.scrollTop = place ? 0 : listAt.current;
  }, [section, place]);
  const scrolled = (e: UIEvent<HTMLDivElement>) => {
    const { section: at, part } = useSection.getState();
    if (at === "repos" && part === null) listAt.current = e.currentTarget.scrollTop;
  };
  return (
    <div ref={view} className={styles.view}>
      <SectionList factory={factory} section={section} rail={rail} />
      <div className={styles.content}>
        <FactoryRow
          left={null}
          right={
            <IconButton
              icon="search"
              title="Search the History"
              data-tooltip-focus=""
              onClick={() => showPopup("memory")}
            />
          }
        />
        <div ref={scroller} className={styles.scroller} onScroll={scrolled}>
          <MotionGroup when={section} page={section} className={styles.page}>
            <Foot.Provider value={foot}>{render?.()}</Foot.Provider>
          </MotionGroup>
        </div>
        <div ref={setFoot} className={styles.foot} />
      </div>
    </div>
  );
}
