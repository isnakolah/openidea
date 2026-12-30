/** The rows of a {@link ProjectList}, and its field. `line`: one line a row, for beside the front page. */
import { useEffect, useRef, type MouseEvent, type ReactNode, type Ref } from "react";
import clsx from "clsx";
import { stageLabel } from "@/features/remote-dev/model";
import { tx, useTx } from "@/platform/i18n";
import { useRemoteProgress } from "@/platform/remote";
import { HighlightedText, Icon, IconButton, pointerRests, SearchField, showContextMenu, Spinner, T } from "@/ui";
import { RemoteKindTag } from "@/workbench/ProjectBadge";
import { FactoryStatus } from "./FactoryStatus";
import { ProjectBadge, unavailableTitle } from "./projectMenu";
import { useRecent } from "./recent";
import type { Entry, GroupEntry, ProjectEntry, Section } from "./rows";
import styles from "./rows.module.css";
import type { ProjectList } from "./useProjectList";

export type RowLayout = "line" | "card";

export function ProjectField({
  list,
  autoFocus,
  projectsOnly,
  className,
  ref,
}: {
  list: ProjectList;
  autoFocus?: boolean;
  projectsOnly?: boolean;
  className?: string;
  ref?: Ref<HTMLInputElement>;
}) {
  return (
    <SearchField
      ref={ref}
      value={list.query}
      onChange={list.setQuery}
      placeholder={projectsOnly ? "Search projects" : "Find, paste a URL, or say what to build"}
      aria-label={projectsOnly ? "Search recent projects" : "Find a project, paste a URL, or say what to build"}
      aria-controls={`${list.id}-list`}
      aria-activedescendant={list.current ? list.optionId(list.current) : undefined}
      autoFocus={autoFocus}
      data-autofocus={autoFocus || undefined}
      onKeyDown={list.onKeyDown}
      className={clsx(styles.field, className)}
    />
  );
}

export function ProjectRows({
  list,
  layout,
  label,
  clickSelects,
  hoverSelects,
  focusable,
  trailing,
  empty,
  className,
}: {
  list: ProjectList;
  layout: RowLayout;
  label: string;
  /** A click highlights and a double click opens; one with a modifier key opens at once. */
  clickSelects?: boolean;
  hoverSelects?: boolean;
  /** The list takes the focus when the field should not (a phone's keyboard would cover it). */
  focusable?: boolean;
  /** At the end of a project's row. */
  trailing?: (entry: ProjectEntry) => ReactNode;
  /** Shown when nothing is listed and nothing is typed. */
  empty?: ReactNode;
  className?: string;
}) {
  const txNow = useTx();
  const box = useRef<HTMLDivElement>(null);
  const current = list.current?.key;
  useEffect(() => {
    box.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: "nearest" });
  }, [current]);

  const row = (entry: Entry) => (
    <div
      key={entry.key}
      id={list.optionId(entry)}
      role="option"
      aria-selected={entry.key === current}
      aria-expanded={entry.kind === "group" ? entry.group.expanded : undefined}
      title={entry.kind === "project" ? rowTitle(entry) : undefined}
      className={clsx(
        styles.row,
        styles[entry.kind],
        layout === "card" && styles.card,
        entry.kind === "project" && entry.nested && styles.nested,
        entry.key === current && styles.selected,
      )}
      onMouseDown={(e) => e.button === 0 && e.preventDefault()}
      onMouseMove={(ev) => hoverSelects && entry.key !== current && !pointerRests(ev) && list.select(entry)}
      onClick={(e) => {
        list.select(entry);
        const plain = !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey;
        if (!(clickSelects && plain && entry.kind !== "group")) list.activate(entry, e);
      }}
      onDoubleClick={(e) => clickSelects && entry.kind !== "group" && list.activate(entry, e)}
      onContextMenu={(e) => {
        e.preventDefault();
        list.select(entry);
        const items = list.menu(entry);
        if (items.length) showContextMenu(e, items);
      }}
    >
      {entry.kind === "offer" ? (
        <OfferRow entry={entry} />
      ) : entry.kind === "group" ? (
        <GroupRow entry={entry} list={list} />
      ) : (
        <ProjectRow entry={entry} layout={layout} list={list} trailing={trailing?.(entry)} />
      )}
    </div>
  );

  return (
    <div
      ref={box}
      id={`${list.id}-list`}
      role="listbox"
      aria-label={label}
      tabIndex={focusable ? 0 : -1}
      data-autofocus={focusable || undefined}
      onKeyDown={list.onKeyDown}
      className={clsx(styles.list, className)}
    >
      {list.sections.map((section) => (
        <SectionRows key={section.id} section={section} id={`${list.id}-${section.id}`}>
          {section.entries.map(row)}
        </SectionRows>
      ))}
      {list.sections.length === 0 &&
        (list.query.trim()
          ? !list.looking && (
              <div className={styles.none} role="status">
                {list.typed.kind === "path" ? txNow("There is no file or folder here.") : txNow("Nothing matches")}
              </div>
            )
          : empty)}
    </div>
  );
}

