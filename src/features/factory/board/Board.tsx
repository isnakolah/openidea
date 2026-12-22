/** The Work tab: every task of the factory as a card in one of five columns. */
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
} from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { FactorySnapshot, TaskCard, TaskState } from "@/platform/ipc";
import { Button, Icon, IconButton, showContextMenu, Spinner, startPointerDrag } from "@/ui";
import { usePaneShown } from "@/workbench/contributions";
import { useNow } from "../shared/format";
import { FactoryRow, stateWord } from "../shared/ui";
import { Unread } from "../shared/Unread";
import { useFactory } from "../store";
import { FlowLine } from "./Flow";
import { CARD_DRAG, Lane } from "./Lane";
import { useKept } from "./kept";
import { askLead, cardMenu, orderPlanned } from "./menu";
import {
  doneShown,
  FIRST_SHOWN,
  isEarlier,
  isFiltered,
  isFirstBoard,
  isFixed,
  landsByPullRequest,
  lanesOf,
  leadAway,
  moveFrom,
  NO_FILTER,
  reorder,
  reorderShown,
  sameOrder,
  shownLanes,
  startCard,
  typeAhead,
  type Lane as LaneModel,
  type Move,
} from "./model";
import { NewTask } from "./NewTask";
import { BoardNotes } from "./Notes";
import { ResumePage } from "./Resume";
import { BoardTools } from "./Tools";
import { TurnedOff } from "./TurnedOff";
import { setFilter, setView, useBoardView, type BoardView } from "./view";
import styles from "./board.module.css";

export function BoardEditor() {
  const tx = useTx();
  const factory = useFactory((s) => s.factory);
  const kept = useKept((s) => s.kept);
  const unread = useFactory((s) => s.unread !== null);
  if (factory === undefined && unread)
    return (
      <div className={styles.none}>
        <Unread />
      </div>
    );
  if (factory === undefined)
    return (
      <div className={styles.none}>
        <Spinner size={16} />
        <span>{tx("Reading the factory…")}</span>
      </div>
    );
  if (factory === null && kept) return <TurnedOff />;
  if (factory === null)
    return (
      <div className={styles.none}>
        <p>{tx("This project has no software factory.")}</p>
        <Button onClick={() => void executeAction("factory.setup.enable")}>Set Up a Software Factory…</Button>
      </div>
    );
  return <Work factory={factory} />;
}

