/** The Work tab: its views, and the board with every task as a card in a column. */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type CSSProperties,
} from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import { macStroke, strokeOf } from "@/platform/keymap";
import type { FactorySnapshot, TaskCard } from "@/platform/ipc";
import { projectIdentity, useProject } from "@/platform/project";
import { Button, IconButton, showContextMenu, startPointerDrag } from "@/ui";
import { AgentsBarProvider } from "@/workbench/AgentsBar";
import { usePaneShown } from "@/workbench/contributions";
import { LiveBand } from "../azure/LiveBand";
import { writeToLead } from "../place/Conversation";
import { SetupPage, StartedStrip } from "../setup/page/SetupPage";
import { useNow } from "../shared/format";
import { worded } from "../shared/hostWords";
import { plainNames, taskName, taskTitle } from "../shared/names";
import { useKeyboardFromTab } from "../shared/pageFocus";
import { FactoryRow, Note, stateWord } from "../shared/ui";
import { Unread } from "../shared/Unread";
import { isQuick } from "../shared/workflow";
import { useFactory } from "../store";
import { useKept } from "./kept";
import { GoingHome } from "./GoingHome";
import { CARD_DRAG, DoneRail, Lane } from "./Lane";
import { Lanes } from "./Lanes";
import { cardMenu, handToTeam, orderPlanned } from "./menu";
import {
  besideGone,
  buildersBusy,
  COLUMNS,
  decisionsByTask,
  filterCount,
  filterFor,
  isEarlier,
  isFiltered,
  hasReview,
  isFixed,
  isMovable,
  lanesOf,
  opensPullRequests,
  leadAway,
  moveFrom,
  NO_FILTER,
  reorder,
  reorderShown,
  sameOrder,
  shownLanes,
  startCard,
  syncOf,
  typeAhead,
  whoHas,
  type Column,
  type Lane as LaneModel,
  type Move,
} from "./model";
import { NewTask } from "./NewTask";
import { BoardNotes } from "./Notes";
import { ResumePage } from "./Resume";
import { SetAside } from "./SetAside";
import { BoardTools } from "./Tools";
import { TurnedOff } from "./TurnedOff";
import { undoOnBoard } from "./undo";
import { keepReview, keptReview, setView, useBoardView, viewOf } from "./view";
import { WorkBar } from "./WorkBar";
import { useWorkEntries, useWorkView } from "./workViews";
import styles from "./board.module.css";

/** More cards than this are not followed: they change places at once. */
const MOST_MOVING = 60;

export function BoardEditor() {
  const factory = useFactory((s) => s.factory);
  const kept = useKept((s) => s.kept);
  const unread = useFactory((s) => s.unread !== null);
  if (factory === undefined && unread)
    return (
      <div className={styles.none}>
        <Unread />
      </div>
    );
  if (factory === undefined) return <Coming />;
  if (factory === null && kept) return <TurnedOff />;
  if (factory === null) return <SetupPage />;
  return <Work factory={factory} />;
}

/** Cards still to come in each column, as empty shapes. */
const GHOSTS: Readonly<Record<Column, number>> = { planned: 2, building: 2, testing: 2, review: 1, done: 0 };
const NOBODY: ReadonlyMap<number, never> = new Map<number, never>();
const nothing = () => {};

