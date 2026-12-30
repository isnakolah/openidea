/** The list beside the canvas: every design of the book by its band, each with where it stands. */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import type { DesignBook, DesignPage } from "@/platform/ipc";
import {
  Chip,
  Icon,
  IconButton,
  Input,
  SearchField,
  showContextMenu,
  StatusMark,
  tooltipAttrs,
  Tree,
  type MenuItem,
  type TreeHandle,
  type TreeRowState,
} from "@/ui";
import { beginSearch, endSearch, flyTo, useCanvasTop } from "./canvasApi";
import {
  firstFound,
  focusCanvas,
  isAmong,
  markedRow,
  placeOfRow,
  rowsOf,
  unfoldedAtFirst,
  wantedOf,
  type ListBand,
  type ListRow,
} from "./designList";
import { OTHER, type Feature } from "./features";
import { groupsOn, isEditable, kindOf, pagesOn } from "./model";
import { useNewDesigns } from "./newSince";
import {
  countOf,
  designsText,
  differencesOf,
  differencesText,
  featureSteps,
  nextSteps,
  pressStep,
  rowStep,
  severalStep,
  showOf,
  SHOWS,
  standingIn,
  standingOfFeature,
  stepTip,
  type NextStep,
  type Show,
} from "./standing";
import { placeGroup, placePage, removeGroup, rename, showOnly, useDesign } from "./state";
import { EntryState } from "./Tokens";
import styles from "./Design.module.css";

const ROW = 26;
const PAD = 8;

const NONE: ReadonlySet<string> = new Set();
const EMPTY: ListRow[] = [];
const keyOf = (node: ListRow) => node.key;
const noChildren = () => EMPTY;
const isBand = (node: ListRow) => node.type === "band";

/** What the list keeps as its cursor: the id of a page or of a feature, which is also what is renamed. */
const idOf = (node: ListRow | null | undefined): string | null => {
  if (node?.type === "page") return node.page.id;
  // A group of Built has the same id as its feature, and is none.
  return node?.type === "band" && node.band.kind === "coming" ? (node.band.group?.id ?? OTHER) : null;
};
const featureAt = ({ group, pages }: ListBand): Feature => ({ id: group?.id ?? OTHER, group, pages });
/** Rows that can be moved, and that others are moved to. */
const isNext = (node: ListRow) =>
  node.type === "page" ? node.page.shelf === "next" : node.type === "band" && node.band.kind === "coming";

const stepItem = (step: NextStep): MenuItem => ({
  label: step.label,
  disabled: step.why !== undefined,
  why: step.why,
  hint: step.tip,
  run: () => step.run(null, true),
});

export function pageItems(book: DesignBook, page: DesignPage): MenuItem[] {
  const arg = { page: page.id };
  const action = (name: string): MenuItem => ({ kind: "action", action: `factory.design.${name}`, arg, icon: null });
  const open: MenuItem = { label: "Open", run: () => void flyTo({ at: "design", design: page.id }, { choose: true }) };
  if (page.shelf === "built") return [open, action("copyToNext"), action("copyName")];
  const groups = groupsOn(book, "next");
  return [
    open,
    ...nextSteps(book, page).map(stepItem),
    { kind: "separator" },
    ...(isEditable(page)
      ? ([
          action("renamePage"),
          action("pageUp"),
          action("pageDown"),
          ...(groups.length > 1
            ? [
                {
                  label: "Move to Group",
                  submenu: groups.map(({ group }): MenuItem => ({
                    label: group?.title ?? "Other",
                    verbatim: group !== null,
                    checked: (group?.id ?? null) === page.group,
                    run: () => void placePage(page.id, group?.id ?? null, null),
                  })),
                } satisfies MenuItem,
              ]
            : []),
          { kind: "separator" },
        ] satisfies MenuItem[])
      : []),
    action("copyName"),
    action("removePage"),
  ];
}

const featureItems = (book: DesignBook, feature: Feature): MenuItem[] => {
  const { id, group, pages } = feature;
  return [
    { label: "Open", run: () => void flyTo({ at: "band", band: `coming:${id}` }) },
    ...featureSteps(book, feature).map(stepItem),
    ...(group
      ? ([
          { kind: "action", action: "factory.design.changeStory", arg: { feature: id }, icon: null },
          { kind: "separator" },
          {
            label: "Rename…",
            shortcutAction: "factory.design.renamePage",
            run: () => useDesign.setState({ renaming: id }),
          },
          {
            label: "Remove Group",
            disabled: pages.length > 0,
            why: pages.length > 0 ? "Move its pages to another group first." : undefined,
            run: () => void removeGroup(id),
          },
        ] satisfies MenuItem[])
      : []),
  ];
};

