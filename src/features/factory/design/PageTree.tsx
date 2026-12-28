/** The designs of a shelf in the canvas's list: by feature, each with where it stands. */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import type { DesignBook, DesignFrame, DesignGroup, DesignPage, DesignShelf } from "@/platform/ipc";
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
import { canvasControls } from "./Canvas";
import { OTHER, type Feature, type Wanted } from "./features";
import { findPages, groupsOn, isEditable, pagesOn } from "./model";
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
import {
  openFeature,
  openFrame,
  openPage,
  placeGroup,
  placePage,
  removeGroup,
  rename,
  shelfOf,
  showOnly,
  useDesign,
} from "./state";
import styles from "./Design.module.css";

type Node =
  | { type: "shelf"; key: string; shelf: DesignShelf }
  | { type: "group"; key: string; group: DesignGroup | null; pages: DesignPage[]; shelf: DesignShelf }
  | { type: "page"; key: string; page: DesignPage }
  | { type: "frame"; key: string; frame: DesignFrame };

const ROW = 26;
const PAD = 8;

const NONE: ReadonlySet<string> = new Set();
/** What the list keeps as its cursor: the id of a page or group, which is also what is renamed. */
const idOf = (node: Node | null | undefined): string | null =>
  node?.type === "page" ? node.page.id : node?.type === "group" ? (node.group?.id ?? OTHER) : null;
const featureKey = (feature: string) => `group:${feature}`;
const pageKey = (page: string) => `page:${page}`;
const featureAt = ({ group, pages }: Extract<Node, { type: "group" }>): Feature => ({
  id: group?.id ?? OTHER,
  group,
  pages,
});

/**
 * Groups and pages are rows of one level, so a page can be dragged into another group: the tree lets
 * rows change places only among the children of one parent.
 */
function rowsOf(
  book: DesignBook,
  shelf: DesignShelf,
  closed: ReadonlySet<string>,
  finding: string,
  only: Show | null,
): Node[] {
  if (finding.trim())
    return (["next", "built"] as const).flatMap((on) => {
      const found = findPages(book, finding).filter(({ page }) => page.shelf === on);
      if (!found.length) return [];
      return [
        { type: "shelf", key: `shelf:${on}`, shelf: on } satisfies Node,
        ...found.flatMap(({ page, frames }): Node[] => [
          { type: "page", key: pageKey(page.id), page },
          ...frames.map((frame): Node => ({ type: "frame", key: `frame:${frame.id}`, frame })),
        ]),
      ];
    });
  const groups = groupsOn(book, shelf);
  // Without any group there is nothing to tell apart.
  const plain = groups.length === 1 && groups[0]!.group === null;
  return groups.flatMap(({ group, pages }): Node[] => {
    const key = featureKey(group?.id ?? OTHER);
    const shown = only === null ? pages : pages.filter((p) => showOf(book, p) === only);
    if (only !== null && !shown.length) return [];
    const rows = shown.map((page): Node => ({ type: "page", key: pageKey(page.id), page }));
    if (plain) return rows;
    // What a filter found is not hidden again by a fold.
    return [{ type: "group", key, group, pages, shelf }, ...(only === null && closed.has(key) ? [] : rows)];
  });
}

/** What is selected of Coming Next when it is several rows; a feature stands for all its designs. */
function wantedOf(rows: readonly Node[], picked: ReadonlySet<string>): Wanted | null {
  const on = rows.filter((r) => picked.has(r.key));
  if (on.length < 2) return null;
  const features = on.flatMap((r) => (r.type === "group" ? [r] : []));
  const covered = new Set(features.flatMap((f) => f.pages.map((p) => p.id)));
  const wanted = {
    groups: features.flatMap((f) => f.group?.id ?? []),
    pages: [
      ...on.flatMap((r) =>
        r.type === "page" && r.page.shelf === "next" && !covered.has(r.page.id) ? [r.page.id] : [],
      ),
      ...features.flatMap((f) => (f.group ? [] : f.pages.map((p) => p.id))),
    ],
  };
  return wanted.groups.length || wanted.pages.length ? wanted : null;
}