function SectionRows({ section, id, children }: { section: Section; id: string; children: ReactNode }) {
  if (section.id === "offers") return <>{children}</>;
  return (
    <div role="group" aria-labelledby={id} className={styles.section}>
      <div id={id} className={styles.header}>
        {section.id === "factory" && <Icon name="hot-reload" size={12} />}
        {section.id === "factory" ? <T>In the factory</T> : <T>Other projects</T>}
      </div>
      {children}
    </div>
  );
}

function OfferRow({ entry }: { entry: Extract<Entry, { kind: "offer" }> }) {
  const { icon, title, detail } = entry.offer;
  return (
    <>
      <Icon name={icon} size={16} className={styles.offerIcon} />
      <span className={styles.text}>
        <span className={styles.name}>{title}</span>
        <span className={styles.meta}>{detail}</span>
      </span>
    </>
  );
}

/** Opens the row's menu at the button, and keeps the click from the row. */
function MoreButton({ list, entry, title }: { list: ProjectList; entry: Entry; title: string }) {
  return (
    <IconButton
      icon="more"
      title={title}
      aria-haspopup="menu"
      size="small"
      className={styles.action}
      tabIndex={-1}
      onDoubleClick={(e) => e.stopPropagation()}
      onClick={(e: MouseEvent<HTMLButtonElement>) => {
        e.stopPropagation();
        list.select(entry);
        const r = e.currentTarget.getBoundingClientRect();
        showContextMenu({ x: r.left, y: r.bottom + 2 }, list.menu(entry));
      }}
    />
  );
}

function GroupRow({ entry, list }: { entry: GroupEntry; list: ProjectList }) {
  return (
    <>
      <Icon name={entry.group.expanded ? "chevron-down" : "chevron-right"} size={14} />
      <Icon name="folder" size={14} />
      <span className={styles.groupName}>{entry.group.name}</span>
      <span className={styles.count}>{entry.count}</span>
      <MoreButton list={list} entry={entry} title="Group actions" />
    </>
  );
}

function rowTitle({ m }: ProjectEntry): string {
  return unavailableTitle(m.project) ?? (m.remote ? `${m.remote.kindLabel}: ${m.displayPath}` : m.project.path);
}

function ProjectRow({
  entry,
  layout,
  list,
  trailing,
}: {
  entry: ProjectEntry;
  layout: RowLayout;
  list: ProjectList;
  trailing?: ReactNode;
}) {
  const { m, factory } = entry;
  const opening = useRecent((s) => s.opening === m.project.path);
  // Two projects of one name are told apart by where they are.
  const twin = useRecent((s) => s.projects.filter((p) => p.name === m.project.name).length > 1);
  const progress = useRemoteProgress((s) => (opening ? s.progress : null));
  const stage =
    progress &&
    tx(stageLabel(progress.stage)) + (progress.fraction == null ? "" : ` ${Math.round(progress.fraction * 100)}%`);
  const card = layout === "card";
  const place = stage ? (
    <span className={styles.meta} role="status">
      {stage}
    </span>
  ) : (
    <HighlightedText className={styles.meta} text={m.displayPath} indices={m.pathMatch} />
  );
  return (
    <>
      <ProjectBadge
        name={m.project.name}
        path={m.project.path}
        className={styles.badge}
        missing={!!m.project.missing}
      />
      <span className={clsx(styles.text, !card && styles.oneLine)}>
        <span className={styles.top}>
          <HighlightedText
            className={clsx(styles.name, m.project.missing && styles.unavailable)}
            text={m.project.name}
            indices={m.nameMatch}
          />
          {m.remote && <RemoteKindTag kind={m.remote.kind} label={m.remote.kindLabel} />}
          {entry.open && (
            <span className={styles.openNow}>
              <T>open now</T>
            </span>
          )}
        </span>
        {card ? (
          <span className={styles.where}>
            {place}
            {m.project.branch && (
              <span className={styles.branch}>
                <Icon name="branch" size={12} />
                <span>{m.project.branch}</span>
              </span>
            )}
          </span>
        ) : (
          (stage || twin || m.pathMatch) && place
        )}
      </span>
      {m.project.missing ? (
        <span className={styles.status}>
          <Icon name="warning" size={12} />
          <span className={styles.statusText}>
            <T>Folder missing</T>
          </span>
        </span>
      ) : (
        factory && <FactoryStatus factory={factory} />
      )}
      {opening ? <Spinner size={14} /> : card && (trailing ?? <CardActions entry={entry} list={list} />)}
    </>
  );
}

function CardActions({ entry, list }: { entry: ProjectEntry; list: ProjectList }) {
  return (
    <span className={styles.actions}>
      {!entry.open && !entry.m.project.missing && (
        <IconButton
          icon="external-link"
          title="Open in New Window"
          size="small"
          className={styles.action}
          tabIndex={-1}
          onClick={(e) => {
            e.stopPropagation();
            list.activate(entry, { shiftKey: true, ctrlKey: false, metaKey: false, altKey: false });
          }}
        />
      )}
      <MoreButton list={list} entry={entry} title="Project actions" />
    </span>
  );
}
