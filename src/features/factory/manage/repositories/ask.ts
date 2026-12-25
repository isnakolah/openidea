/** What the person asks of the factory's knowledge of repositories, and the menus that lead there. */
import { executeAction } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { copyText, showContextMenu, type MenuItem } from "@/ui";
import { pickItems, promptInput } from "@/workbench/inputDialogs";
import { factoryClient } from "../../client";
import { writeToLead } from "../../place/Conversation";
import {
  type NetworkAction,
  type NetworkRepository,
  type Owner,
  type RepositoryLink,
} from "../../shared/networkTypes";
import { addRepository, repositoryItems } from "../../shared/repositoryMenu";
import {
  HOME,
  type RepositoryAction,
  type RepositoryId,
} from "../../shared/repositoryTypes";
import { act, onlyHere, refused, useFactory } from "../../store";
import { tell } from "../records";
import { openSection } from "../state";
import {
  beyond,
  homeOf,
  leftOut,
  listed,
  readNetwork,
  summaryOf,
  useKnownNetwork,
} from "./model";

/** Where the sign-in of Azure DevOps is. */
const SIGN_IN = "vcs.azureDevOps";

/** Asks for a change of what is known and reads it again; `false` when it was refused, which is shown. */
export async function ask(action: NetworkAction): Promise<boolean> {
  const receipt = await act(action);
  if (receipt) await readNetwork();
  return receipt !== null;
}

const askWork = async (action: RepositoryAction): Promise<boolean> =>
  (await act(action)) !== null;

const networkNow = () => useKnownNetwork.getState().network;
export const homeName = (): string => {
  const { factory } = useFactory.getState();
  const network = networkNow();
  return (network && homeOf(network)?.name) || factory?.title || "";
};
const undoWith = (action: NetworkAction) => onlyHere(() => void ask(action));

export const readNow = (ids: RepositoryId[], anew = false) =>
  ask({ type: "readRepositories", ids, anew });

/** The Lead's window with the Architect addressed, about `name` when there is one. */
export const askArchitect = (name?: string) =>
  writeToLead(null, name ? `@Architect ${name}: ` : "@Architect ");

// ---------------------------------------------------------------------------
// Correcting it

export async function sayWhatItIs({
  id,
  name,
  what,
}: NetworkRepository): Promise<void> {
  const text = await promptInput({
    title: tx`What Is ${name}?`,
    label: "In one sentence. It is kept as yours.",
    initial: what ?? "",
    okLabel: "Save",
  });
  if (text === null || text === what) return;
  await ask({
    type: "correctRepository",
    repository: id,
    what: text,
    owner: null,
  });
}

export async function sayOwner({
  id,
  name,
  owner,
}: NetworkRepository): Promise<void> {
  const text = await promptInput({
    title: tx`Who Owns ${name}?`,
    label: "A person or a team",
    initial: owner?.name ?? "",
    okLabel: "Save",
  });
  if (text === null || text === owner?.name) return;
  const known = networkNow()?.repositories.find(
    (r) => r.owner?.name === text,
  )?.owner;
  const said: Owner = known ?? { name: text, person: true };
  await ask({
    type: "correctRepository",
    repository: id,
    what: null,
    owner: said,
  });
}

export async function leaveOut({ id, name }: NetworkRepository): Promise<void> {
  if (!(await ask({ type: "leaveOut", repository: id }))) return;
  tell(
    tx`${name} is out of the list. It does not come back by itself.`,
    undoWith({ type: "takeIn", repository: id }),
  );
}

/** Whose a connection is that nobody was found for; `null`: it is not used any more. */
async function settle(
  { id, name }: RepositoryLink,
  repository: RepositoryId | null,
  to: string,
): Promise<void> {
  const answer =
    repository === null
      ? { type: "notUsed" as const }
      : { type: "is" as const, repository };
  if (!(await ask({ type: "correctConnection", connection: id, answer })))
    return;
  tell(
    repository === null
      ? tx`${name} is not used any more.`
      : tx`${name}: ${to}. It is kept as your word.`,
  );
}

// ---------------------------------------------------------------------------
// Adding one

