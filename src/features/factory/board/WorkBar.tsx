/** Over every page of the Work tab: its views, and at the right what the shown one can do. */
import clsx from "clsx";
import { useEffect, useLayoutEffect, useRef, useState, type RefCallback, type RefObject } from "react";
import { executeAction, getAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { FactorySnapshot } from "@/platform/ipc";
import { CountText, IconButton, Menu, mo, MotionGroup, tooltipAttrs, type MenuItem } from "@/ui";
import { useContributions, usePaneShown, type EditorInput } from "@/workbench/contributions";
import { useFactory } from "../store";
import { PausedSign } from "./Paused";
import { keepPage, setView, useBoardView } from "./view";
import {
  leftPage,
  openWorkView,
  pageOfView,
  returnToView,
  titleOfView,
  useWorkEntries,
  useWorkView,
  WORK_VIEWS,
  type WorkView,
} from "./workViews";
import styles from "./work.module.css";

/** Its number is read from any view: it keeps its place in the row, however narrow that is. */
const FACTORY: WorkView = "health";

/** Beside the views while a page that is none of them shows. */
const PAGE = "page";

interface Tab {
  id: string;
  title: string;
  /** What its dot says. */
  news: string | null;
  info: boolean;
  count: number;
  tip?: string;
  open: () => void;
}

const NOTHING: ReadonlySet<string> = new Set();

/** The tabs that find no room in `nav`, the last ones first; the marked one and the Factory always stay. */
function useOverflow(nav: RefObject<HTMLElement | null>, ids: string, current: string): ReadonlySet<string> {
  const [over, setOver] = useState(NOTHING);
  useLayoutEffect(() => {
    const el = nav.current;
    if (!el) return;
    let frame = 0;
    const measure = () => {
      const gap = parseFloat(getComputedStyle(el).columnGap) || 0;
      const tabs = [...el.children].map((b) => ({
        id: (b as HTMLElement).dataset.workView!,
        width: Math.ceil(b.getBoundingClientRect().width) + gap,
      }));
      const stays = (id: string) => id === current || id === FACTORY;
      let used = tabs.reduce((sum, t) => (stays(t.id) ? sum + t.width : sum), 0);
      // The row gives the views what they need, and takes it back from them first.
      const room = [`${tabs.reduce((sum, t) => sum + t.width, 0)}px`, `${used}px`] as const;
      if (el.style.getPropertyValue("--all") !== room[0] || el.style.getPropertyValue("--least") !== room[1]) {
        el.style.setProperty("--all", room[0]);
        el.style.setProperty("--least", room[1]);
        // The row's own new width can't be told in the frame that made it: WebKit reports that as an error.
        resized.unobserve(el);
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => resized.observe(el));
      }
      let full = false;
      const next = tabs.filter((t) => {
        if (stays(t.id)) return false;
        full ||= used + t.width > el.clientWidth + gap;
        if (!full) used += t.width;
        return full;
      });
      setOver((was) =>
        was.size === next.length && next.every((t) => was.has(t.id)) ? was : new Set(next.map((t) => t.id)),
      );
    };
    // Told once at the start, and whenever the row, a name in another language, a number or a dot changes a width.
    const resized = new ResizeObserver(measure);
    for (const part of [el, ...el.children]) resized.observe(part);
    return () => {
      cancelAnimationFrame(frame);
      resized.disconnect();
    };
  }, [nav, ids, current]);
  return over;
}

