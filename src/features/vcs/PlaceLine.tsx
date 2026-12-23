/** Which folder Git works in, where that is not the project: "In orders.worktrees/CRT-733". */
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import { samePath } from "@/platform/project";
import { useWorkPlace, useWorkPlaces } from "@/workbench/contributions";
import { placeFolder } from "@/workbench/PlaceItem";
import { shownPlace } from "./activeRepository";
import { repoName, useVcs } from "./store";
import styles from "./PlaceLine.module.css";

export interface Folder {
  root: string;
  name: string;
}

/** The folder to name for work in `repo` (left out: in the place that is shown); `null` in the project, as always. */
export function folderOf(repo?: string | null): Folder | null {
  const shown = shownPlace();
  if (!shown || shown.isProject) return null;
  if (repo && !samePath(repo, useVcs.getState().place?.repo ?? shown.root)) return { root: repo, name: repoName(repo) };
  return { root: shown.root, name: placeFolder(shown) };
}

export function PlaceLine({ at, note, className }: { at: Folder; note?: string | null; className?: string }) {
  const tx = useTx();
  const { name: folder, root } = at;
  return (
    <div className={clsx(styles.line, className)} data-git-place="">
      <div className={styles.folder} title={root}>
        {tx`In ${folder}`}
      </div>
      {note && (
        <div role="status" className={styles.note}>
          {note}
        </div>
      )}
    </div>
  );
}

/** The line at the top of a tool window; it says too why Git can't work there. */
export function ShownPlaceLine() {
  const factory = useWorkPlaces((s) => s.factory);
  const place = useWorkPlace();
  const refused = useVcs((s) => s.place?.refused ?? null);
  if (!factory || !place || place.isProject) return null;
  return <PlaceLine at={{ root: place.root, name: placeFolder(place) }} note={refused} className={styles.window} />;
}