async function byName(then: (id: RepositoryId) => void): Promise<void> {
  const project = useFactory.getState().factory?.projectId;
  // By the row's key: what the factory has already is taken by its id, not added again.
  const have = new Map<string, RepositoryId>();
  const picked = await pickItems({
    title: "Repository by Its Name",
    items: [],
    multiple: false,
    filterPlaceholder: tx("Name on the Git host"),
    fetch: async (query, signal) => {
      if (query.trim() === "") return [];
      const found = await factoryClient().repositoriesNamed(
        signal,
        query.trim(),
      );
      return found.map(({ name, remote, access, known }) => {
        const key = known === null ? remote : `known:${known}`;
        if (known !== null) have.set(key, known);
        return {
          key,
          label: name,
          description: access ? remote : tx("no access"),
        };
      });
    },
  });
  const url = picked?.[0];
  if (url === undefined || useFactory.getState().factory?.projectId !== project)
    return;
  const known = have.get(url);
  if (known !== undefined) {
    then(known);
    return;
  }
  const source = { type: "address" as const, url };
  try {
    const found = await factoryClient().repositoryLook(
      new AbortController().signal,
      source,
    );
    if (useFactory.getState().factory?.projectId !== project) return;
    const id = await addRepository(source, found);
    if (id !== null) then(id);
  } catch (e) {
    refused("The repository could not be read", e);
  }
}

/** Opens a menu under `at`, which gets the focus back. */
export function menuAt(
  at: HTMLElement,
  title: string,
  items: MenuItem[],
  verbatimTitle = false,
): void {
  // WebKit doesn't focus a clicked button, and the menu gives the focus back to what had it.
  at.focus({ preventScroll: true });
  const r = at.getBoundingClientRect();
  showContextMenu({ x: r.left, y: r.bottom + 2 }, items, {
    title,
    verbatimTitle,
    owner: at,
  });
}

/** `read`: what is added is read at once; before the first reading it joins the list to tick. */
export function addMenu(at: HTMLElement, read: boolean): void {
  const { factory } = useFactory.getState();
  const network = networkNow();
  if (!factory) return;
  const takeIn = async (id: RepositoryId) => {
    if ((await ask({ type: "takeIn", repository: id })) && read)
      await readNow([id]);
  };
  const added = (id: RepositoryId) => {
    const now = networkNow();
    if (now && leftOut(now).some((r) => r.id === id)) void takeIn(id);
    else void (read ? readNow([id]) : readNetwork());
  };
  const known: MenuItem[] = network
    ? [
        ...leftOut(network).map((r) => ({
          label: r.name,
          verbatim: true,
          run: () => void takeIn(r.id),
        })),
        ...beyond(network).map((r) => ({
          label: r.name,
          verbatim: true,
          run: () => void readNow([r.id]),
        })),
      ]
    : [];
  // Its last two rows ask for an address or a folder; the ones before are what the factory works in already.
  const others = repositoryItems({
    factory,
    current: null,
    onPick: () => {},
    onAdd: (source, found) =>
      void addRepository(source, found).then((id) => id !== null && added(id)),
  }).slice(-2);
  menuAt(at, tx("Add a Repository"), [
    ...(known.length
      ? [{ kind: "header" as const, label: "Known, not in the list" }, ...known]
      : []),
    ...(known.length ? [{ kind: "separator" as const }] : []),
    { label: "By Its Name…", run: () => void byName(added) },
    ...others,
  ]);
}

// ---------------------------------------------------------------------------
// The menus of a row

const notConnected = (r: NetworkRepository): MenuItem => ({
  label: tx`Not Connected With ${homeName()}`,
  verbatim: true,
  run: () => void leaveOut(r),
});