export function WorkBar({
  factory,
  page,
  slot,
}: {
  factory: FactorySnapshot;
  /** The page that shows in place of the board and its views. */
  page?: EditorInput;
  /** Where the shown view puts its own controls. */
  slot: RefCallback<HTMLElement>;
}) {
  const tx = useTx();
  const entries = useWorkEntries();
  const view = useWorkView();
  const { searching } = useBoardView(factory.projectId);
  const [more, setMore] = useState(false);
  const moreButton = useRef<HTMLButtonElement>(null);
  const nav = useRef<HTMLElement>(null);
  const shown = usePaneShown();
  const part = pageOfView(page);
  const pageTitle = useContributions((s) => (page ? s.editorKinds.get(page.kind)?.title(page) : undefined));

  const tabs = WORK_VIEWS.flatMap((id): Tab[] => {
    const entry = entries.find((e) => e.id === id);
    if (id !== "board" && !entry) return [];
    return [
      {
        id,
        title: titleOfView(id),
        news: entry?.dot?.(factory) ?? null,
        info: entry?.tone === "info",
        count: entry?.count?.(factory) ?? 0,
        tip: entry?.tip?.(factory),
        open: () => {
          // The marked one shows its page already; More Pages leads to the view itself.
          if (id === part?.view) return;
          if (entry?.page) return void entry.page();
          if (page || leftPage(factory.projectId, id)) void returnToView(id);
          else setView(factory.projectId, { view: id, resume: false, ...(id === view && { adding: false }) });
        },
      },
    ];
  });
  // Every view is gone back to as it was left: on a page of it, or as itself.
  const { projectId } = factory;
  const at = page ? part?.view : view;
  useEffect(() => {
    if (shown && at) keepPage(projectId, at, page ?? null);
  }, [shown, projectId, at, page]);
  const current = !page ? view : part && tabs.some((t) => t.id === part.view) ? part.view : PAGE;
  if (page && current === PAGE)
    tabs.push({ id: PAGE, title: pageTitle ?? page.key, news: null, info: false, count: 0, open: () => {} });
  const over = useOverflow(nav, tabs.map((t) => t.id).join(), current);

  const items: MenuItem[] = [
    ...tabs
      .filter((t) => over.has(t.id))
      .map((t): MenuItem => ({ label: t.title, hint: t.news ?? undefined, verbatim: true, run: t.open })),
    ...(over.size ? [{ kind: "separator" } as MenuItem] : []),
    { label: "Plan", icon: "document", run: () => void executeAction("factory.plan.open") },
    ...(factory.kind.surface === "game" && getAction("game.place")
      ? [{ label: "Game", icon: "run", run: () => void executeAction("game.place", { task: null }) } as MenuItem]
      : []),
    // The view itself, where its button leads to a page of it.
    ...(more ? entries : []).flatMap(({ id }): MenuItem[] => {
      const itself = pageOfView(id === part?.view ? page : leftPage(projectId, id))?.itself;
      if (!itself) return [];
      return [{ label: itself, icon: id === "browser" ? "web" : "document", run: () => void openWorkView(id) }];
    }),
    ...(more && getAction("browser.show") && part?.view !== "browser" && !leftPage(projectId, "browser")
      ? [{ label: "Show the Browser", icon: "web", run: () => void executeAction("browser.show") } as MenuItem]
      : []),
    { label: "Team", icon: "people", run: () => void executeAction("factory.team.open", {}) },
  ];
  // What the board and the Factory put into the row fits beside the views; an open search takes a line of its own.
  const oneLine = current === FACTORY || (current === "board" && !searching);
  return (
    <MotionGroup when={current} className={styles.host}>
      <div className={clsx(styles.bar, oneLine && styles.oneLine)}>
        <nav ref={nav} aria-label={tx("Views")} className={styles.views}>
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              className={clsx(styles.view, over.has(t.id) && styles.over)}
              data-work-view={t.id}
              aria-current={t.id === current ? "page" : undefined}
              aria-label={t.count > 0 && t.tip ? tx`${t.title}. ${t.tip}` : undefined}
              onClick={t.open}
              data-tooltip-focus=""
              {...tooltipAttrs(t.tip ?? t.news ?? undefined, undefined, true)}
            >
              {t.id === current && <span {...mo("pill:work-view")} className={styles.mark} aria-hidden="true" />}
              {t.title}
              {t.count > 0 && (
                <span className={styles.count}>
                  <CountText value={t.count} />
                </span>
              )}
              {t.news !== null && (
                <i role="img" aria-label={t.news} className={clsx(styles.dot, t.info && styles.info)} />
              )}
            </button>
          ))}
        </nav>
        <div ref={slot} className={styles.own} />
        <PausedSign factory={factory} />
        <IconButton
          ref={moreButton}
          icon="more"
          title="More Pages"
          data-tooltip-focus=""
          aria-haspopup="menu"
          aria-expanded={more}
          onClick={() => setMore(!more)}
        />
        <Menu
          open={more}
          onClose={() => setMore(false)}
          anchor={moreButton}
          placement="bottom-end"
          aria-label={tx("More Pages")}
          items={more ? items : []}
        />
      </div>
    </MotionGroup>
  );
}

/** The same row over the pages that are no view of the board's own. */
export function PageBar({ input, slot }: { input: EditorInput; slot: RefCallback<HTMLElement> }) {
  const factory = useFactory((s) => s.factory);
  return factory ? <WorkBar factory={factory} page={input} slot={slot} /> : null;
}
