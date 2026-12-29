/** The board before the start: what was found, whose it is, and what the team would begin with. */
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useTx } from "@/platform/i18n";
import type { FoundTask, Setup, TaskCard } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { IconButton, showContextMenu } from "@/ui";
import boardStyles from "../../board/board.module.css";
import { DoneRail, Lane } from "../../board/Lane";
import { Lanes } from "../../board/Lanes";
import {
  besideGone,
  columnOf,
  COLUMNS,
  landsByPullRequest,
  moveFrom,
  startCard,
  typeAhead,
  type Column,
  type Lane as LaneModel,
  type Move,
} from "../../board/model";
import { useNow } from "../../shared/format";
import { stateWord } from "../../shared/ui";
import { isUnaccepted, teamCards, useSetup } from "../store";
import { handToTeam, review } from "./corrections";
import { isOthers, planCards, type CardMark } from "./foundCard";
import { planMenu, planMenuTitle } from "./planMenus";
import styles from "./plan.module.css";

const NO_CARDS: ReadonlySet<number> = new Set();
const NOBODY: ReadonlyMap<number, never> = new Map<number, never>();
/** While it is read, every column that can still get cards has at least this many shapes. */
const COMING = 2;
/** Finished work listed at first. */
const NEWEST = 7;
/** More cards than this change places at once. */
const MOST_MOVING = 60;
const TYPE_AHEAD_MS = 900;

const MOVES: Readonly<Record<string, Move>> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
  Home: "first",
  End: "last",
};

