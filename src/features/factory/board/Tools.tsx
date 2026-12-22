/** The board's own controls: what was set aside, the filter and the search. */
import { useEffect, useRef, useState } from "react";
import { useTx } from "@/platform/i18n";
import type { FactorySnapshot, TaskCard, TaskPriority, TaskSize } from "@/platform/ipc";
import { Button, Icon, IconButton, Menu, Popup, type MenuItem } from "@/ui";
import { executeAction } from "@/platform/actions";
import { personLabel } from "../shared/ui";
import { act } from "../store";
import { filterCount, isFixed, NO_FILTER, type BoardFilter } from "./model";
import { setFilter, setView, type BoardView } from "./view";
import styles from "./board.module.css";

const SIZES: [TaskSize, string][] = [
  ["small", "Small"],
  ["medium", "Medium"],
  ["large", "Large"],
];
const PRIORITIES: [TaskPriority, string][] = [
  ["high", "High"],
  ["normal", "Normal"],
  ["low", "Low"],
];

const toggled = <T,>(list: readonly T[], item: T): T[] =>
  list.includes(item) ? list.filter((i) => i !== item) : [...list, item];

function filterItems(factory: FactorySnapshot, filter: BoardFilter): MenuItem[] {
  const { projectId } = factory;
  const on = new Set(factory.cards.flatMap((c) => c.people));
  const people = factory.members.filter((m) => on.has(m.name));
  return [
    {
      label: "Needs a Look",
      hint: "Waiting for you, held, failed or sent back",
      checked: filter.attention,
      keepOpen: true,
      run: () => setFilter(projectId, { attention: !filter.attention }),
    },
    ...(factory.external === "inspect" ? [] : [{ kind: "header", label: "Size" } as MenuItem]),
    ...(factory.external === "inspect" ? [] : SIZES).map(([size, label]): MenuItem => ({
      label,
      checked: filter.sizes.includes(size),
      keepOpen: true,
      run: () => setFilter(projectId, { sizes: toggled(filter.sizes, size) }),
      runWithModifier: () => setFilter(projectId, { sizes: [size] }),
    })),
    { kind: "header", label: "Priority" },
    ...PRIORITIES.map(([priority, label]): MenuItem => ({
      label,
      checked: filter.priorities.includes(priority),
      keepOpen: true,
      run: () => setFilter(projectId, { priorities: toggled(filter.priorities, priority) }),
      runWithModifier: () => setFilter(projectId, { priorities: [priority] }),
    })),
    ...(people.length ? [{ kind: "header", label: "Who" } as MenuItem] : []),
    ...people.map((m): MenuItem => ({
      label: personLabel(m.name, m),
      verbatim: true,
      checked: filter.people.includes(m.name),
      keepOpen: true,
      run: () => setFilter(projectId, { people: toggled(filter.people, m.name) }),
      runWithModifier: () => setFilter(projectId, { people: [m.name] }),
    })),
    { kind: "separator" },
    {
      label: "Clear Filter",
      disabled: filterCount(filter) === 0,
      run: () => setFilter(projectId, { ...NO_FILTER, text: filter.text }),
    },
  ];
}

export function BoardTools({
  factory,
  view,
  onLeaveSearch,
}: {
  factory: FactorySnapshot;
  view: BoardView;
  /** Down or Return in the search field goes on to the cards. */
  onLeaveSearch: () => void;
}) {
  const tx = useTx();
  const { projectId } = factory;
  const { filter, searching } = view;
  const [filtering, setFiltering] = useState(false);
  const filterButton = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const wasSearching = useRef(searching);
  // Opened now, not found open on coming back: the caret goes in only when it was asked for.
  useEffect(() => {
    if (searching && !wasSearching.current) field.current?.focus();
    wasSearching.current = searching;
  }, [searching]);
  const chosen = filterCount(filter);
  const close = () => {
    setView(projectId, { searching: false, filter: { ...filter, text: "" } });
    onLeaveSearch();
  };
  return (
    <div className={styles.tools}>
      <SetAside cards={factory.setAside} offline={isFixed(factory)} />
      <IconButton
        ref={filterButton}
        icon="filter"
        title={
          chosen === 0
            ? tx("Filter Cards")
            : chosen === 1
              ? tx("Filter Cards: 1 choice")
              : tx`Filter Cards: ${chosen} choices`
        }
        pressed={chosen > 0}
        aria-haspopup="menu"
        aria-expanded={filtering}
        onClick={() => setFiltering(!filtering)}
      />
      <Menu
        open={filtering}
        onClose={() => setFiltering(false)}
        anchor={filterButton}
        items={filtering ? filterItems(factory, filter) : []}
        placement="bottom-end"
        aria-label={tx("Filter Cards")}
      />
      {searching ? (
        <span className={styles.search}>
          <Icon name="search" size={14} />
          <input
            ref={field}
            type="text"
            value={filter.text}
            placeholder={tx("Search cards")}
            aria-label={tx("Search cards")}
            onChange={(e) => setFilter(projectId, { text: e.target.value })}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                close();
              } else if (e.key === "Enter" || e.key === "ArrowDown") {
                e.preventDefault();
                e.stopPropagation();
                onLeaveSearch();
              }
            }}
          />
          <IconButton icon="close" size="small" title="Close Search" onClick={close} />
        </span>
      ) : (
        <IconButton icon="search" title="Search Cards" onClick={() => setView(projectId, { searching: true })} />
      )}
    </div>
  );
}

function SetAside({ cards, offline }: { cards: readonly TaskCard[]; offline: boolean }) {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  if (!cards.length) return null;
  return (
    <>
      <button
        ref={anchor}
        type="button"
        className={styles.link}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {tx`Set aside: ${cards.length}`}
      </button>
      <Popup
        open={open}
        onClose={() => setOpen(false)}
        anchor={anchor}
        placement="bottom-end"
        role="dialog"
        aria-label={tx("Set aside")}
        className={styles.aside}
      >
        <ul>
          {cards.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                className={styles.asideCard}
                disabled={offline}
                onClick={() => {
                  setOpen(false);
                  void executeAction("factory.task.open", { task: c.id });
                }}
              >
                <b>
                  #{c.id} {c.title}
                </b>
                <span>{c.hold?.text || c.line}</span>
              </button>
              <Button size="small" disabled={offline} onClick={() => void act({ type: "takeBack", task: c.id })}>
                Take Back
              </Button>
            </li>
          ))}
        </ul>
      </Popup>
    </>
  );
}
