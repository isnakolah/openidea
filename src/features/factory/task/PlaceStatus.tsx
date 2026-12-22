/** In the status bar while a task's tab is in front: the folder its work is in, where a file has its path. */
import { useTx } from "@/platform/i18n";
import { basename, useProject } from "@/platform/project";
import { Icon, tooltipAttrs } from "@/ui";
import { useFactory } from "../store";
import { usePlace } from "./open";
import styles from "./PlaceStatus.module.css";

export function PlaceStatus() {
  const tx = useTx();
  const front = usePlace((s) => s.front);
  const project = useProject((s) => s.project?.root);
  const workspace = useFactory((s) => (front === null ? undefined : s.details.get(front)?.workspace));
  if (!project || workspace?.state !== "ready" || !workspace.path) return null;
  const { path } = workspace;
  const parts = path.split(/[\\/]/).filter(Boolean).slice(-2);
  const crumbs = basename(project) === parts.at(-1) ? parts : [basename(project), ...parts];
  return (
    <span className={styles.place} {...tooltipAttrs(tx`The files of #${front}: ${path}`, undefined, true)}>
      {crumbs.map((name, i) => (
        <span key={crumbs.slice(0, i + 1).join("/")}>
          {i > 0 && <Icon name="chevron-right" size={12} />}
          {name}
        </span>
      ))}
    </span>
  );
}
