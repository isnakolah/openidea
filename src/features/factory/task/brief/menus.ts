/** The menus of a brief: another word for a repository, whose something is, and one more repository. */
import { tx } from "@/platform/i18n";
import type { FactorySnapshot } from "@/platform/ipc";
import type { MenuItem } from "@/ui";
import { menuAt } from "../../manage/repositories/ask";
import { listed, useKnownNetwork } from "../../manage/repositories/model";
import { openSection } from "../../manage/state";
import { repositoriesOf } from "../../shared/repository";
import { addRepository, repositoryItems } from "../../shared/repositoryMenu";
import type { RepositoryId } from "../../shared/repositoryTypes";
import { changeBrief } from "./act";
import type { BriefChange, BriefRow, Verdict } from "./types";
import { VERDICT_WORDS } from "./words";

/** What can be said of a repository; the other two words are what could not be found out. */
const SAYS: readonly Verdict[] = ["changes", "affected", "reuse", "notAffected"];

/** `then` runs after a change that was taken, with its row or its button gone. */
export type Changed = () => void;

export function rowMenu(at: HTMLElement, task: number, row: BriefRow, then: Changed): void {
  const { repository, name, verdict } = row;
  const change = (to: BriefChange) => void changeBrief(task, repository, to).then((done) => done && then());
  const say = (to: Verdict): MenuItem => ({
    label: VERDICT_WORDS[to],
    checked: verdict === to,
    run: () => {
      if (verdict !== to) change({ type: "verdict", verdict: to });
    },
  });
  const known = verdict !== "noOwner";
  menuAt(
    at,
    tx`In ${name}`,
    [
      ...(known ? [...SAYS.map(say), { kind: "separator" as const }] : []),
      ...(known ? [{ label: tx`Open ${name}`, verbatim: true, run: () => void openSection("repos", repository) }] : []),
      { label: "Take It Out of the Brief", run: () => change({ type: "takeOut" }) },
    ],
    true,
  );
}

/** Every repository somebody could mean, without those in `not`, and the ways to one that is not known yet. */
function repositoryRows(
  factory: FactorySnapshot,
  not: ReadonlySet<RepositoryId>,
  pick: (id: RepositoryId) => void,
): MenuItem[] {
  const names = new Map(repositoriesOf(factory).map((r) => [r.id, r.name]));
  const { network } = useKnownNetwork.getState();
  for (const { id, name } of network ? listed(network) : []) if (!names.has(id)) names.set(id, name);
  const known = [...names].filter(([id]) => !not.has(id));
  // Its last two rows ask for an address or a folder.
  const others = repositoryItems({
    factory,
    current: null,
    onPick: () => {},
    onAdd: (source, found) => void addRepository(source, found).then((id) => id !== null && pick(id)),
  }).slice(-2);
  return [
    ...known.map(([id, name]): MenuItem => ({
      label: name,
      verbatim: true,
      icon: "repository",
      run: () => pick(id),
    })),
    ...(known.length > 0 ? [{ kind: "separator" as const }] : []),
    ...others,
  ];
}

export function ownerMenu(at: HTMLElement, factory: FactorySnapshot, task: number, row: BriefRow, then: Changed): void {
  const change = (to: BriefChange) => void changeBrief(task, row.repository, to).then((done) => done && then());
  menuAt(
    at,
    tx`Whose is ${row.name}?`,
    [
      ...repositoryRows(factory, new Set(), (repository) => change({ type: "owner", repository })),
      { kind: "separator" },
      { label: "Nobody. It Is Not Used", run: () => change({ type: "nobody" }) },
    ],
    true,
  );
}

export function addMenu(
  at: HTMLElement,
  factory: FactorySnapshot,
  task: number,
  rows: readonly BriefRow[],
  then: Changed,
): void {
  const add = (id: RepositoryId) => void changeBrief(task, id, { type: "add" }).then((done) => done && then());
  menuAt(at, tx("Add a Repository"), repositoryRows(factory, new Set(rows.map((r) => r.repository)), add), true);
}
