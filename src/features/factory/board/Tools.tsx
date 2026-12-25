/** The board's own controls: search, what needs the person, what changed outside, and the filter. */
import clsx from "clsx";
import { useEffect, useRef, useState, type RefObject } from "react";
import { useTx } from "@/platform/i18n";
import type { FactorySnapshot, TaskPriority, TaskSize } from "@/platform/ipc";
import { formatBinding, isMacHost } from "@/platform/keymap";
import { Icon, IconButton, Menu, StatusMark, tooltipAttrs, type MenuItem } from "@/ui";
import { CountText } from "@/ui/motion";
import { SECTIONS } from "../manage/sections";
import {
  filterCount,
  filterFor,
  needYou,
  needYouText,
  NO_FILTER,
  repositoryRows,
  updatesOf,
  type BoardFilter,
  type OnlyCards,
  type RepositoryRow,
} from "./model";
import { SyncButton } from "./Sync";
import { repositoriesOf } from "../shared/repository";
import { setFilter, setView, type BoardView } from "./view";
import own from "./repositoryFilter.module.css";
import styles from "./work.module.css";

const ONLY: [OnlyCards | null, string][] = [
  [null, "All Cards"],
  ["working", "Being Worked On"],
  ["jira", "From Jira"],
  ["mine", "Mine in Jira"],
];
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

/** The choices of this menu; the repository has its own. */
const ownCount = (filter: BoardFilter) => filterCount({ ...filter, repositories: [] });

function repositoryFilterItems(projectId: string, rows: RepositoryRow[], chosen: BoardFilter["repositories"]) {
  const only = (repositories: string[]) => () => setFilter(projectId, { repositories });
  // The page of all repositories comes with a later version of the Factory view.
  const page = SECTIONS.find((s) => (s as string) === "repos");
  const items: MenuItem[] = [
    { label: "Every Repository", checked: chosen.length === 0, run: only([]) },
    { kind: "separator" },
    ...rows.map(({ id, name, count }): MenuItem => ({
      id: `repository:${id}`,
      label: name,
      verbatim: true,
      shortcut: String(count),
      checked: chosen.includes(id),
      run: only([id]),
    })),
  ];
  const open = () => void import("../manage/state").then((m) => m.openSection(page!));
  if (page) items.push({ kind: "separator" }, { label: "Open Repositories", run: open });
  return items;
}

/** Which repository's cards are shown; a factory with home alone has nothing to choose. */
function RepositoryFilter({ factory, filter }: { factory: FactorySnapshot; filter: BoardFilter }) {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const chosen = filterFor(factory, filter).repositories;
  if (repositoriesOf(factory).length === 0) return null;
  const rows = repositoryRows(factory, chosen);
  const name = rows.find((r) => chosen.includes(r.id))?.name;
  const title = name === undefined ? tx("Filter by Repository") : tx`Repository: ${name}`;
  return (
    <>
      {/* The same button chosen and not, so that the keyboard stays on it. */}
      <button
        ref={button}
        type="button"
        className={clsx(styles.only, own.button, name === undefined && own.bare)}
        data-repository-filter=""
        aria-label={title}
        aria-pressed={name !== undefined}
        aria-haspopup="menu"
        aria-expanded={open}
        data-tooltip-focus=""
        onClick={() => setOpen(!open)}
        {...tooltipAttrs(title, undefined, true)}
      >
        <Icon name="repository" size={16} />
        {name !== undefined && <span className={clsx(styles.long, own.name)}>{name}</span>}
      </button>
      <Menu
        open={open}
        onClose={() => setOpen(false)}
        anchor={button}
        items={open ? repositoryFilterItems(factory.projectId, rows, chosen) : []}
        placement="bottom-end"
        aria-label={tx("Filter by Repository")}
      />
    </>
  );
}