/** One chip for each kind of design there is, with how many; a press lists only those and fades the others on the canvas. */
function Filter({ book }: { book: DesignBook }) {
  const tx = useTx();
  const only = useDesign((s) => s.only);
  const counts = useMemo(() => {
    const found = new Map<Show | null, number>();
    for (const page of pagesOn(book, "next")) {
      const show = showOf(book, page);
      found.set(show, (found.get(show) ?? 0) + 1);
    }
    return found;
  }, [book]);
  return (
    <div className={styles.filter} role="toolbar" aria-label={tx("Show only")}>
      {SHOWS.filter(({ show }) => counts.has(show) || show === only).map(({ show, label, icon }) => (
        <Chip key={show} title={tx(label)} selected={show === only} onClick={() => showOnly(show)}>
          <span className={styles.chip}>
            <StatusMark kind={icon} label={tx(label)} iconOnly size={12} tip={null} />
            {counts.get(show) ?? 0}
          </span>
        </Chip>
      ))}
      <span className={styles.grow} />
      <IconButton
        size="small"
        icon="search"
        title="Find in Designs"
        onClick={() => useDesign.setState({ finding: "" })}
      />
    </div>
  );
}

export function PageTree({ book }: { book: DesignBook }) {
  const tx = useTx();
  const only = useDesign((s) => s.only);
  const finding = useDesign((s) => s.finding);
  const renaming = useDesign((s) => s.renaming);
  const toList = useDesign((s) => s.toList);
  const top = useCanvasTop();
  const fresh = useNewDesigns();
  /** The bands that were folded or unfolded by hand. */
  const [folds, setFolds] = useState<ReadonlyMap<string, boolean>>(() => new Map());
  const [picked, setPicked] = useState(NONE);
  const [searching, setSearching] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const tree = useRef<TreeHandle>(null);
  const field = useRef<HTMLInputElement>(null);
  const isFinding = finding !== null;
  const query = finding?.trim() ?? "";
  const rows = useMemo(() => {
    const isOpen = (band: ListBand) =>
      // A name is typed in its row, so that row has to be there.
      (renaming !== null && band.pages.some((p) => p.id === renaming)) ||
      (folds.get(`band:${band.key}`) ?? unfoldedAtFirst(band));
    return rowsOf(book, { query, only, isOpen });
  }, [book, query, only, folds, renaming]);
  const unfolded = useMemo(
    () => new Set(rows.flatMap((r, i) => (isBand(r) && rows[i + 1] && !isBand(rows[i + 1]!) ? [r.key] : []))),
    [rows],
  );
  // Of a search the first design is what Enter goes to, until another row is picked.
  const selected = useMemo(() => {
    const first = query && !rows.some((r) => picked.has(r.key)) ? firstFound(rows) : null;
    return first === null ? picked : new Set([first]);
  }, [rows, picked, query]);
  const chosen = useMemo(() => wantedOf(rows, picked), [rows, picked]);
  const marked = useMemo(() => markedRow(rows, top), [rows, top]);
  useEffect(() => useDesign.setState({ picked: chosen }), [chosen]);
  useEffect(() => () => useDesign.setState({ picked: null }), []);
  // The row from before a search is not what was looked for.
  if (searching !== isFinding) {
    setSearching(isFinding);
    if (isFinding) setPicked(NONE);
  }
  // The list goes along with the canvas. While it has the keyboard its cursor stays, and a search is left alone.
  useEffect(() => {
    if (marked === null || isFinding) return;
    if (picked.size < 2 && !box.current?.contains(document.activeElement)) tree.current?.reveal(marked);
    else tree.current?.scrollIntoView(marked);
  }, [marked, isFinding]); // oxlint-disable-line react-hooks/exhaustive-deps -- only when the canvas moved on
  useEffect(() => {
    if (toList) tree.current?.focus();
  }, [toList]);
  useEffect(() => {
    if (!isFinding) return;
    beginSearch();
    const el = field.current;
    el?.focus();
    // What was typed to start it stays, with the caret after it.
    el?.setSelectionRange(el.value.length, el.value.length);
  }, [isFinding]);

  const open = (node: ListRow | undefined) => {
    if (!node) return;
    if (node.type === "band" && !query && only === null && !unfolded.has(node.key))
      setFolds((now) => new Map(now).set(node.key, true));
    flyTo(placeOfRow(node), { choose: node.type !== "band" });
  };
  const pickedRow = () => rows.find((r) => selected.has(r.key));
  /** Clears the field; from an empty one it goes back to where the search began. */
  const leaveSearch = () => {
    if (finding) return useDesign.setState({ finding: "" });
    useDesign.setState({ finding: null });
    endSearch(true);
  };
  const onFieldKey = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") tree.current?.moveSelection(e.key === "ArrowDown" ? 1 : -1);
    else if (e.key === "Enter") open(pickedRow());
    else if (e.key === "Escape") leaveSearch();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  const onListKey = (e: KeyboardEvent) => {
    if ((e.target as Element).getAttribute("role") !== "tree") return;
    const typed = e.key.length === 1 && e.key !== " " && !e.metaKey && !e.ctrlKey && !e.altKey;
    const plain = !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey;
    if (typed) {
      useDesign.setState({ finding: (finding ?? "") + e.key });
      field.current?.focus();
    } else if (e.key === "Escape") {
      if (isFinding) leaveSearch();
      else if (only !== null) showOnly(only);
      else focusCanvas();
    } else if (e.key === "ArrowLeft" && plain) {
      const at = rows.findIndex((r) => r.key === tree.current?.leadKey());
      if (at < 0 || rows[at]!.type === "band") return;
      // The rows are of one level, so the tree does not know which one is over it.
      const over = rows.slice(0, at).findLast(isBand);
      if (over) tree.current?.reveal(over.key);
      // Space starts no search and opens nothing.
    } else if (!(e.key === " " && plain)) return;
    e.preventDefault();
    e.stopPropagation();
  };

  const canMove = (node: ListRow) =>
    !finding &&
    only === null &&
    (node.type === "page" ? isEditable(node.page) : isNext(node) && node.type === "band" && node.band.group !== null);
  const move = (source: ListRow, target: ListRow, position: "before" | "after") => {
    if (source.type === "band") {
      if (target.type === "band" && target.band.group)
        void placeGroup(source.band.group!.id, target.band.group.id, position);
      return;
    }
    if (source.type !== "page") return;
    const at = rows.indexOf(target);
    if (target.type === "band" && position === "before") {
      // Over the head of a group is the end of the one before it.
      const before = rows.slice(0, at).findLast(isBand);
      return void placePage(source.page.id, (before?.type === "band" ? before : target).band.group?.id ?? null, null);
    }
    if (target.type === "band") {
      const first = groupsOn(book, "next").find((g) => g.group?.id === target.band.group?.id)?.pages[0];
      return void placePage(
        source.page.id,
        target.band.group?.id ?? null,
        first?.id === source.page.id ? null : (first?.id ?? null),
      );
    }
    if (target.type !== "page") return;
    const pages = groupsOn(book, "next").find((g) => g.pages.some((p) => p.id === target.page.id))!;
    const others = pages.pages.filter((p) => p.id !== source.page.id);
    const next = position === "before" ? target.page : others[others.findIndex((p) => p.id === target.page.id) + 1];
    void placePage(source.page.id, pages.group?.id ?? null, next?.id ?? null);
  };

  const menu = (node: ListRow | null, at: Parameters<typeof showContextMenu>[0]) => {
    if (node && picked.has(node.key) && chosen) showContextMenu(at, [stepItem(severalStep(chosen))]);
    else if (node?.type === "page") showContextMenu(at, pageItems(book, node.page));
    else if (node?.type === "band" && isNext(node)) showContextMenu(at, featureItems(book, featureAt(node.band)));
    else if (!node && !finding)
      showContextMenu(at, [
        { kind: "action", action: "factory.design.newPage" },
        { kind: "action", action: "factory.design.newGroup" },
      ]);
  };

  return (
    <div ref={box} className={styles.pages} onKeyDownCapture={onListKey}>
      {finding === null ? (
        <Filter book={book} />
      ) : (
        <div className={styles.filter} role="search">
          <SearchField
            ref={field}
            className={styles.find}
            value={finding}
            placeholder={tx("Find in Designs")}
            aria-label="Find in Designs"
            onChange={(text) => useDesign.setState({ finding: text })}
            onKeyDown={onFieldKey}
          />
        </div>
      )}
      {/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- the tree has the keys */}
      <div
        className={styles.tree}
        style={{ height: Math.max(1, rows.length) * ROW + PAD }}
        onClick={(e) => {
          const target = e.target as Element;
          const row = target.closest<HTMLElement>("[data-row]");
          // With a modifier the click selects several.
          if (e.metaKey || e.ctrlKey || e.shiftKey) return;
          if (row && !target.closest("button, input, [data-tree-toggle]")) open(rows[Number(row.dataset.row)]);
        }}
      >
        <Tree
          aria-label={tx("Designs")}
          roots={rows}
          getKey={keyOf}
          getLabel={(node) => labelOf(node, tx)}
          getAriaLabel={(node) => saidOf(book, node, isAmong(node, fresh, unfolded.has(node.key)), tx)}
          getChildren={noChildren}
          isExpandable={isBand}
          // Enter flies to a band; only its chevron and the arrows fold it.
          activateExpandable
          expanded={unfolded}
          onExpandedChange={(_, node, isOpen) => setFolds((now) => new Map(now).set(node.key, isOpen))}
          selected={selected}
          onSelectionChange={(keys, lead) => {
            setPicked(keys);
            useDesign.setState({ listed: idOf(lead) });
          }}
          multiSelect
          speedSearch={false}
          onActivate={(node) => open(node)}
          onContextMenu={(node, _, e) =>
            // The menu key opens it for the row with the cursor.
            menu(node ?? (e.button === 0 ? (pickedRow() ?? null) : null), e)
          }
          rowHeight={ROW}
          indent={10}
          rowClassName={(node) =>
            clsx(
              node.type === "frame"
                ? styles.frameRow
                : (node.type === "entry" || (node.type === "page" && rows[0]?.type === "band")) && styles.pageRow,
              node.key === marked && styles.marked,
            )
          }
          reorder={{ canMove: (source, target) => canMove(source) && isNext(target), move }}
          handleRef={tree}
          focusContext="factoryDesignList"
          empty={<span className={styles.none}>{query ? tx("Nothing found") : null}</span>}
          renderNode={(node, state) => (
            <Row
              book={book}
              node={node}
              state={state}
              marked={node.key === marked}
              fresh={isAmong(node, fresh, unfolded.has(node.key))}
              renaming={renaming !== null && renaming === idOf(node)}
            />
          )}
        />
      </div>
    </div>
  );
}