function Work({ factory }: { factory: FactorySnapshot }) {
  const view = useBoardView(factory.projectId);
  if (view.resume && factory.resumed) return <ResumePage factory={factory} report={factory.resumed} />;
  return <Board factory={factory} />;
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
const NONE: ReadonlySet<number> = new Set();

/** Cards that changed column since the last drawing, while the board was on screen. */
function useArrived(cards: readonly TaskCard[]): ReadonlySet<number> {
  const [known, setKnown] = useState(() => ({ cards, places: placesOf(cards), arrived: NONE }));
  if (known.cards !== cards) {
    const places = placesOf(cards);
    const arrived = new Set(
      cards.filter((c) => known.places.has(c.id) && known.places.get(c.id) !== c.state).map((c) => c.id),
    );
    const next = { cards, places, arrived: arrived.size ? arrived : known.arrived };
    setKnown(next);
    return next.arrived;
  }
  return known.arrived;
}
const placesOf = (cards: readonly TaskCard[]) => new Map(cards.map((c) => [c.id, c.state]));

export function Board({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const now = useNow();
  const shown = usePaneShown();
  const { projectId: project, host } = factory;
  const offline = !host.connected;
  // Another tool runs the project, or its computer is out of reach: looking only.
  const fixed = isFixed(factory);
  const view = useBoardView(project);
  const { filter, allDone, allEarlier, allPlanned } = view;
  const root = useRef<HTMLDivElement>(null);
  const [said, setSaid] = useState("");
  const [adding, setAdding] = useState(false);
  const addButton = useRef<HTMLButtonElement>(null);
  const arrived = useArrived(factory.cards);

  // The order the person just gave stands until the factory answers with its own.
  const [ordered, setOrdered] = useState<{ ids: number[]; revision: number } | null>(null);
  const cards = useMemo(() => {
    if (!ordered || ordered.revision !== factory.revision) return factory.cards;
    return factory.cards.map((c) => {
      const at = c.state === "planned" ? ordered.ids.indexOf(c.id) : -1;
      return at < 0 ? c : { ...c, order: at };
    });
  }, [factory, ordered]);

  const pullRequests = landsByPullRequest(factory);
  const lanes = useMemo(
    () => lanesOf({ cards, columns: factory.columns }, filter, pullRequests),
    [cards, factory.columns, filter, pullRequests],
  );
  const filtering = isFiltered(filter);
  const first = isFirstBoard(factory);
  const visible = useMemo(
    () =>
      shownLanes(lanes, {
        versions: allDone || filtering,
        // Another tool's board has no versions: what it finished is all there is to show.
        earlier: allEarlier || filtering || factory.external === "inspect",
        planned: allPlanned || filtering || !first,
      }),
    [lanes, allDone, allEarlier, allPlanned, filtering, first, factory.external],
  );
  const planned = useMemo(
    () =>
      cards
        .filter((c) => c.state === "planned")
        .sort((a, b) => a.order - b.order || a.id - b.id)
        .map((c) => c.id),
    [cards],
  );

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
  const hadFocus = useRef(false);
  const focusCard = useCallback((id: number | null, scroll = true) => {
    const button = root.current?.querySelector<HTMLElement>(`[data-card="${id}"] > button`);
    if (!button) return false;
    button.focus({ preventScroll: true });
    if (scroll) button.parentElement!.scrollIntoView({ block: "nearest", inline: "nearest" });
    return true;
  }, []);
  useLayoutEffect(() => {
    if (focusNext.current !== null && focusCard(focusNext.current)) focusNext.current = null;
    else if (hadFocus.current && shown && document.activeElement === document.body) focusCard(selected, false);
  });
  const goTo = (id: number | null) => {
    if (id === null) return;
    select(id);
    if (!focusCard(id)) focusNext.current = id;
  };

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
  const members = factory.members;
  const menu = useCallback(
    (card: TaskCard, at: { x: number; y: number }) => {
      select(card.id);
      showContextMenu(at, cardMenu(card, { members, planned, offline, fixed }), {
        owner: root.current,
        title: `#${card.id} ${card.title}`,
      });
    },
    [members, planned, offline, fixed, select],
  );

  const place = async (id: number, next: number[]) => {
    if (sameOrder(planned, next)) return;
    setOrdered({ ids: next, revision: factory.revision });
    setSaid(tx`#${id} is number ${next.indexOf(id) + 1} of ${next.length} in Planned`);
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
      root.current?.querySelector<HTMLInputElement>("input")?.focus();
      return;
    }
    const onCard = (e.target as HTMLElement).closest<HTMLElement>("[data-card]");
    if (!onCard) return;
    const id = Number(onCard.dataset.card);
    const card = cards.find((c) => c.id === id);
    if (!card) return;
    const move = MOVES[e.key];
    if (move && e.altKey && !e.metaKey && !e.ctrlKey && (move === "up" || move === "down")) {
      if (card.state !== "planned" || fixed) return;
      e.preventDefault();
      const at = planned.indexOf(id);
      void place(id, reorder(planned, id, move === "up" ? Math.max(0, at - 1) : at + 2));
    } else if (move && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      goTo(moveFrom(visible, id, move));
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

  // The keyboard goes on from the card that was left when the tab is shown again.
  useEffect(() => {
    if (shown && document.activeElement === document.body) focusCard(tabbable, false);
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- only on being shown
  }, [shown]);

  const bare = factory.cards.length === 0;
  const versions = factory.versions.length;

  const lane = (l: LaneModel) => {
    const whole = lanes.find((w) => w.state === l.state)!;
    return (
      <Lane
        key={l.state}
        project={project}
        lane={l}
        title={tx(stateWord(l.state))}
        note={note(l.state)}
        empty={
          <Empty state={l.state} factory={factory} filtering={filtering && whole.total > 0} first={first} bare={bare} />
        }
        now={now}
        selected={selected}
        tabbable={tabbable}
        stale={offline}
        unsized={factory.external === "inspect"}
        arrived={arrived}
        onOpen={open}
        onSelect={onSelect}
        onMenu={menu}
        onGrab={l.state === "planned" && !fixed ? grab : undefined}
        onDrop={
          l.state === "planned" && !fixed
            ? (id, index) =>
                void place(
                  id,
                  reorderShown(
                    planned,
                    l.cards.map((c) => c.id),
                    id,
                    index,
                  ),
                )
            : undefined
        }
        headerAction={
          l.state === "planned" && !fixed ? (
            <IconButton
              ref={addButton}
              icon="plus"
              size="small"
              title="New Task"
              className={styles.add}
              aria-haspopup="dialog"
              aria-expanded={adding}
              onClick={() => setAdding(true)}
            />
          ) : undefined
        }
        footer={footer(l, whole)}
      />
    );
  };

  const note = (state: TaskState): string | null => {
    const l = lanes.find((x) => x.state === state)!;
    if (state === "planned") {
      if (bare || fixed) return null;
      if (leadAway(factory)) return tx("nothing new starts");
      return factory.flow.state === "held" ? tx("held") : tx("ordered by the Lead");
    }
    if (state === "done") return versions === 0 ? null : versions === 1 ? tx("1 version") : tx`${versions} versions`;
    return l.limit === null ? null : tx`${l.total} of ${l.limit}`;
  };

  const footer = (l: LaneModel, whole: LaneModel) => {
    const link = (text: string, change: Partial<BoardView>) => (
      <button type="button" className={styles.link} onClick={() => setView(project, change)}>
        {text}
      </button>
    );
    if (l.state === "planned") {
      const more = whole.cards.length - l.cards.length;
      return (
        <>
          {more > 0
            ? link(more === 1 ? tx("1 more planned") : tx`${more} more planned`, { allPlanned: true })
            : first && allPlanned && !filtering && l.cards.length > FIRST_SHOWN
              ? link(tx("Show fewer"), { allPlanned: false })
              : null}
          {!fixed && !bare && more === 0 && (
            <button type="button" className={styles.ask} onClick={() => askLead("")}>
              <Icon name="plus" size={14} />
              {tx("Ask the Lead")}
            </button>
          )}
        </>
      );
    }
    if (l.state === "done") {
      if (filtering || factory.external === "inspect") return null;
      const all = whole.cards.filter((c) => !isEarlier(c)).length;
      const more = all - l.cards.filter((c) => !isEarlier(c)).length;
      const earlier = whole.cards.length - all;
      return (
        <>
          {more > 0
            ? link(more === 1 ? tx("1 earlier version") : tx`${more} earlier versions`, { allDone: true })
            : allDone && all > doneShown(all)
              ? link(tx("Show fewer"), { allDone: false })
              : null}
          {earlier > 0 &&
            (allEarlier
              ? link(tx("Hide what was delivered before the factory"), { allEarlier: false })
              : link(
                  earlier === 1 ? tx("1 delivered before the factory") : tx`${earlier} delivered before the factory`,
                  { allEarlier: true },
                ))}
        </>
      );
    }
    if (l.held && !fixed && !leadAway(factory))
      return (
        <p className={styles.held}>
          <b>{tx("Held.")}</b> {l.held}
        </p>
      );
    return null;
  };

  return (
    <div
      ref={root}
      className={styles.board}
      data-factory-board=""
      onKeyDown={onKeyDown}
      onFocus={() => (hadFocus.current = true)}
      onBlur={(e) => {
        // A card that is taken out of the page blurs to nothing; a person goes somewhere.
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) hadFocus.current = false;
      }}
    >
      <BoardNotes factory={factory} />
      <FactoryRow
        left={<FlowLine factory={factory} />}
        right={<BoardTools factory={factory} view={view} onLeaveSearch={() => goTo(startCard(visible, selected))} />}
      />
      <div className={styles.lanes}>{visible.map(lane)}</div>
      {filtering && visible.every((l) => l.cards.length === 0) && (
        <div className={styles.nothing} role="status">
          <span>{tx("No card matches.")}</span>
          <Button size="small" onClick={() => setFilter(project, NO_FILTER)}>
            Show All Cards
          </Button>
        </div>
      )}
      <span className={styles.said} role="status">
        {said}
      </span>
      {adding && <NewTask anchor={addButton} onClose={() => setAdding(false)} onMade={goTo} />}
    </div>
  );
}

/** What an empty column is for, in the words of the moment. */
function Empty({
  state,
  factory,
  filtering,
  first,
  bare,
}: {
  state: TaskState;
  factory: FactorySnapshot;
  filtering: boolean;
  first: boolean;
  bare: boolean;
}): ReactNode {
  const tx = useTx();
  if (filtering) return null;
  const text = (): ReactNode => {
    switch (state) {
      case "planned":
        return (
          <>
            <b>{tx("Nothing planned.")}</b>{" "}
            {tx("Ask the Lead for something. It turns your sentence into cards with checks.")}
          </>
        );
      case "building": {
        const next = factory.cards.find((c) => c.next);
        if (first && next && factory.flow.state === "flowing")
          return (
            <>
              <Spinner size={12} /> <b>{tx("Assigning.")}</b>{" "}
              {tx`The Lead gives #${next.id} ${next.title} to a Builder.`}
            </>
          );
        return tx("Cards move here when a Builder starts.");
      }
      case "testing":
        return first
          ? tx("When a Builder finishes a card, a Tester checks it here.")
          : tx("A Tester checks every card. A Builder cannot pass their own work.");
      case "review":
        return tx("Cards wait here while their pull request is reviewed. They land when it is merged.");
      case "needsYou":
        return bare || first ? tx("Only what you kept for yourself arrives here.") : tx("Nothing is waiting for you.");
      case "done":
        return tx("Each finished card becomes a version you can open or restore.");
    }
  };
  // What it says is about this factory's own team and columns.
  if (factory.external === "inspect") return null;
  return state === "planned" && !factory.host.connected ? null : (
    <div className={styles.empty}>
      {state === "planned" && bare ? (
        <button type="button" onClick={() => askLead("")}>
          {text()}
        </button>
      ) : (
        <p>{text()}</p>
      )}
    </div>
  );
}
