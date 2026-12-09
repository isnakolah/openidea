/** Pull request tab titles: `PR 8768`, then `PR 8768 · <title>` once the tab has read it. */
import { tx } from "@/platform/i18n";
import { notifyTabTitlesChanged, type EditorInput } from "@/workbench/contributions";
import { prIdOfInput } from "./model";

const titles = new Map<number, string>();

export function prTabTitle(input: EditorInput): string {
  const id = prIdOfInput(input);
  if (id === null) return tx("Pull Request");
  const title = titles.get(id);
  return title ? `${tx`PR ${id}`} · ${title}` : tx`PR ${id}`;
}

export function setPrTitle(id: number, title: string) {
  if (titles.get(id) === title) return;
  titles.set(id, title);
  notifyTabTitlesChanged();
}
