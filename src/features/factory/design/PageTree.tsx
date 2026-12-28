/** The pages of a shelf in the canvas's list: by group, each with where it stands. */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import type { DesignBook, DesignFrame, DesignGroup, DesignPage, DesignShelf } from "@/platform/ipc";
import {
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
import { approveAll, canApproveAny, waiting } from "./approve";
import { canvasControls } from "./Canvas";
import { findPages, groupsOn, isEditable } from "./model";
import { approvingNow, nextSteps, pressStep, standingOf, stepTip } from "./standing";
import {
  onlyToRead,
  openFrame,
  openPage,
  placeGroup,
  placePage,
  removeGroup,
  rename,
  shelfOf,
  useDesign,
} from "./state";
import styles from "./Design.module.css";

type Node =
  | { type: "shelf"; key: string; shelf: DesignShelf }
  | { type: "group"; key: string; group: DesignGroup | null; count: number }
  | { type: "page"; key: string; page: DesignPage }
  | { type: "frame"; key: string; frame: DesignFrame };

const ROW = 26;
const PAD = 8;

const NONE: ReadonlySet<string> = new Set();
/** What the list keeps as its cursor: the id of a page or group, which is also what is renamed. */
const idOf = (node: Node | null | undefined): string | null =>
  node?.type === "page" ? node.page.id : node?.type === "group" ? (node.group?.id ?? null) : null;
const groupKey = (group: DesignGroup | null) => `group:${group?.id ?? ""}`;
const pageKey = (page: string) => `page:${page}`;

/**
 * Groups and pages are rows of one level, so a page can be dragged into another group: the tree lets
 * rows change places only among the children of one parent.
 */
function rowsOf(book: DesignBook, shelf: DesignShelf, closed: ReadonlySet<string>, finding: string): Node[] {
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
    const key = groupKey(group);
    const rows = pages.map((page): Node => ({ type: "page", key: pageKey(page.id), page }));
    if (plain) return rows;
    return [{ type: "group", key, group, count: pages.length }, ...(closed.has(key) ? [] : rows)];
  });
}

/** The pages of Coming Next that are selected; a group that is selected with others stands for its pages. */
function pagesOf(book: DesignBook, rows: readonly Node[], picked: ReadonlySet<string>): DesignPage[] {
  if (picked.size < 2) return [];
  const on = rows.filter((r) => picked.has(r.key));
  const ids = new Set(on.map((r) => (r.type === "page" ? r.page.id : null)));
  const groups = new Set(on.flatMap((r) => (r.type === "group" ? [r.group?.id ?? null] : [])));
  return groupsOn(book, "next").flatMap(({ group, pages }) =>
    pages.filter((p) => ids.has(p.id) || groups.has(group?.id ?? null)),
  );
}

const EMPTY: Node[] = [];
const keyOf = (node: Node) => node.key;
const noChildren = () => EMPTY;
const isGroup = (node: Node) => node.type === "group";