/** The board while the factory's record is read. */
function Coming() {
  const tx = useTx();
  const root = useProject((s) => projectIdentity(s.project));
  const states = COLUMNS.filter((s) => s !== "done" && (s !== "review" || (root !== null && keptReview(root))));
  return (
    <div className={styles.work}>
      <span className={styles.said} role="status">
        {tx("Reading the factory…")}
      </span>
      <div className={styles.space} />
      <div className={styles.frame} style={{ "--columns": states.length } as CSSProperties} aria-busy="true">
        <div className={styles.lanes}>
          {states.map((state) => (
            <Lane
              key={state}
              project=""
              lane={{ state, total: 0, cards: [], asking: NO_CARDS, limit: null, held: null }}
              title={tx(stateWord(state))}
              count={null}
              ghosts={GHOSTS[state]}
              now={0}
              selected={null}
              tabbable={null}
              stale={false}
              unsized={false}
              still={false}
              holders={NOBODY}
              asks={NOBODY}
              stuck={NO_CARDS}
              onOpen={nothing}
              onSelect={nothing}
              onMenu={nothing}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

function Work({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const { resume } = useBoardView(factory.projectId);
  const current = useWorkView();
  const entry = useWorkEntries().find((e) => e.id === current);
  // The shown view draws its own controls into the row of the views.
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const sync = syncOf(factory);
  const shown = usePaneShown();
  const { projectId } = factory;
  // Left on a view that is a page by now: that page comes in its place, and the board is under it from then on.
  const page = resume ? undefined : entry?.page;
  useEffect(() => {
    if (!shown || !page) return;
    void page().finally(() => {
      if (viewOf(projectId).view === current) setView(projectId, { view: "board" });
    });
  }, [shown, page, projectId, current]);
  return (
    <div className={styles.work}>
      <BoardNotes factory={factory} />
      {sync?.first && (
        <Note tone="info">
          <b>{tx("Reading your Jira tickets.")}</b>{" "}
          {sync.progress && tx`${sync.progress.read} of ${sync.progress.total}.`} {tx("Cards appear as they are read.")}
        </Note>
      )}
      <WorkBar factory={factory} slot={setSlot} />
      <div className={styles.shown}>
        <AgentsBarProvider value={slot}>
          {resume && factory.resumed ? (
            <ResumePage factory={factory} report={factory.resumed} />
          ) : entry ? (
            entry.render()
          ) : (
            <Board factory={factory} />
          )}
        </AgentsBarProvider>
      </div>
    </div>
  );
}

const MOVES: Readonly<Record<string, Move>> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
  Home: "first",
  End: "last",
};
const TYPE_AHEAD_MS = 900;
const NO_CARDS: ReadonlySet<number> = new Set();

export function Board({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const now = useNow();
  const shown = usePaneShown();
  const { projectId: project, host, columns, decisions } = factory;
  const offline = !host.connected;
  // Another tool runs the project, or its computer is out of reach: looking only.
  const fixed = isFixed(factory);
  const view = useBoardView(project);
  const { doneOpen, allEarlier } = view;
  const filter = useMemo(() => filterFor(factory, view.filter), [factory, view.filter]);
  const root = useRef<HTMLDivElement>(null);
  const [said, setSaid] = useState("");
  const addButton = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement>(null);

  // The order the person just gave stands until the factory answers with its own.
  const [ordered, setOrdered] = useState<{ ids: number[]; revision: number } | null>(null);
  const cards = useMemo(() => {
    if (!ordered || ordered.revision !== factory.revision) return factory.cards;
    return factory.cards.map((c) => {
      const at = c.state === "planned" ? ordered.ids.indexOf(c.id) : -1;
      return at < 0 ? c : { ...c, order: at };
    });
  }, [factory, ordered]);

  // Once it is there it stays until the board is opened again: a column that goes moves the others under the pointer.
  const [reviewIn, setReviewIn] = useState<string | null>(null);
  const review = reviewIn === project || hasReview(factory);
  if (review && reviewIn !== project) setReviewIn(project);
  const { delegation, repositories } = factory;
  const folder = useProject((s) => projectIdentity(s.project));
  const opens = opensPullRequests(factory);
  useEffect(() => {
    if (folder !== null) keepReview(folder, opens);
  }, [folder, opens]);
  const lanes = useMemo(
    () => lanesOf({ projectId: project, cards, columns, decisions, delegation, repositories }, filter, review),
    [project, cards, columns, decisions, delegation, repositories, filter, review],
  );
  const filtering = isFiltered(filter);
  const visible = useMemo(
    () =>
      shownLanes(lanes, {
        done: doneOpen,
        // Another tool's board has no versions: what it finished is all there is to show.
        earlier: allEarlier || filtering || factory.external === "inspect",
      }),
    [lanes, doneOpen, allEarlier, filtering, factory.external],
  );
  const planned = useMemo(
    () =>
      cards
        .filter(isMovable)
        .sort((a, b) => a.order - b.order || a.id - b.id)
        .map((c) => c.id),
    [cards],
  );
  const asks = useMemo(() => decisionsByTask(factory), [factory]);
  const holders = useMemo(() => new Map(factory.cards.map((c) => [c.id, whoHas(factory, c)])), [factory]);
  const busy = useMemo(() => buildersBusy(factory), [factory]);
  const stuck = useMemo(() => new Set(factory.flow.stuck), [factory.flow.stuck]);

  const chosen = useFactory((s) => s.selected) ?? view.selected;
  const selected = chosen !== null && visible.some((l) => l.cards.some((c) => c.id === chosen)) ? chosen : null;
  const tabbable = startCard(visible, selected);

  const select = useCallback(
    (id: number | null) => {
      useFactory.setState({ selected: id });
      setView(project, { selected: id });
    },
    [project],
  );

  // A focus asked for before the card is drawn, or lost because the card moved to another column.
  const focusNext = useRef<number | null>(null);
  const lastCard = useRef<number | null>(null);
  const lastLanes = useRef(visible);
  const focusCard = useCallback((id: number | null, scroll = true) => {
    const button = root.current?.querySelector<HTMLElement>(`[data-card="${id}"] > button`);
    if (!button) return false;
    button.focus({ preventScroll: true });
    if (scroll) button.parentElement!.scrollIntoView({ block: "nearest", inline: "nearest" });
    return true;
  }, []);
  useLayoutEffect(() => {
    const before = lastLanes.current;
    lastLanes.current = visible;
    const last = lastCard.current;
    if (focusNext.current !== null && focusCard(focusNext.current)) focusNext.current = null;
    // The card moved to another column, or left the board and the next one stands there now.
    else if (last !== null && shown && document.activeElement === document.body && !focusCard(last, false))
      focusCard(besideGone(before, visible, last), false);
  });
  const goTo = (id: number | null) => {
    if (id === null) return;
    select(id);
    if (!focusCard(id)) focusNext.current = id;
  };

  // Opening Done puts the keyboard in it, and closing it on the strip that is left.
  const doneWas = useRef(doneOpen);
  const doneAsked = useRef(false);
  const showDone = (open: boolean) => {
    doneAsked.current = true;
    setView(project, { doneOpen: open });
  };
  useLayoutEffect(() => {
    if (doneWas.current === doneOpen) return;
    doneWas.current = doneOpen;
    const done = root.current?.querySelector<HTMLElement>('[data-lane="done"]');
    if (doneOpen) done?.scrollIntoView({ block: "nearest", inline: "end" });
    if (!doneAsked.current) return;
    doneAsked.current = false;
    // Its first card, or its header when it holds none.
    const first =
      done?.querySelector<HTMLElement>("[data-card] > button") ?? done?.querySelector<HTMLElement>("header button");
    (doneOpen ? first : done)?.focus({ preventScroll: true });
  }, [doneOpen]);

  // The click that ends a drag does not open the card.
  const dragged = useRef(false);
  const open = useCallback(
    (card: TaskCard) => {
      if (dragged.current) return;
      select(card.id);
      if (!offline) void executeAction("factory.task.open", { task: card.id });
    },
    [offline, select],
  );
  const onSelect = useCallback((card: TaskCard) => select(card.id), [select]);
  const menu = useCallback(
    (card: TaskCard, at: { x: number; y: number }) => {
      select(card.id);
      const waitsFor = card.next ? busy : [];
      showContextMenu(at, cardMenu(card, { planned, offline, fixed, ask: asks.get(card.id), busy: waitsFor }), {
        owner: root.current,
        title: taskTitle(card),
      });
    },
    [planned, offline, fixed, asks, busy, select],
  );

  const hand = useCallback((card: TaskCard) => void handToTeam(card), []);

  const place = async (id: number, next: number[]) => {
    if (sameOrder(planned, next)) return;
    setOrdered({ ids: next, revision: factory.revision });
    setSaid(tx`${taskName(id)} is number ${next.indexOf(id) + 1} of ${next.length} in Planned`);
    await orderPlanned(next);
    setOrdered(null);
  };

  const grab = useCallback(
    (card: TaskCard, e: PointerEvent<HTMLElement>) => {
      startPointerDrag(
        e,
        e.currentTarget,
        { type: CARD_DRAG, payload: String(card.id) },
        {
          always: true,
          onStart: () => {
            dragged.current = true;
            select(card.id);
          },
          onEnd: () => setTimeout(() => (dragged.current = false)),
        },
      );
    },
    [select],
  );

  const typed = useRef({ text: "", at: 0 });
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.nativeEvent.isComposing) return;
    if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "f") {
      e.preventDefault();
      e.stopPropagation();
      setView(project, { searching: true });
      field.current?.focus();
      return;
    }
    // Keys of a menu or of the tools come by here too, though they are drawn elsewhere.
    const target = e.target as HTMLElement;
    const stroke = strokeOf(e.nativeEvent);
    if (stroke && macStroke(stroke) === "Meta+Z") {
      if (!undoOnBoard(target)) return;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    const onCard = root.current?.contains(target) ? target.closest<HTMLElement>("[data-card]") : null;
    if (!onCard) return;
    const id = Number(onCard.dataset.card);
    const card = cards.find((c) => c.id === id);
    if (!card) return;
    const move = MOVES[e.key];
    if (move && e.altKey && !e.metaKey && !e.ctrlKey && (move === "up" || move === "down")) {
      if (!isMovable(card) || fixed) return;
      e.preventDefault();
      const at = planned.indexOf(id);
      void place(id, reorder(planned, id, move === "up" ? Math.max(0, at - 1) : at + 2));
    } else if (move && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      const next = moveFrom(visible, id, move);
      if (move === "right" && next === id && !doneOpen)
        root.current?.querySelector<HTMLElement>('[data-lane="done"]')?.focus();
      else goTo(next);
    } else if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) {
      e.preventDefault();
      const r = onCard.getBoundingClientRect();
      menu(card, { x: r.left + 12, y: r.top + 28 });
    } else if (e.key === "Escape" && filtering) {
      e.preventDefault();
      setView(project, { filter: NO_FILTER, searching: false });
    } else if (e.key.length === 1 && e.key !== " " && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const fresh = e.timeStamp - typed.current.at > TYPE_AHEAD_MS;
      typed.current = { text: (fresh ? "" : typed.current.text) + e.key, at: e.timeStamp };
      const hit = typeAhead(visible, id, typed.current.text);
      if (hit !== null) {
        e.preventDefault();
        goTo(hit);
      }
    }
  };

  useKeyboardFromTab(root);
  // The keyboard goes on from the card that was left when the tab is shown again.
  useEffect(() => {
    if (shown && document.activeElement === document.body) focusCard(tabbable, false);
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- only on being shown
  }, [shown]);

  const bare = factory.cards.length === 0;
  const first = syncOf(factory)?.first ?? false;
  const none = filtering && visible.every((l) => l.cards.length === 0);
  const finished = lanes.at(-1)!;
  // The two buttons are about work under way: what is done is counted whole beside them.
  const narrowed = filter.text.trim() !== "" || filterCount(filter) > 0;
  const done = narrowed ? finished.cards : factory.cards.filter((c) => c.state === "done");
  const onlyFinished = !doneOpen && finished.cards.length > 0;

  const note = (state: Column): string | null => {
    if (state !== "planned" || bare || fixed || filtering || first) return null;
    if (leadAway(factory)) return tx("nothing new starts");
    return factory.flow.state === "held" ? tx("held") : tx("in the Lead's order");
  };

  const empty = (state: Column): ReactNode => {
    if (first) return null;
    if (state === "testing" && !filtering && !fixed && !bare)
      return <p className={styles.say}>{tx("Work comes here when a Builder hands it over.")}</p>;
    if (state !== "planned") return null;
    if (none)
      return (
        <div className={styles.nothing} role="status">
          <p>{onlyFinished ? tx("Only finished cards match.") : tx("No card matches.")}</p>
          {onlyFinished && (
            <Button size="small" onClick={() => showDone(true)}>
              Show Done
            </Button>
          )}
          <Button size="small" onClick={() => setView(project, { filter: NO_FILTER, searching: false })}>
            Show All Cards
          </Button>
        </div>
      );
    // What it says is about this factory's own team.
    if (filtering || fixed) return null;
    return (
      <button type="button" className={styles.say} onClick={() => writeToLead(null)}>
        {tx("Nothing planned.")} {tx("Ask the Lead for something. It turns your sentence into cards with checks.")}
      </button>
    );
  };

  const head = (state: Column): ReactNode => {
    if (state === "planned" && !fixed)
      return (
        <IconButton
          ref={addButton}
          icon="plus"
          size="small"
          title="New Task"
          data-tooltip-focus=""
          aria-haspopup="dialog"
          aria-expanded={view.adding}
          onClick={() => setView(project, { adding: true })}
        />
      );
    if (state === "done")
      return <IconButton icon="chevron-right" size="small" title="Collapse Done" onClick={() => showDone(false)} />;
    return null;
  };

  const footer = (l: LaneModel): ReactNode => {
    if (l.state === "planned") return filtering ? null : <SetAside cards={factory.setAside} fixed={isFixed(factory)} />;
    if (l.state === "done") {
      const earlier = finished.cards.filter(isEarlier).length;
      if (filtering || factory.external === "inspect" || earlier === 0) return null;
      return (
        <button
          type="button"
          className={styles.below}
          aria-expanded={allEarlier}
          onClick={() => setView(project, { allEarlier: !allEarlier })}
        >
          {allEarlier
            ? tx("Hide what was delivered before the factory")
            : earlier === 1
              ? tx("1 delivered before the factory")
              : tx`${earlier} delivered before the factory`}
        </button>
      );
    }
    if (l.held && !fixed && !leadAway(factory))
      return (
        <p className={styles.held}>
          <b>{tx("Held.")}</b> {plainNames(worded(l.held))}
        </p>
      );
    return null;
  };

  const countOf = (l: LaneModel) => (bare || first ? null : filtering ? l.cards.length : l.total);

  const lane = (l: LaneModel) => (
    <Lane
      key={l.state}
      project={project}
      lane={l}
      title={tx(stateWord(l.state))}
      count={countOf(l)}
      note={note(l.state)}
      empty={empty(l.state)}
      ghosts={first ? GHOSTS[l.state] : 0}
      now={now}
      selected={selected}
      tabbable={tabbable}
      stale={offline}
      unsized={factory.external === "inspect"}
      still={factory.paused}
      holders={holders}
      asks={asks}
      stuck={stuck}
      onOpen={open}
      onSelect={onSelect}
      onMenu={menu}
      onGrab={l.state === "planned" && !fixed ? grab : undefined}
      onHand={fixed ? undefined : hand}
      onDrop={
        l.state === "planned" && !fixed
          ? (id, index) =>
              void place(
                id,
                reorderShown(
                  planned,
                  l.cards.filter(isMovable).map((c) => c.id),
                  id,
                  index,
                ),
              )
          : undefined
      }
      headerAction={head(l.state)}
      footer={footer(l)}
    />
  );

  return (
    <div
      ref={root}
      className={styles.board}
      data-factory-board=""
      onKeyDown={onKeyDown}
      onFocus={(e) => {
        // A popup's focus comes by here too, and is no card's.
        const at = root.current?.contains(e.target) ? e.target.closest<HTMLElement>("[data-card]") : null;
        lastCard.current = at ? Number(at.dataset.card) : null;
      }}
      onBlur={(e) => {
        // A card that is taken out of the page blurs to nothing; a person goes somewhere.
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) lastCard.current = null;
      }}
    >
      <FactoryRow
        left={<GoingHome factory={factory} />}
        right={
          <BoardTools
            factory={factory}
            view={view}
            field={field}
            onLeaveSearch={() => goTo(startCard(visible, selected))}
          />
        }
      />
      <StartedStrip />
      <Lanes
        names={visible
          .filter((l) => l.state !== "done" || doneOpen)
          .map((l) => ({ state: l.state, title: tx(stateWord(l.state)), count: countOf(l) }))}
        when={factory.revision}
        off={visible.reduce((sum, l) => sum + l.cards.length, 0) > MOST_MOVING}
        doneOpen={doneOpen}
      >
        {visible.filter((l) => l.state !== "done" || doneOpen).map(lane)}
        {!doneOpen && (
          <DoneRail
            cards={done}
            title={tx(stateWord("done"))}
            counted={!first || done.length > 0}
            onOpen={() => showDone(true)}
            onBack={() => goTo(startCard(visible, selected))}
          />
        )}
      </Lanes>
      <LiveBand factory={factory} />
      <span className={styles.said} role="status">
        {said}
      </span>
      {view.adding && !fixed && (
        <NewTask
          project={project}
          quick={isQuick(factory.delegation)}
          anchor={addButton}
          onClose={() => setView(project, { adding: false })}
          onMade={goTo}
        />
      )}
    </div>
  );
}