type Tx = ReturnType<typeof useTx>;

/** The name of a band; its own one is the person's, and shown as it is. */
export const bandName = ({ kind, group }: ListBand, tx: Tx): string => {
  if (kind === "components") return tx("Components");
  if (kind === "assets") return tx("Assets");
  return group?.title ?? tx("Other");
};

const labelOf = (node: ListRow, tx: Tx): string => {
  if (node.type === "page") return node.page.title;
  if (node.type === "frame") return node.frame.title;
  if (node.type === "entry") return node.entry.name;
  return bandName(node.band, tx);
};

/** What is wrong with a page's file, or that it is one of two. */
export const troubleOf = (page: DesignPage, tx: Tx): string | null =>
  page.problem !== null
    ? tx("This page can't be read. Nothing on it was changed.")
    : page.copyOf !== null
      ? tx("This page was changed here and on disk. Both are kept.")
      : null;

/** Where a band stands, in words; Components and Assets only say how many they are. */
export const bandSaid = (band: ListBand, tx: Tx): string =>
  band.kind === "coming"
    ? standingOfFeature(band).text
    : band.kind === "built"
      ? tx("Built")
      : String(band.entries.length);

const saidOf = (book: DesignBook, node: ListRow, fresh: boolean, tx: Tx) => {
  const said = [labelOf(node, tx)];
  if (node.type === "page") said.push(standingIn(book, node.page).text, troubleOf(node.page, tx) ?? "");
  else if (node.type === "band") {
    const { band, found } = node;
    if (band.pages.length) said.push(designsText(found ?? band.pages.length));
    else if (found !== null) said.push(String(found));
    if (found === null || band.pages.length) said.push(bandSaid(band, tx));
  }
  if (fresh) said.push(tx("New since you looked"));
  // Without anything under way a feature stands at its number of designs.
  return [...new Set(said.filter(Boolean))].join(", ");
};