export function pageItems(book: DesignBook, page: DesignPage): MenuItem[] {
  const arg = { page: page.id };
  const action = (name: string): MenuItem => ({ kind: "action", action: `factory.design.${name}`, arg, icon: null });
  const open: MenuItem = { label: "Open", run: () => openPage(page.id) };
  if (page.shelf === "built") return [open, action("copyToNext"), action("copyName")];
  const groups = groupsOn(book, "next");
  return [
    open,
    ...nextSteps(book, page).map((step): MenuItem => ({
      label: step.label,
      disabled: step.why !== undefined,
      why: step.why,
      hint: step.tip,
      run: () => step.run(null, true),
    })),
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

const approveItem = (book: DesignBook, pages: readonly DesignPage[], label: string, none: string): MenuItem => {
  const any = canApproveAny(book, pages);
  return {
    label,
    disabled: !any,
    why: any ? undefined : (onlyToRead() ?? (useDesign.getState().approving ? approvingNow() : none)),
    run: () =>
      void approveAll(
        pages.map((p) => p.id),
        true,
      ),
  };
};

/** What can be done with several rows at once. */
const severalItems = (book: DesignBook, pages: readonly DesignPage[]): MenuItem[] => [
  approveItem(book, pages, "Approve", "None of the selected designs can be approved yet."),
];

const approveGroup = (book: DesignBook, group: DesignGroup | null): MenuItem =>
  approveItem(
    book,
    waiting(groupsOn(book, "next").find((g) => g.group?.id === group?.id)?.pages ?? []),
    "Approve All in Group",
    "No design of this group can be approved yet.",
  );

const groupItems = (book: DesignBook, group: DesignGroup, count: number): MenuItem[] => [
  approveGroup(book, group),
  { kind: "separator" },
  {
    label: "Rename…",
    shortcutAction: "factory.design.renamePage",
    run: () => useDesign.setState({ renaming: group.id }),
  },
  {
    label: "Remove Group",
    disabled: count > 0,
    why: count > 0 ? "Move its pages to another group first." : undefined,
    run: () => void removeGroup(group.id),
  },
];

export function PageTree({ book, current }: { book: DesignBook; current: string | null }) {
  const tx = useTx();
  const shelf = useDesign(shelfOf);
  const finding = useDesign((s) => s.finding);
  const renaming = useDesign((s) => s.renaming);
  const toList = useDesign((s) => s.toList);
  const [closed, setClosed] = useState<ReadonlySet<string>>(NONE);
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set(current ? [pageKey(current)] : []));
  const [shown, setShown] = useState(current);
  const tree = useRef<TreeHandle>(null);
  const field = useRef<HTMLInputElement>(null);
  const rows = useMemo(() => rowsOf(book, shelf, closed, finding ?? ""), [book, shelf, closed, finding]);
  const chosen = useMemo(() => pagesOf(book, rows, picked), [book, rows, picked]);
  useEffect(() => useDesign.setState({ picked: chosen.map((p) => p.id) }), [chosen]);
  // A page opened elsewhere takes the cursor with it.
  if (shown !== current) {
    setShown(current);
    if (current) setPicked(new Set([pageKey(current)]));
  }
  useEffect(() => {
    if (current) useDesign.setState({ listed: current });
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
    if (typed) useDesign.setState({ finding: e.key });
    else if (e.key === "Escape") toCanvas();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const canMove = (node: Node) =>
    !finding &&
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
    if (node && picked.has(node.key) && chosen.length > 1) showContextMenu(at, severalItems(book, chosen));
    else if (node?.type === "page") showContextMenu(at, pageItems(book, node.page));
    else if (node?.type === "group" && shelf === "next")
      showContextMenu(at, node.group ? groupItems(book, node.group, node.count) : [approveGroup(book, null)]);
    else if (shelf === "next" && !finding)
      showContextMenu(at, [
        { kind: "action", action: "factory.design.newPage" },
        { kind: "action", action: "factory.design.newGroup" },
      ]);
  };

  return (
    <div className={styles.pages} onKeyDownCapture={onListKey}>
      {finding !== null && (
        <SearchField
          ref={field}
          className={styles.find}
          value={finding}
          placeholder={tx("Pages and frames")}
          aria-label="Find in Pages"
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
          if (row && !target.closest("button, input")) open(rows[Number(row.dataset.row)]);
        }}
      >
        <Tree
          aria-label={tx("Pages")}
          roots={rows}
          getKey={keyOf}
          getLabel={(node) => labelOf(node, tx)}
          getAriaLabel={(node) => saidOf(node, tx)}
          getChildren={noChildren}
          isExpandable={isGroup}
          expanded={new Set(rows.filter((r) => r.type === "group" && !closed.has(r.key)).map((r) => r.key))}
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
              current={node.type === "page" && node.page.id === current}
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

const saidOf = (node: Node, tx: Tx) =>
  [labelOf(node, tx), ...(node.type === "page" ? [standingOf(node.page).text, troubleOf(node.page, tx)] : [])]
    .filter(Boolean)
    .join(", ");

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
  const making = useDesign((s) => node.type === "page" && s.making?.page === node.page.id);
  // Approve is off while several are being approved.
  useDesign((s) => s.approving);
  const label = labelOf(node, tx);
  if (renaming && !state.sticky) return <Name id={idOf(node)!} title={label} />;
  if (node.type !== "page")
    return (
      <>
        {node.type === "frame" && <Icon name="mobile" size={14} />}
        <span className={clsx(styles.itemName, node.type !== "frame" && styles.head)}>{label}</span>
      </>
    );
  const { page } = node;
  const standing = page.standing === null ? null : standingOf(page);
  const trouble = troubleOf(page, tx);
  const [step] = nextSteps(book, page);
  return (
    <>
      <Icon name="document" size={14} />
      <span className={clsx(styles.itemName, current && styles.current)} {...tooltipAttrs(label, undefined, true)}>
        {label}
      </span>
      {trouble && (
        <span className={styles.trouble} {...tooltipAttrs(trouble, undefined, true)}>
          <Icon name="warning" size={14} label={trouble} />
        </span>
      )}
      {standing && (
        <span className={styles.standing} {...tooltipAttrs(standing.text, undefined, true)}>
          <StatusMark kind={standing.icon} label={standing.text} look="quiet" size={12} tip={null} />
        </span>
      )}
      {step && !state.sticky && (
        <IconButton
          size="small"
          className={clsx(styles.step, state.lead && styles.stepLead, making && styles.stepOpen)}
          icon={step.icon}
          title={step.label}
          aria-disabled={step.why !== undefined || undefined}
          aria-description={step.why ?? step.tip}
          // The list is one stop of the Tab key; from the keyboard it is in the row's menu.
          tabIndex={-1}
          onClick={(e) => pressStep(step, e.currentTarget)}
          {...tooltipAttrs(stepTip(step), undefined, true)}
        />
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
