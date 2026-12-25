/** The list of File › Open Recent: every project but the open one, with its field. */
import { useMemo } from "react";
import clsx from "clsx";
import { tx } from "@/platform/i18n";
import { ProjectField, ProjectRows } from "./ProjectRows";
import { openRecent, useRecent } from "./recent";
import styles from "./rows.module.css";
import { useProjectList } from "./useProjectList";

export function RecentList({
  exclude,
  onOpened,
  className,
}: {
  /** The current project. */
  exclude?: string | null;
  onOpened?: () => void;
  className?: string;
}) {
  const all = useRecent((s) => s.projects);
  const groups = useRecent((s) => s.groups);
  const projects = useMemo(() => (exclude ? all.filter((p) => p.path !== exclude) : all), [all, exclude]);
  const list = useProjectList({
    projects,
    groups,
    exclude,
    projectsOnly: true,
    onOpen: (entry, override) => void openRecent(entry.m.project, override).then((ok) => ok && onOpened?.()),
    onDone: onOpened,
  });
  return (
    <div className={clsx(styles.recentList, className)}>
      <ProjectField list={list} projectsOnly autoFocus />
      <ProjectRows
        list={list}
        layout="card"
        label={tx("Recent projects")}
        empty={<div className={styles.none}>{tx("No recent projects")}</div>}
      />
    </div>
  );
}