function filterItems(factory: FactorySnapshot, { filter, doneOpen }: BoardView): MenuItem[] {
  const { projectId } = factory;
  const inspects = factory.external === "inspect";
  return [
    ...ONLY.map(([only, label]): MenuItem => ({
      label,
      checked: filter.only === only,
      run: () => setFilter(projectId, { only }),
    })),
    { kind: "separator" },
    {
      label: "Needs a Look",
      hint: "Waiting for you, held, failed or sent back",
      checked: filter.attention,
      keepOpen: true,
      run: () => setFilter(projectId, { attention: !filter.attention }),
    },
    {
      label: "Only Updates",
      hint: "Changed in Jira or Azure DevOps since you last looked",
      checked: filter.updates,
      keepOpen: true,
      run: () => setFilter(projectId, { updates: !filter.updates }),
    },
    {
      label: "Show Done",
      checked: doneOpen,
      keepOpen: true,
      run: () => setView(projectId, { doneOpen: !doneOpen }),
    },
    ...(inspects ? [] : [{ kind: "header", label: "Size" } as MenuItem]),
    ...(inspects ? [] : SIZES).map(([size, label]): MenuItem => ({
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
    { kind: "separator" },
    {
      label: "Clear Filter",
      disabled: ownCount(filter) === 0 && !filter.needsYou && !filter.updates,
      run: () => setFilter(projectId, { ...NO_FILTER, text: filter.text, repositories: filter.repositories }),
    },
  ];
}

export function BoardTools({
  factory,
  view,
  field,
  onLeaveSearch,
}: {
  factory: FactorySnapshot;
  view: BoardView;
  /** The search field while it is open. */
  field: RefObject<HTMLInputElement | null>;
  /** Down or Return in the search field goes on to the cards. */
  onLeaveSearch: () => void;
}) {
  const tx = useTx();
  const { projectId } = factory;
  const { filter, searching } = view;
  const [filtering, setFiltering] = useState(false);
  const filterButton = useRef<HTMLButtonElement>(null);
  const searchButton = useRef<HTMLButtonElement>(null);
  /** Opened with the button, which then takes the keyboard back; else it was in a card. */
  const byButton = useRef(false);
  const wasSearching = useRef(searching);
  // Opened now, not found open on coming back: the caret goes in only when it was asked for.
  useEffect(() => {
    if (searching && !wasSearching.current) field.current?.focus();
    if (!searching) byButton.current = false;
    wasSearching.current = searching;
  }, [searching, field]);
  const close = () => {
    setView(projectId, { searching: false, filter: { ...filter, text: "" } });
    if (byButton.current) searchButton.current?.focus();
    else onLeaveSearch();
  };
  const chosen = ownCount(filter);
  const needs = needYou(factory);
  // A question about the whole project has no card to show.
  const cardless = needs.count > needs.cards.size;
  const updates = updatesOf(factory);
  const only = (key: "needsYou" | "updates", count: number, text: string, tip: string) =>
    (count > 0 || filter[key]) && (
      <button
        type="button"
        className={styles.only}
        aria-pressed={filter[key]}
        aria-label={text}
        data-tooltip-focus=""
        onClick={() => setFilter(projectId, { [key]: !filter[key] } satisfies Partial<BoardFilter>)}
        {...tooltipAttrs(tip, undefined, true)}
      >
        {/* A shape of its own each, so that the bare numbers of a narrow bar are told apart. */}
        {key === "needsYou" ? (
          <StatusMark kind="needsYou" />
        ) : (
          <Icon name="vcs-incoming" size={14} className={styles.updates} />
        )}
        <span className={styles.long}>
          <CountText value={text} />
        </span>
        <span className={styles.short}>
          <CountText value={count} />
        </span>
      </button>
    );
  return (
    <div className={styles.tools} data-work-tools="">
      {searching && (
        <input
          ref={field}
          type="text"
          className={styles.search}
          value={filter.text}
          placeholder={tx("Search cards")}
          aria-label={tx("Search cards")}
          autoComplete="off"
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
      )}
      {only(
        "needsYou",
        needs.count,
        needYouText(tx, needs.count),
        cardless
          ? tx("Show only the cards that wait for you. What is about the whole project is with the Lead")
          : tx("Show only the cards that wait for you"),
      )}
      {only(
        "updates",
        updates,
        updates === 1 ? tx("1 update") : tx`${updates} updates`,
        tx("Show only the cards that changed in Jira or Azure DevOps since you last looked"),
      )}
      <SyncButton factory={factory} />
      <IconButton
        ref={searchButton}
        icon="search"
        title="Search Cards"
        data-tooltip-focus=""
        shortcut={formatBinding(isMacHost() ? "Meta+F" : "Ctrl+F")}
        aria-expanded={searching}
        onClick={() => {
          byButton.current = true;
          if (searching) close();
          else setView(projectId, { searching: true });
        }}
      />
      <RepositoryFilter factory={factory} filter={filter} />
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
        data-tooltip-focus=""
        aria-haspopup="menu"
        aria-expanded={filtering}
        onClick={() => setFiltering(!filtering)}
      />
      <Menu
        open={filtering}
        onClose={() => setFiltering(false)}
        anchor={filterButton}
        items={filtering ? filterItems(factory, view) : []}
        placement="bottom-end"
        aria-label={tx("Filter Cards")}
      />
    </div>
  );
}