const EMPTY: Node[] = [];
const keyOf = (node: Node) => node.key;
const noChildren = () => EMPTY;
const isGroup = (node: Node) => node.type === "group";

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
  const open: MenuItem = { label: "Open", run: () => openPage(page.id) };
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
    { label: "Open", run: () => openFeature(id) },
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

/** One chip for each kind of design there is, with how many; a press shows only those. */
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

/** `page` and `feature`: what the canvas shows; neither while it shows the whole shelf. */
export function PageTree({
  book,
  page = null,
  feature = null,
}: {
  book: DesignBook;
  page?: string | null;
  feature?: string | null;
}) {
  const tx = useTx();
  const current = page !== null ? pageKey(page) : feature !== null ? featureKey(feature) : null;
  const shelf = useDesign(shelfOf);
  const only = useDesign((s) => (shelfOf(s) === "next" ? s.only : null));
  const finding = useDesign((s) => s.finding);
  const renaming = useDesign((s) => s.renaming);
  const toList = useDesign((s) => s.toList);
  const [closed, setClosed] = useState<ReadonlySet<string>>(NONE);
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set(current ? [current] : []));
  const [shown, setShown] = useState(current);
  const tree = useRef<TreeHandle>(null);
  const field = useRef<HTMLInputElement>(null);
  const rows = useMemo(() => rowsOf(book, shelf, closed, finding ?? "", only), [book, shelf, closed, finding, only]);
  const chosen = useMemo(() => wantedOf(rows, picked), [rows, picked]);
  useEffect(() => useDesign.setState({ picked: chosen }), [chosen]);
  useEffect(() => () => useDesign.setState({ picked: null }), []);
  // A page opened elsewhere takes the cursor with it.
  if (shown !== current) {
    setShown(current);
    if (current) setPicked(new Set([current]));
  }
  useEffect(() => {
    const shown = page ?? feature;
    if (shown !== null) useDesign.setState({ listed: shown });
  }, [page, feature]);
  // The arrow keys and Shift start from the page that is open, wherever it was opened.
  useEffect(() => {
    if (current) tree.current?.reveal(current);
  }, [current]);
  useEffect(() => {
    if (toList) tree.current?.focus();
  }, [toList]);
  useEffect(() => {
    const el = field.current;
    el?.focus();
    // What was typed to start it stays, with the caret after it.
    el?.setSelectionRange(el.value.length, el.value.length);
  }, [finding === null]); // oxlint-disable-line react-hooks/exhaustive-deps -- only when the field comes

  const open = (node: Node | undefined) => {
    if (node?.type === "page") openPage(node.page.id);
    else if (node?.type === "group" && node.shelf === "next") openFeature(node.group?.id ?? OTHER);
    else if (node?.type === "frame") openFrame(node.frame.id);
  };
  const pickedRow = () => rows.find((r) => picked.has(r.key));
  const toCanvas = () => {
    useDesign.setState({ finding: null });
    canvasControls()?.focus();
  };
  const onFieldKey = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") tree.current?.moveSelection(e.key === "ArrowDown" ? 1 : -1);
    else if (e.key === "Enter") open(pickedRow()?.type === "shelf" ? rows[1] : (pickedRow() ?? rows[1]));
    else if (e.key === "Escape") {
      if (finding) useDesign.setState({ finding: "" });
      else toCanvas();
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };
  const onListKey = (e: KeyboardEvent) => {
    if ((e.target as Element).getAttribute("role") !== "tree") return;
    const typed = e.key.length === 1 && e.key !== " " && !e.metaKey && !e.ctrlKey && !e.altKey;
    const plain = !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey;
    if (typed) useDesign.setState({ finding: e.key });
    else if (e.key === "Escape") {
      if (only === null) toCanvas();
      else showOnly(only);
    } else if (e.key === "ArrowLeft" && plain) {
      const at = rows.findIndex((r) => r.key === tree.current?.leadKey());
      if (rows[at]?.type !== "page") return;
      // The rows are of one level, so the tree does not know which one is over it.
      const over = rows.slice(0, at).findLast((r) => r.type === "group");
      if (over) tree.current?.reveal(over.key);
      // Space starts no search and opens nothing.
    } else if (!(e.key === " " && plain)) return;
    e.preventDefault();
    e.stopPropagation();
  };

  const canMove = (node: Node) =>
    !finding &&
    only === null &&
    (node.type === "page" ? isEditable(node.page) : node.type === "group" && node.group !== null && shelf === "next");
  const move = (source: Node, target: Node, position: "before" | "after") => {
    if (source.type === "group") {
      if (target.type === "group" && target.group) void placeGroup(source.group!.id, target.group.id, position);
      return;
    }
    if (source.type !== "page") return;
    const at = rows.indexOf(target);
    if (target.type === "group" && position === "before") {
      // Over the head of a group is the end of the one before it.
      const before = rows.slice(0, at).findLast((r) => r.type === "group");
      return void placePage(source.page.id, (before?.type === "group" ? before : target).group?.id ?? null, null);
    }
    if (target.type === "group") {
      const first = groupsOn(book, "next").find((g) => g.group?.id === target.group?.id)?.pages[0];
      return void placePage(
        source.page.id,
        target.group?.id ?? null,
        first?.id === source.page.id ? null : (first?.id ?? null),
      );
    }
    if (target.type !== "page") return;
    const pages = groupsOn(book, "next").find((g) => g.pages.some((p) => p.id === target.page.id))!;
    const others = pages.pages.filter((p) => p.id !== source.page.id);
    const next = position === "before" ? target.page : others[others.findIndex((p) => p.id === target.page.id) + 1];
    void placePage(source.page.id, pages.group?.id ?? null, next?.id ?? null);
  };

  const menu = (node: Node | null, at: Parameters<typeof showContextMenu>[0]) => {
    if (node && picked.has(node.key) && chosen) showContextMenu(at, [stepItem(severalStep(chosen))]);
    else if (node?.type === "page") showContextMenu(at, pageItems(book, node.page));
    else if (node?.type === "group" && shelf === "next") showContextMenu(at, featureItems(book, featureAt(node)));
    else if (shelf === "next" && !finding)
      showContextMenu(at, [
        { kind: "action", action: "factory.design.newPage" },
        { kind: "action", action: "factory.design.newGroup" },
      ]);
  };

  return (
    <div className={styles.pages} onKeyDownCapture={onListKey}>
      {finding === null ? (
        shelf === "next" && <Filter book={book} />
      ) : (
        <SearchField
          ref={field}
          className={styles.find}
          value={finding}
          placeholder={tx("Pages and frames")}
          aria-label="Find in Designs"
          onChange={(text) => useDesign.setState({ finding: text })}
          onKeyDown={onFieldKey}
          onBlur={() => finding || useDesign.setState({ finding: null })}
        />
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
          getAriaLabel={(node) => saidOf(book, node, tx)}
          getChildren={noChildren}
          isExpandable={isGroup}
          // Of Coming Next a group is a feature, which opens; only its chevron folds it.
          activateExpandable={shelf === "next"}
          expanded={
            new Set(rows.filter((r) => r.type === "group" && (only !== null || !closed.has(r.key))).map((r) => r.key))
          }
          onExpandedChange={(_, node, isOpen) =>
            setClosed((now) => {
              const next = new Set(now);
              if (isOpen) next.delete(node.key);
              else next.add(node.key);
              return next;
            })
          }
          selected={picked}
          onSelectionChange={(keys, lead) => {
            setPicked(keys);
            useDesign.setState({ listed: idOf(lead) });
          }}
          multiSelect={shelf === "next"}
          speedSearch={false}
          onActivate={(node) => open(node)}
          onContextMenu={(node, _, e) =>
            // The menu key opens it for the row with the cursor.
            menu(node ?? (e.button === 0 ? (pickedRow() ?? null) : null), e)
          }
          rowHeight={ROW}
          indent={10}
          rowClassName={(node) =>
            node.type === "frame"
              ? styles.frameRow
              : node.type === "page" && rows[0]?.type !== "page"
                ? styles.pageRow
                : undefined
          }
          reorder={{ canMove: (source, target) => canMove(source) && target.type !== "frame", move }}
          handleRef={tree}
          focusContext="factoryDesignList"
          empty={<span className={styles.none}>{finding ? tx("Nothing found") : null}</span>}
          renderNode={(node, state) => (
            <Row
              book={book}
              node={node}
              state={state}
              current={node.key === current}
              renaming={renaming !== null && renaming === idOf(node)}
            />
          )}
        />
      </div>
    </div>
  );
}

type Tx = ReturnType<typeof useTx>;

const labelOf = (node: Node, tx: Tx): string => {
  if (node.type === "page") return node.page.title;
  if (node.type === "frame") return node.frame.title;
  if (node.type === "shelf") return node.shelf === "built" ? tx("Built") : tx("Coming Next");
  return node.group?.title ?? tx("Other");
};

/** What is wrong with a page's file, or that it is one of two. */
export const troubleOf = (page: DesignPage, tx: Tx): string | null =>
  page.problem !== null
    ? tx("This page can't be read. Nothing on it was changed.")
    : page.copyOf !== null
      ? tx("This page was changed here and on disk. Both are kept.")
      : null;

const saidOf = (book: DesignBook, node: Node, tx: Tx) => {
  const said = [labelOf(node, tx)];
  if (node.type === "page") said.push(standingIn(book, node.page).text, troubleOf(node.page, tx) ?? "");
  else if (node.type === "group" && node.shelf === "next")
    said.push(designsText(node.pages.length), standingOfFeature(node).text);
  // Without anything under way a feature stands at its number of designs.
  return [...new Set(said.filter(Boolean))].join(", ");
};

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
  current,
  renaming,
}: {
  book: DesignBook;
  node: Node;
  state: TreeRowState;
  current: boolean;
  renaming: boolean;
}) {
  const tx = useTx();
  // The button stays while what it opened hangs on it.
  const making = useDesign((s) => node.type === "page" && !!s.making?.anchor && s.making.pages.includes(node.page.id));
  // Approve is off while something is being approved.
  useDesign((s) => s.approving);
  const label = labelOf(node, tx);
  if (renaming && !state.sticky) return <Name id={idOf(node)!} title={label} />;
  if (node.type === "group" && node.shelf === "next") {
    const standing = standingOfFeature(node);
    const [step] = featureSteps(book, featureAt(node));
    return (
      <>
        <StatusMark kind={standing.icon} label={standing.text} iconOnly size={12} tip={null} />
        <span
          className={clsx(styles.itemName, styles.current)}
          {...tooltipAttrs(`${label}\n${standing.text}`, undefined, true)}
        >
          {label}
        </span>
        <span className={styles.itemEnd}>{countOf(node)}</span>
        {step && !state.sticky && <Step step={step} className={styles.stepShown} />}
      </>
    );
  }
  if (node.type !== "page")
    return (
      <>
        {node.type === "frame" && <Icon name="mobile" size={14} />}
        <span className={clsx(styles.itemName, node.type !== "frame" && styles.head)}>{label}</span>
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
        className={clsx(styles.itemName, current && styles.current)}
        {...tooltipAttrs([label, standing?.text].filter(Boolean).join("\n"), undefined, true)}
      >
        {label}
      </span>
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
