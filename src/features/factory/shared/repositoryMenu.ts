/** Choosing the repository of a task: the rows, the way to one the factory does not know yet, and the change itself. */
import { choosePath } from "@/platform/choosePath";
import { tx } from "@/platform/i18n";
import type { TaskCard } from "@/platform/ipc";
import type { MenuItem } from "@/ui";
import { notifications } from "@/workbench/contributions";
import { promptInput } from "@/workbench/inputDialogs";
import { factoryClient } from "../client";
import { act, onlyHere, refused, useFactory } from "../store";
import { worded } from "./hostWords";
import { nameOf, plainNames } from "./names";
import { isUnplaced, repositoriesOf, repositoryId } from "./repository";
import {
  HOME,
  type RepositoryAction,
  type RepositoryFound,
  type RepositoryId,
  type RepositorySource,
  type WithRepositories,
} from "./repositoryTypes";

export interface RepositoryItems {
  factory: WithRepositories & { title: string };
  /** The one that is chosen now, `home` for home; `null` while none is. */
  current: RepositoryId | null;
  onPick: (repository: RepositoryId) => void;
  /** One the factory may not know yet, which was looked at; nothing is added by it. */
  onAdd: (source: RepositorySource, found: RepositoryFound) => void;
}

/** Home, the others the factory knows, and the two ways to one it does not. */
export function repositoryItems({
  factory,
  current,
  onPick,
  onAdd,
}: RepositoryItems): MenuItem[] {
  const all = repositoriesOf(factory);
  const known = all.length ? all : [{ id: HOME, name: factory.title }];
  const add = async (ask: () => Promise<Looked | null>) => {
    const { projectId } = factory;
    const looked = await ask();
    // The window may show another project by now.
    if (looked && useFactory.getState().factory?.projectId === projectId)
      onAdd(looked.source, looked.found);
  };
  return [
    ...known.map(({ id, name }): MenuItem => ({
      id: `repository:${id}`,
      label: name,
      verbatim: true,
      icon: "repository",
      checked: id === current,
      run: () => {
        if (id !== current) onPick(id);
      },
    })),
    { kind: "separator" },
    { label: "By Its Address…", run: () => void add(askAddress) },
    { label: "From a Folder…", run: () => void add(askFolder) },
  ];
}

const nameIn = (id: RepositoryId): string => {
  const found = repositoriesNow().find((r) => r.id === id);
  return (
    found?.name ??
    (id === HOME ? (useFactory.getState().factory?.title ?? id) : id)
  );
};

/** Back to where the task was. Put in home, one that was in no repository could start there: it asks again. */
const wayBack = (card: TaskCard): RepositoryAction =>
  isUnplaced(card)
    ? { type: "unplaceTask", task: card.id }
    : {
        type: "setTaskRepository",
        task: card.id,
        repository: repositoryId(card),
      };

/** The task is worked on in `repository` from now on; `why` says what stands in the way there. */
export async function placeTask(
  card: TaskCard,
  repository: RepositoryId,
  why: string | null = null,
): Promise<boolean> {
  const task = card.id;
  if (repositoryId(card) === repository && !isUnplaced(card)) return true;
  if (!(await act({ type: "setTaskRepository", task, repository })))
    return false;
  notifications().notify({
    level: why ? "warning" : "info",
    title: tx`${nameOf(card)} is in ${nameIn(repository)} now.`,
    body: why ? plainNames(worded(why)) : undefined,
    userInitiated: true,
    system: false,
    actions: [
      {
        label: tx("Undo"),
        undo: true,
        run: onlyHere(() => void act(wayBack(card))),
      },
    ],
  });
  return true;
}

const wordsOf = (e: unknown) =>
  plainNames(worded(e instanceof Error ? e.message : String(e)));

type Looked = { source: RepositorySource; found: RepositoryFound };

/** Asks for the address, and stays open with the reason while nothing is found there. */
async function askAddress(): Promise<Looked | null> {
  let looked: Looked | null = null;
  const given = await promptInput({
    title: "Repository by Its Address",
    label: "Address",
    placeholder: "https://",
    okLabel: "Add",
    submit: async (value, signal) => {
      const source: RepositorySource = { type: "address", url: value.trim() };
      try {
        const found = await factoryClient().repositoryLook(signal, source);
        looked = { source, found };
        return null;
      } catch (e) {
        return wordsOf(e);
      }
    },
  });
  return given === null ? null : looked;
}

async function askFolder(): Promise<Looked | null> {
  const path = await choosePath({
    directory: true,
    title: tx("Repository from a Folder"),
  });
  if (path === null) return null;
  const source: RepositorySource = { type: "folder", path };
  try {
    return {
      source,
      found: await factoryClient().repositoryLook(
        new AbortController().signal,
        source,
      ),
    };
  } catch (e) {
    refused("The repository could not be read", e);
    return null;
  }
}

function repositoriesNow() {
  const { factory } = useFactory.getState();
  return factory ? repositoriesOf(factory) : [];
}
const idsNow = () => repositoriesNow().map((r) => r.id);

/** Adds what was looked at; one the factory knows already is that one. `null` when it was not taken. */
export async function addRepository(
  source: RepositorySource,
  found: RepositoryFound,
): Promise<RepositoryId | null> {
  if (found.known !== null) return found.known;
  const before = new Set(idsNow());
  const receipt = await act({
    type: "addRepository",
    source,
    name: found.name || null,
  });
  if (!receipt) return null;
  const after = idsNow();
  return (
    after.find((id) => id === receipt.made) ??
    after.find((id) => id !== HOME && !before.has(id)) ??
    null
  );
}

/** Adds a repository and gives it the task. */
export async function placeInNew(
  card: TaskCard,
  source: RepositorySource,
  found: RepositoryFound,
): Promise<boolean> {
  const id = await addRepository(source, found);
  return id !== null && placeTask(card, id, found.landing);
}