/** What the team may do there; it is asked once, with the first ticket. */
function workItems({ id, name }: NetworkRepository): MenuItem[] {
  const { factory } = useFactory.getState();
  const known = factory && summaryOf(factory, id);
  const start = () => {
    const { factory: at } = useFactory.getState();
    const r = at && summaryOf(at, id);
    if (r)
      void askWork({
        type: "approveWork",
        repository: id,
        terms: r.terms,
        revision: r.revision,
      });
  };
  switch (known?.work) {
    case "works":
      return [
        {
          label: "Stop Work Here",
          run: () =>
            void askWork({ type: "stopWork", repository: id }).then(
              (done) =>
                done &&
                tell(tx`Nothing new starts in ${name}.`, onlyHere(start)),
            ),
        },
      ];
    case "stopped":
      return [{ label: "Let the Team Work Here Again", run: start }];
    case "preparing":
      return [];
    case "asked": {
      const asks = factory!.decisions.find(
        (d) => d.kind === "firstWork" && d.repository === id && d.task !== null,
      );
      if (!asks) return [];
      return [
        {
          label: "Let the Team Work Here…",
          run: () =>
            void executeAction("factory.task.open", { task: asks.task }),
        },
      ];
    }
    default:
      return [
        {
          label: "Let the Team Work Here…",
          disabled: true,
          why: "It is asked once, with its commands and its team, at the first ticket there.",
        },
      ];
  }
}

export function repositoryMenu(at: HTMLElement, r: NetworkRepository): void {
  menuAt(
    at,
    r.name,
    [
      { label: "Open", run: () => void openSection("repos", r.id) },
      { label: "Ask the Architect About It", run: () => askArchitect(r.name) },
      { kind: "separator" },
      { label: "Change What It Is…", run: () => void sayWhatItIs(r) },
      { label: "Change Its Owner…", run: () => void sayOwner(r) },
      ...(r.home
        ? []
        : [...workItems(r), { kind: "separator" as const }, notConnected(r)]),
    ],
    true,
  );
}

/** While it is read: what is known so far can be corrected at once. */
export function fixMenu(at: HTMLElement, r: NetworkRepository): void {
  menuAt(at, tx("Not right?"), [
    { label: "Say What It Is…", run: () => void sayWhatItIs(r) },
    { label: "Another Owner…", run: () => void sayOwner(r) },
    ...(r.home ? [] : [notConnected(r)]),
  ]);
}

/** A text for whoever can give access; the person sends it. */
async function askForAccess({
  name,
  remote,
}: NetworkRepository): Promise<void> {
  const home = homeName();
  const where = remote ? ` (${remote})` : "";
  const text = await promptInput({
    title: tx`Ask for Access to ${name}`,
    label: "Copy it and send it to whoever owns the repository.",
    initial: tx`Hello, I work on ${home}, which uses ${name}${where}. Could you give me read access to it?`,
    okLabel: "Copy",
    multiline: true,
  });
  if (text === null) return;
  await copyText(text);
  tell(tx("Copied. You send it."));
}

export function accessMenu(at: HTMLElement, r: NetworkRepository): void {
  menuAt(
    at,
    tx`Access to ${r.name}`,
    [
      { label: "Ask Its Owner…", run: () => void askForAccess(r) },
      {
        label: "Sign In With Another Account…",
        run: () => void executeAction("file.settings", SIGN_IN),
      },
      { label: "Try Again", run: () => void readNow([r.id], true) },
      { kind: "separator" },
      { label: "Leave It Out", run: () => void leaveOut(r) },
    ],
    true,
  );
}

export function whoseMenu(at: HTMLElement, link: RepositoryLink): void {
  const network = networkNow();
  if (!network) return;
  const others = listed(network).filter((r) => !r.home && r.id !== link.from);
  menuAt(
    at,
    tx`Whose is ${link.name}?`,
    [
      ...others.map((r) => ({
        label: r.name,
        verbatim: true,
        icon: "repository" as const,
        run: () => void settle(link, r.id, r.name),
      })),
      ...(link.from === HOME
        ? []
        : [
            {
              label: homeName(),
              verbatim: true,
              run: () => void settle(link, HOME, homeName()),
            },
          ]),
      { kind: "separator" as const },
      { label: "Not Used Any More", run: () => void settle(link, null, "") },
      {
        label: "Ask the Architect to Look Closer",
        run: () =>
          void ask({
            type: "correctConnection",
            connection: link.id,
            answer: { type: "lookCloser" },
          }),
      },
    ],
    true,
  );
}

export function beyondMenu(at: HTMLElement, r: NetworkRepository): void {
  menuAt(
    at,
    r.name,
    [
      { label: "Read It", run: () => void readNow([r.id]) },
      { label: "Never Read It", run: () => void leaveOut(r) },
    ],
    true,
  );
}