/** On what changed since the person looked at it. */
function NewDot() {
  const tx = useTx();
  const tip = tx("New since you looked");
  return <i className={styles.new} role="img" aria-label={tip} {...tooltipAttrs(tip, undefined, true)} />;
}

/** The step of a row; the list is one stop of the Tab key, and from the keyboard it is in the row's menu. */
function Step({ step, className }: { step: NextStep; className: string | undefined }) {
  return (
    <IconButton
      size="small"
      className={className}
      icon={step.icon}
      title={step.label}
      aria-disabled={step.why !== undefined || undefined}
      aria-description={step.why ?? step.tip}
      tabIndex={-1}
      onClick={(e) => pressStep(step, e.currentTarget)}
      {...tooltipAttrs(stepTip(step), undefined, true)}
    />
  );
}

function Row({
  book,
  node,
  state,
  marked,
  fresh,
  renaming,
}: {
  book: DesignBook;
  node: ListRow;
  state: TreeRowState;
  /** It is what stands at the top of the canvas. */
  marked: boolean;
  fresh: boolean;
  renaming: boolean;
}) {
  const tx = useTx();
  // The button stays while what it opened hangs on it.
  const making = useDesign((s) => node.type === "page" && !!s.making?.anchor && s.making.pages.includes(node.page.id));
  // Approve is off while something is being approved.
  useDesign((s) => s.approving);
  const label = labelOf(node, tx);
  if (renaming && !state.sticky) return <Name id={idOf(node)!} title={label} />;
  const here = marked && !state.sticky ? "location" : undefined;
  if (node.type === "band") {
    const { band, found } = node;
    const standing = band.kind === "coming" ? standingOfFeature(band) : null;
    const step = standing && found === null ? featureSteps(book, featureAt(band))[0] : undefined;
    const count = found ?? (standing ? countOf(band) : band.pages.length + band.entries.length);
    return (
      <>
        {standing ? (
          <StatusMark kind={standing.icon} label={standing.text} iconOnly size={12} tip={null} />
        ) : band.kind === "built" ? (
          <StatusMark kind="done" label={tx("Built")} iconOnly size={12} tip={null} />
        ) : (
          <Icon name={kindOf(band.kind === "components" ? "component" : "asset").icon} size={14} />
        )}
        <span
          className={clsx(styles.itemName, styles.current)}
          aria-current={here}
          {...tooltipAttrs(`${label}\n${bandSaid(band, tx)}`, undefined, true)}
        >
          {label}
        </span>
        {fresh && <NewDot />}
        <span className={styles.itemEnd}>{count}</span>
        {step && !state.sticky && <Step step={step} className={styles.stepShown} />}
      </>
    );
  }
  if (node.type !== "page")
    return (
      <>
        <Icon name={node.type === "frame" ? "mobile" : kindOf(node.entry.kind).icon} size={14} />
        <span className={styles.itemName} aria-current={here}>
          {label}
        </span>
        {node.type === "entry" && node.entry.state !== "inUse" && <EntryState entry={node.entry} />}
        {fresh && <NewDot />}
      </>
    );
  const { page } = node;
  const standing = page.standing === null ? null : standingIn(book, page);
  const trouble = troubleOf(page, tx);
  const step = rowStep(book, page);
  const different = differencesOf(page);
  return (
    <>
      {standing ? (
        <StatusMark kind={standing.icon} label={standing.text} iconOnly size={12} tip={null} />
      ) : (
        <Icon name="document" size={14} />
      )}
      <span
        className={styles.itemName}
        aria-current={here}
        {...tooltipAttrs([label, standing?.text].filter(Boolean).join("\n"), undefined, true)}
      >
        {label}
      </span>
      {fresh && <NewDot />}
      {trouble && (
        <span className={styles.trouble} {...tooltipAttrs(trouble, undefined, true)}>
          <Icon name="warning" size={14} label={trouble} />
        </span>
      )}
      {different > 0 && (
        <span className={clsx(styles.itemEnd, styles.different)}>
          <Icon name="warning" size={12} label={differencesText(different)} />
          {different}
        </span>
      )}
      {step && !state.sticky && (
        <Step step={step} className={clsx(styles.step, state.lead && styles.stepLead, making && styles.stepOpen)} />
      )}
    </>
  );
}

/** A name typed in its place: Enter keeps it, Escape leaves it as it was. */
function Name({ id, title }: { id: string; title: string }) {
  const tx = useTx();
  const [text, setText] = useState(title);
  const done = useRef(false);
  const end = (name: string | null, toList = true) => {
    if (done.current) return;
    done.current = true;
    void rename(id, name, toList);
  };
  return (
    <Input
      autoFocus
      autoSelect
      className={styles.name}
      aria-label={tx`Name of ${title}`}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onBlur={() => end(text, false)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter" && !e.nativeEvent.isComposing) end(text);
        else if (e.key === "Escape") end(null);
      }}
    />
  );
}