export function PlanBoard({ setup }: { setup: Setup }) {
  const tx = useTx();
  const now = useNow();
  const project = useProject((s) => s.project?.root) ?? "";
  const open = useSetup((s) => s.open);
  const [doneKept, setDoneKept] = useState(false);
  const [all, setAll] = useState(false);
  const [chosen, setChosen] = useState<number | null>(null);
  const root = useRef<HTMLDivElement>(null);

  // The words on the cards follow the language.
  const cards = useMemo(() => planCards(setup), [setup, tx]); // oxlint-disable-line react-hooks/exhaustive-deps
  const found = useMemo(() => new Map(cards.map((c) => [c.card.id, c.found])), [cards]);
  const settled = !setup.reading && !setup.stopped;
  const changeable = settled && isUnaccepted(setup);
  // While it is read a card only shows what was found.
  const marks = useMemo<ReadonlyMap<number, CardMark>>(
    () =>
      new Map(
        cards.map(({ card, mark, found: f }) => [
          card.id,
          changeable ? { ...mark, onReview: () => void review(f) } : { ...mark, kept: true },
        ]),
      ),
    [cards, changeable],
  );
  // As on the board: one that a card brought stays, so nothing moves when the card leaves.
  const { delegation } = setup;
  const inReview = cards.some((c) => columnOf(c.card) === "review");
  const [reviewIn, setReviewIn] = useState<string | null>(null);
  if (inReview && reviewIn !== setup.id) setReviewIn(setup.id);
  const hasReview = inReview || reviewIn === setup.id || landsByPullRequest({ delegation });
  const lanes = useMemo(
    () =>
      COLUMNS.filter((state) => state !== "review" || hasReview).map((state): LaneModel => {
        const here = cards.flatMap((c) => (columnOf(c.card) === state ? [c.card] : []));
        return { state, total: here.length, cards: here, asking: NO_CARDS, limit: null, held: null };
      }),
    [cards, hasReview],
  );
  const finished = lanes.at(-1)!.cards;

  const shownId = open && "card" in open ? open.card : null;
  const shown = shownId === null ? null : (cards.find((c) => c.found.id === shownId)?.card ?? null);
  const inDone = shown !== null && columnOf(shown) === "done";
  const doneOpen = doneKept || inDone;
  const older = shown !== null && finished.indexOf(shown) >= NEWEST;
  const listed = all || older ? finished : finished.slice(0, NEWEST);
  const visible = lanes.map((l) => (l.state === "done" ? { ...l, cards: doneOpen ? listed : [] } : l));
  const at = shown?.id ?? chosen;
  const selected = at !== null && visible.some((l) => l.cards.some((c) => c.id === at)) ? at : null;
  const tabbable = startCard(visible, selected);

  const focusCard = useCallback((id: number | null, scroll = true) => {
    const button = root.current?.querySelector<HTMLElement>(`[data-card="${id}"] > button`);
    if (!button) return false;
    button.focus({ preventScroll: true });
    if (scroll) button.parentElement!.scrollIntoView({ block: "nearest", inline: "nearest" });
    return true;
  }, []);

  // A card that changes hands moves to another column, and one that leaves is gone: the focus stays on the board.
  const lastCard = useRef<number | null>(null);
  const lastLanes = useRef<readonly LaneModel[]>(visible);
  useLayoutEffect(() => {
    const before = lastLanes.current;
    lastLanes.current = visible;
    const last = lastCard.current;
    if (last !== null && document.activeElement === document.body && !focusCard(last, false))
      focusCard(besideGone(before, visible, last), false);
  });
  const goTo = (id: number | null) => {
    if (id === null) return;
    setChosen(id);
    focusCard(id);
  };

  // The page draws the popover beside its card, which has to be in view, whoever opened it.
  const shownNumber = shown?.id ?? null;
  useLayoutEffect(() => {
    if (shownNumber === null) return;
    // They stay open once the popover is closed, so the card is still there.
    // oxlint-disable-next-line react/set-state-in-effect -- the section that holds the card opens before the card is scrolled to
    if (inDone) setDoneKept(true);
    if (older) setAll(true);
    root.current
      ?.querySelector<HTMLElement>(`[data-card="${shownNumber}"]`)
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [shownNumber, inDone, older]);

  const openCard = useCallback(
    (card: TaskCard) => {
      const of = found.get(card.id);
      if (!of) return;
      setChosen(card.id);
      // The popover gives the focus back to where it was.
      focusCard(card.id);
      useSetup.setState({ open: { card: of.id } });
    },
    [found, focusCard],
  );
  const onSelect = useCallback((card: TaskCard) => setChosen(card.id), []);
  const menu = useCallback(
    (card: TaskCard, at: { x: number; y: number }) => {
      const of = found.get(card.id);
      if (!of) return;
      setChosen(card.id);
      focusCard(card.id, false);
      showContextMenu(
        at,
        planMenu(setup, of, at, root.current, () => openCard(card)),
        {
          owner: root.current,
          title: planMenuTitle(of),
        },
      );
    },
    [found, setup, openCard, focusCard],
  );
  const hand = useCallback(
    (card: TaskCard) => {
      const of = found.get(card.id);
      if (!of) return;
      if (isOthers(of)) return openCard(card);
      void handToTeam(of);
    },
    [found, openCard],
  );

  const doneAsked = useRef(false);
  const showDone = (next: boolean) => {
    doneAsked.current = true;
    setDoneKept(next);
  };
  useLayoutEffect(() => {
    const done = root.current?.querySelector<HTMLElement>('[data-lane="done"]');
    if (doneOpen) done?.scrollIntoView({ block: "nearest", inline: "end" });
    if (!doneAsked.current) return;
    doneAsked.current = false;
    const first =
      done?.querySelector<HTMLElement>("[data-card] > button") ?? done?.querySelector<HTMLElement>("header button");
    (doneOpen ? first : done)?.focus({ preventScroll: true });
  }, [doneOpen]);

  const typed = useRef({ text: "", at: 0 });
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.nativeEvent.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
    // Keys of a menu or a popover come by here too, though they are drawn elsewhere.
    const target = e.target as HTMLElement;
    const onCard = root.current?.contains(target) ? target.closest<HTMLElement>("[data-card]") : null;
    if (!onCard) return;
    const id = Number(onCard.dataset.card);
    const move = MOVES[e.key];
    if (move) {
      e.preventDefault();
      const next = moveFrom(visible, id, move);
      if (move === "right" && next === id && !doneOpen)
        root.current?.querySelector<HTMLElement>('[data-lane="done"]')?.focus();
      else goTo(next);
    } else if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) {
      e.preventDefault();
      const card = cards.find((c) => c.card.id === id)?.card;
      const r = onCard.getBoundingClientRect();
      if (card) menu(card, { x: r.left + 12, y: r.top + 28 });
    } else if (e.key.length === 1 && e.key !== " ") {
      const fresh = e.timeStamp - typed.current.at > TYPE_AHEAD_MS;
      typed.current = { text: (fresh ? "" : typed.current.text) + e.key, at: e.timeStamp };
      const hit = typeAhead(visible, id, typed.current.text);
      if (hit !== null) {
        e.preventDefault();
        goTo(hit);
      }
    }
  };

  const { reading, facts } = setup;
  const team = teamCards(setup).length;
  const counted = finished.length > 0 || (facts?.commitsRead ?? 0) > 0 || settled;

  const empty = (state: Column): ReactNode => {
    if (state !== "planned" || !changeable) return null;
    return (
      <p className={boardStyles.say}>
        {/* What to do about it stands beside Start. */}
        {tx("Nothing is planned.")}
      </p>
    );
  };
  const countOf = (l: LaneModel) => (l.state === "done" ? finished.length : l.cards.length);
  const more = finished.length - NEWEST;
  const ghosts = ({ state, cards: here }: LaneModel) =>
    reading && !setup.stopped && state !== "testing" && state !== "done" ? Math.max(0, COMING - here.length) : 0;

  /** The same for every column. */
  const shared = {
    project: `${project}#plan`,
    now,
    selected,
    tabbable,
    stale: true,
    unsized: true,
    still: false,
    holders: NOBODY,
    asks: NOBODY,
    stuck: NO_CARDS,
    marks,
    onOpen: openCard,
    onSelect,
    onMenu: menu,
    onHand: changeable ? hand : undefined,
  };

  return (
    <div
      ref={root}
      className={styles.board}
      data-plan-board=""
      onKeyDown={onKeyDown}
      onFocus={(e) => {
        const at = root.current?.contains(e.target) ? e.target.closest<HTMLElement>("[data-card]") : null;
        lastCard.current = at ? Number(at.dataset.card) : null;
      }}
      onBlur={(e) => {
        // A card that is taken out of the page blurs to nothing; a person goes somewhere.
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) lastCard.current = null;
      }}
    >
      <Lanes
        names={visible
          .filter((l) => l.state !== "done" || doneOpen)
          .map((l) => ({ state: l.state, title: tx(stateWord(l.state)), count: countOf(l) || null }))}
        when={standing(cards)}
        off={cards.length > MOST_MOVING}
        doneOpen={doneOpen}
      >
        {visible
          .filter((l) => l.state !== "done" || doneOpen)
          .map((l) => {
            const count = countOf(l);
            return (
              <Lane
                key={l.state}
                {...shared}
                lane={l}
                title={tx(stateWord(l.state))}
                count={count || null}
                note={l.state === "planned" && team > 1 && settled ? tx("in the Lead's order") : null}
                empty={empty(l.state)}
                ghosts={ghosts(l)}
                headerAction={
                  l.state === "done" && (
                    <IconButton
                      icon="chevron-right"
                      size="small"
                      title="Collapse Done"
                      onClick={() => showDone(false)}
                    />
                  )
                }
                footer={
                  l.state === "done" &&
                  more > 0 &&
                  listed !== finished && (
                    <button type="button" className={boardStyles.below} onClick={() => setAll(true)}>
                      {more === 1 ? tx("And 1 older one.") : tx`And ${more} older ones.`}
                    </button>
                  )
                }
              />
            );
          })}
        {!doneOpen && (
          <DoneRail
            cards={finished}
            title={tx(stateWord("done"))}
            counted={counted}
            onOpen={() => showDone(true)}
            onBack={() => goTo(startCard(visible, selected))}
          />
        )}
      </Lanes>
    </div>
  );
}

/** Changes when a card comes, goes, or changes hands or its place. */
const standing = (cards: readonly { card: TaskCard; found: FoundTask }[]) =>
  cards.map(({ card, found }) => `${card.id}:${card.state}:${found.whose}`).join();
