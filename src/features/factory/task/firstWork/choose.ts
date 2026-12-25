/** Choosing the repository of a task by hand, while nobody has begun it. */
import { choosePath } from "@/platform/choosePath";
import { tx } from "@/platform/i18n";
import type { FactorySnapshot, TaskCard } from "@/platform/ipc";
import { showContextMenu } from "@/ui";
import { notifications } from "@/workbench/contributions";
import { factoryClient } from "../../client";
import { isUnplaced, repositoryId } from "../../shared/repository";
import {
  placeInNew,
  placeTask,
  repositoryItems,
} from "../../shared/repositoryMenu";
import {
  type RepositorySource,
  type RepositorySummary,
} from "../../shared/repositoryTypes";
import { act, refused } from "../../store";

/** The menu of the repositories under `button`. */
export function chooseFor(
  card: TaskCard,
  factory: FactorySnapshot,
  button: HTMLElement,
): void {
  const { left, bottom } = button.getBoundingClientRect();
  showContextMenu(
    { clientX: left, clientY: bottom + 2 },
    repositoryItems({
      factory,
      current: isUnplaced(card) ? null : repositoryId(card),
      onPick: (repository) => void placeTask(card, repository),
      onAdd: (source, found) => void placeInNew(card, source, found),
    }),
  );
}

/** The person's own folder of `repository`, in place of a clone. */
export async function takeFolder({
  id,
  name,
}: Pick<RepositorySummary, "id" | "name">): Promise<void> {
  const title = tx`That is not a folder of ${name}`;
  const path = await choosePath({
    directory: true,
    title: tx`Your Folder of ${name}`,
  });
  if (path === null) return;
  const source: RepositorySource = { type: "folder", path };
  try {
    const found = await factoryClient().repositoryLook(
      new AbortController().signal,
      source,
    );
    if (found.known !== id) {
      notifications().notify({
        level: "warning",
        title,
        body: path,
        userInitiated: true,
        system: false,
      });
      return;
    }
  } catch (e) {
    refused(title, e);
    return;
  }
  await act({ type: "addRepository", source, name: null });
}
