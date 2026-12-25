/**
 * What the sample knows of repositories: the story's seven and what connects them, and what the host would do with it
 * when it is asked. All of it is made up.
 */
import type { FactoryAction, FactorySnapshot } from "@/platform/ipc";
import { type networkCalls, noNetwork } from "../networkCalls";
import { now } from "../shared/format";
import type {
  CodePlace,
  ConnectionEvidence,
  ConnectionKind,
  LinkMark,
  NamedRepository,
  Network,
  NetworkAction,
  NetworkChange,
  NetworkNow,
  NetworkRepository,
  Provided,
  ReadingRun,
  RepositoryLink,
  WithNetwork,
} from "../shared/networkTypes";
import {
  HOME,
  type RepositoryId,
  type WithRepositories,
} from "../shared/repositoryTypes";
import type { Scene } from "./current";
import { at } from "./people";

/** A scene that knows a network; the others have home alone. */
export type WithKnowledge = { network?: Network };
type Knowing = Scene & WithKnowledge;

const COMMIT = "4e1c09bd27f3a5608c91b7ae44d2f06e8a135c7b";
/** `line` as it is written beside a file's name, from 1. */
export const place = (path: string, line: number): CodePlace => ({
  path,
  line: line - 1,
  commit: COMMIT,
  digest: `${path}:${line}`,
});

const provided = (kind: ConnectionKind, ...names: string[]): Provided[] =>
  names.map((name) => ({ kind, name, at: null }));

/** A repository that was read; `over` says what is different. */
export const known = (
  id: RepositoryId,
  over: Partial<NetworkRepository> = {},
): NetworkRepository => ({
  id,
  name: id,
  remote: `dev.azure.com/example/project/${id}`,
  home: false,
  depth: "full",
  state: "read",
  what: null,
  whatBy: "architect",
  owner: null,
  ownerBy: "rules",
  builtWith: [".NET 10"],
  provides: [],
  places: [],
  good: [],
  commit: COMMIT,
  readMs: at("15:00"),
  trouble: null,
  why: null,
  ...over,
});

/** Nothing but its name. */
const further = (id: RepositoryId): NetworkRepository =>
  known(id, {
    depth: "name",
    state: "notRead",
    builtWith: [],
    commit: null,
    readMs: null,
  });

const NOOR = { name: "Noor Bakr", person: true };
const SAM = { name: "Sam Okoro", person: true };
const IDA = { name: "Ida Holm", person: true };

const ORDERS: Partial<NetworkRepository> = {
  name: "orders",
  home: true,
  what: "Takes orders, bookings and payments from guests",
  owner: { name: "Mara Lind", person: true },
  readMs: at("15:10"),
  provides: [
    ...provided(
      "endpoint",
      "GET /orders",
      "POST /orders",
      "GET /orders/{id}",
      "PUT /orders/{id}",
      "GET /bookings",
      "POST /bookings",
      "GET /bookings/{id}",
      "DELETE /bookings/{id}",
      "GET /tables",
      "GET /menu",
      "GET /opening-hours",
      "POST /tips",
      "GET /receipts/{id}",
      "POST /receipts/{id}/send",
    ),
    ...provided(
      "event",
      "OrderPlaced",
      "OrderAccepted",
      "OrderRefused",
      "BookingMade",
      "BookingMoved",
    ),
  ],
  places: [
    { text: "The addresses guests call", at: "src/Orders.Api/" },
    { text: "What an order may do", at: "src/Orders.Domain/Order.cs" },
  ],
};

const LINKED: Readonly<Record<string, Partial<NetworkRepository>>> = {
  payments: {
    what: "Holds, charges and refunds card payments",
    owner: NOOR,
    provides: [
      ...provided(
        "endpoint",
        "POST /charges",
        "POST /refunds",
        "GET /deposits/{id}",
      ),
      ...provided("event", "PaymentSettled"),
    ],
    places: [
      { text: "Refunds", at: "src/Payments.Api/RefundsController.cs" },
      { text: "Talks with the card company", at: "src/Payments.Cards/" },
    ],
    good: [
      {
        id: "deposit-release",
        text: "A deposit is given back with `POST /deposits/{id}/release`, not as a refund",
        by: "Builder-5",
        task: 50,
        atMs: at("11:20", -1),
      },
    ],
    why: "Called in 2 places",
  },
  "infra-config": {
    what: "Pipelines, queues and addresses of every service",
    owner: NOOR,
    builtWith: ["YAML"],
    why: "Its pipeline is taken from there",
  },
  "shared-contracts": {
    what: "The event and API types everyone shares",
    owner: SAM,
    provides: provided("package", "Trattoria.Contracts"),
    why: "A package it builds with",
  },
  "kitchen-screen": {
    what: "What the kitchen sees of an order",
    owner: SAM,
    builtWith: ["TypeScript"],
    readMs: at("15:01"),
    why: "Calls orders, found by searching the Git host",
  },
  notify: {
    what: "Sends emails and text messages to guests",
    owner: SAM,
    ownerBy: "you",
    readMs: at("15:01"),
    why: "Listens to 2 of its events",
  },
  "customer-data": {
    state: "noAccess",
    builtWith: [],
    commit: null,
    readMs: null,
    why: "Called in 1 place",
  },
};

const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

export function link(
  from: RepositoryId,
  to: RepositoryId | null,
  kind: ConnectionKind,
  name: string,
  over: Partial<RepositoryLink> = {},
): RepositoryLink {
  return {
    id: `${from}>${to ?? "?"}:${kind}:${slug(name)}`,
    from,
    to,
    kind,
    name,
    mark: to === null ? "none" : "both",
    uses: null,
    gives: null,
    by: "rules",
    steps: to === null ? [] : ["Both ends have the same name."],
    unused: false,
    ...over,
  };
}

const ends = (
  uses: CodePlace,
  gives: CodePlace | null,
  mark: LinkMark = "both",
) => ({ uses, gives, mark });

/** The refund, whose evidence the sample has lines for. */
export const REFUNDS = "home>payments:endpoint:post-refunds";

const connections = (): RepositoryLink[] => [
  link(
    HOME,
    "payments",
    "endpoint",
    "POST /charges",
    ends(
      place("src/Orders.Api/PaymentsClient.cs", 19),
      place("src/Payments.Api/ChargesController.cs", 16),
    ),
  ),
  link(HOME, "payments", "endpoint", "POST /refunds", {
    ...ends(
      place("src/Orders.Api/PaymentsClient.cs", 31),
      place("src/Payments.Api/RefundsController.cs", 18),
    ),
    steps: [
      "`Payments:BaseUrl` in orders is the address of payments.",
      "Both ends have the same name.",
    ],
  }),
  link(
    HOME,
    "payments",
    "event",
    "PaymentSettled",
    ends(
      place("src/Orders.Api/Handlers/PaymentSettled.cs", 9),
      place("src/Payments/Settlement.cs", 52),
    ),
  ),
  link(
    HOME,
    "shared-contracts",
    "package",
    "Trattoria.Contracts 4.2",
    ends(
      place("Directory.Packages.props", 9),
      place("src/Contracts/Contracts.csproj", 5),
    ),
  ),
  link(
    HOME,
    "infra-config",
    "queue",
    "orders-events",
    ends(
      place("src/Orders.Api/appsettings.json", 21),
      place("queues/orders-events.yaml", 3),
    ),
  ),
  link(
    HOME,
    "infra-config",
    "setting",
    "Payments:BaseUrl",
    ends(
      place("src/Orders.Api/appsettings.json", 14),
      place("settings/orders.yaml", 8),
    ),
  ),
  link(
    HOME,
    "infra-config",
    "pipeline",
    "service-pipeline.yml",
    ends(
      place("azure-pipelines.yml", 3),
      place("pipelines/service-pipeline.yml", 1),
    ),
  ),
  link(
    "notify",
    HOME,
    "event",
    "OrderAccepted",
    ends(
      place("src/Handlers/OrderAccepted.cs", 11),
      place("src/Orders.Domain/OrderEvents.cs", 21),
    ),
  ),
  link("notify", HOME, "event", "OrderRefused", {
    ...ends(place("src/Handlers/Registry.cs", 34), null, "half"),
    steps: ["In notify only as a name built in code."],
  }),
  link(
    "kitchen-screen",
    HOME,
    "event",
    "OrderPlaced",
    ends(
      place("src/state/openOrders.ts", 27),
      place("src/Orders.Domain/OrderEvents.cs", 14),
    ),
  ),
  link(
    "kitchen-screen",
    HOME,
    "endpoint",
    "GET /orders",
    ends(
      place("src/api/orders.ts", 8),
      place("src/Orders.Api/OrdersController.cs", 24),
    ),
  ),
  link(
    HOME,
    "customer-data",
    "endpoint",
    "GET /customers/{id}",
    ends(place("src/Orders.Api/CustomersClient.cs", 14), null, "half"),
  ),
  link(HOME, null, "endpoint", "POST /geocode", {
    uses: place("src/Orders.Api/GeoClient.cs", 22),
    steps: ["Called at `Maps:BaseUrl`. No repository answers it"],
  }),
  link(HOME, null, "queue", "guest-mail", {
    uses: place("src/Orders.Api/GuestMail.cs", 41),
  }),
  link("payments", "loyalty", "event", "PointsEarned", { mark: "half" }),
  link("delivery-routes", "kitchen-screen", "event", "OrderReady", {
    mark: "half",
  }),
  link("shop-admin", "shared-contracts", "package", "Trattoria.Contracts 4.1", {
    mark: "half",
  }),
];

const news = (id: string, over: Partial<NetworkChange>): NetworkChange => ({
  id,
  kind: "new",
  repository: "notify",
  text: "",
  was: null,
  atMs: at("09:00"),
  seen: false,
  undone: false,
  conflict: false,
  ...over,
});

export const changes = (): NetworkChange[] => [
  news("owner", {
    kind: "you",
    text: "You said Sam Okoro owns `notify`. The code says Ida Holm now.",
    conflict: true,
  }),
  news("refused", { text: "`notify` uses `OrderRefused` of `orders` now" }),
  news("deposit", {
    kind: "learned",
    repository: "payments",
    text: "Learned in #50: a deposit is given back with `POST /deposits/{id}/release`, not as a refund",
    atMs: at("11:20", -1),
  }),
  news("contracts", {
    repository: "shared-contracts",
    text: "`shared-contracts` joined, read only",
    atMs: at("10:05", -1),
  }),
  news("open", {
    kind: "gone",
    repository: "payments",
    text: "`payments` no longer has `GET /refunds/open`. Nothing here used it",
    atMs: at("16:40", -4),
  }),
];

/** All seven read, two things nobody was found for, three one step further. */
export function storyNetwork(over: Partial<Network> = {}): Network {
  return {
    repositories: [
      known(HOME, ORDERS),
      ...Object.entries(LINKED).map(([id, r]) => known(id, r)),
      ...["loyalty", "delivery-routes", "shop-admin"].map(further),
    ],
    connections: connections(),
    changes: [],
    run: null,
    estimate: null,
    unreadable: [],
    ...over,
  };
}

const unread = (r: NetworkRepository): NetworkRepository =>
  r.home || r.state === "noAccess"
    ? r
    : {
        ...r,
        state: "notRead",
        what: null,
        owner: null,
        builtWith: [],
        provides: [],
        places: [],
        good: [],
        commit: null,
        readMs: null,
      };

/** Home is read, and nobody has said yet whether the others may be. */
export function foundNetwork(): Network {
  const all = storyNetwork();
  return {
    ...all,
    repositories: all.repositories
      .filter((r) => r.depth === "full")
      .map(unread),
    connections: all.connections.filter(
      (c) => c.from === HOME || c.to === HOME,
    ),
    estimate: { repositories: 5, ms: 10 * 60_000, costUsd: 4, measured: false },
  };
}

/** Three of seven are read, the fourth is being read. */
export function readingNetwork(): Network {
  const all = storyNetwork();
  const done = ["payments", "infra-config"];
  const run: ReadingRun = {
    ids: [HOME, ...Object.keys(LINKED)],
    done: 3,
    now: ["shared-contracts"],
    stopped: false,
    costUsd: 1.1,
    leftMs: 6 * 60_000,
    step: "Reads which of the 31 types orders uses",
  };
  return {
    ...all,
    repositories: all.repositories
      .filter((r) => r.depth === "full")
      .map((r): NetworkRepository => {
        if (r.home || done.includes(r.id) || r.state === "noAccess") return r;
        return {
          ...unread(r),
          state: r.id === "shared-contracts" ? "reading" : "waiting",
        };
      }),
    connections: all.connections.filter(
      (c) => c.from === HOME || c.to === HOME,
    ),
    run,
  };
}

/** Home, and nothing that leads out of it. */
export const aloneNetwork = (name: string): Network => ({
  ...noNetwork(),
  repositories: [known(HOME, { ...ORDERS, name, places: [] })],
});

/** The knowledge in short, as the host puts it on every snapshot. */
export function nowOf(
  network: Network,
  notice: string | null = null,
): NetworkNow {
  const used = network.connections.filter((c) => !c.unused);
  return {
    repositories: network.repositories.filter(
      (r) => r.depth === "full" && r.state !== "leftOut",
    ).length,
    connections: used.filter((c) => c.to !== null).length,
    noOwner: used.filter((c) => c.to === null).length,
    unseen: network.changes.filter((c) => !c.seen && !c.undone).length,
    reading: network.run,
    notice,
  };
}

export const withNetwork = (
  factory: FactorySnapshot,
  network: Network,
  notice?: string,
): FactorySnapshot => {
  const next: FactorySnapshot & WithNetwork = {
    ...factory,
    network: nowOf(network, notice),
  };
  return next;
};

export const networkOf = (scene: Scene | null): Network =>
  (scene as Knowing | null)?.network ??
  (scene?.factory ? aloneNetwork(scene.factory.title) : noNetwork());

// ---------------------------------------------------------------------------
// What the host does with it

const NAMES: ReadonlySet<NetworkAction["type"]> = new Set<
  NetworkAction["type"]
>([
  "readRepositories",
  "stopReading",
  "goOnReading",
  "correctRepository",
  "correctConnection",
  "leaveOut",
  "takeIn",
  "addKnowledge",
  "takeOutKnowledge",
  "knowledgeSeen",
  "undoKnowledge",
  "noticeAnswered",
]);

const patch = (
  network: Network,
  id: RepositoryId,
  over: Partial<NetworkRepository>,
): Network => ({
  ...network,
  repositories: network.repositories.map((r) =>
    r.id === id ? { ...r, ...over } : r,
  ),
});

const isRead = (r: NetworkRepository) => r.readMs !== null;

/** Begins with the first of `ids` that is left. */
function started(network: Network, ids: RepositoryId[], costUsd = 0): Network {
  const run: ReadingRun = {
    ids,
    done: 0,
    now: ids.slice(0, 1),
    stopped: false,
    costUsd,
    leftMs: null,
    step: "",
  };
  const repositories = network.repositories.map((r) =>
    ids.includes(r.id)
      ? {
          ...r,
          depth: "full" as const,
          state: r.id === ids[0] ? ("reading" as const) : ("waiting" as const),
        }
      : r,
  );
  return { ...network, repositories, run, estimate: null };
}

/** One repository further. */
export function readOn(network: Network): Network {
  const { run } = network;
  if (!run || run.stopped) return network;
  const id = run.now[0];
  if (id === undefined) return { ...network, run: null };
  const story = storyNetwork().repositories.find((r) => r.id === id);
  const next = run.ids.slice(run.ids.indexOf(id) + 1).find((other) => {
    const r = network.repositories.find((one) => one.id === other);
    return r?.state === "waiting";
  });
  let after = patch(network, id, {
    ...(story && isRead(story)
      ? { ...story, home: id === HOME }
      : { what: "Read just now" }),
    depth: "full",
    state: "read",
    readMs: now(),
  });
  if (next === undefined) return { ...after, run: null };
  after = patch(after, next, { state: "reading" });
  return {
    ...after,
    run: {
      ...run,
      done: run.done + 1,
      now: [next],
      costUsd: run.costUsd + 0.4,
      step: "",
    },
  };
}

function corrected(
  network: Network,
  action: Extract<NetworkAction, { type: "correctConnection" }>,
): Network {
  const { connection, answer } = action;
  if (answer.type === "lookCloser") return network;
  return {
    ...network,
    connections: network.connections.flatMap((c) => {
      if (c.id !== connection) return [c];
      if (answer.type === "notConnected") return [];
      return answer.type === "notUsed"
        ? [{ ...c, unused: true, by: "you" as const }]
        : [
            {
              ...c,
              to: answer.repository,
              mark: "you" as const,
              by: "you" as const,
            },
          ];
    }),
  };
}

function undone(network: Network, id: string, keep: "mine" | "code"): Network {
  const change = network.changes.find((c) => c.id === id);
  if (!change) throw new Error("This change is gone");
  const settled = {
    ...network,
    changes: network.changes.map((c) =>
      c.id === id
        ? { ...c, seen: true, conflict: false, undone: !change.conflict }
        : c,
    ),
  };
  if (change.conflict)
    return keep === "code"
      ? patch(settled, change.repository, { owner: IDA, ownerBy: "rules" })
      : settled;
  if (change.kind === "learned")
    return patch(settled, change.repository, { good: [] });
  return patch(settled, change.repository, { state: "leftOut" });
}

function applied(network: Network, action: NetworkAction): Network {
  switch (action.type) {
    case "readRepositories": {
      const ids = action.ids.length
        ? action.ids
        : network.repositories.filter((r) => isRead(r)).map((r) => r.id);
      const open = ids.filter(
        (id) =>
          network.repositories.find((r) => r.id === id)?.state !== "noAccess",
      );
      return open.length ? started(network, open) : network;
    }
    case "stopReading":
      return network.run
        ? { ...network, run: { ...network.run, stopped: true } }
        : network;
    case "goOnReading":
      return network.run
        ? { ...network, run: { ...network.run, stopped: false } }
        : network;
    case "correctRepository": {
      const { repository, what, owner } = action;
      return patch(network, repository, {
        ...(what !== null && { what, whatBy: "you" as const }),
        ...(owner !== null && { owner, ownerBy: "you" as const }),
      });
    }
    case "correctConnection":
      return corrected(network, action);
    case "leaveOut":
      return patch(network, action.repository, { state: "leftOut" });
    case "takeIn": {
      const back = storyNetwork().repositories.find(
        (r) => r.id === action.repository,
      );
      return patch(network, action.repository, {
        state: back?.state ?? "notRead",
      });
    }
    case "addKnowledge": {
      const { repository, text } = action;
      const good =
        network.repositories.find((r) => r.id === repository)?.good ?? [];
      const line = {
        id: `said-${good.length + 1}-${text.length}`,
        text,
        by: "You",
        task: null,
        atMs: now(),
      };
      return patch(network, repository, { good: [...good, line] });
    }
    case "takeOutKnowledge": {
      const good =
        network.repositories.find((r) => r.id === action.repository)?.good ??
        [];
      return patch(network, action.repository, {
        good: good.filter((g) => g.id !== action.line),
      });
    }
    case "knowledgeSeen": {
      const { change } = action;
      return {
        ...network,
        changes: network.changes.map((c) =>
          change === null || c.id === change ? { ...c, seen: true } : c,
        ),
      };
    }
    case "undoKnowledge":
      return undone(network, action.change, action.keep);
    case "noticeAnswered":
      return network;
  }
}

/** What `action` makes of the scene's network, with the snapshot that says so; `null` when it is about something else. */
export function onNetwork(
  scene: Scene,
  factory: FactorySnapshot,
  asked: FactoryAction,
): FactorySnapshot | null {
  const action = asked as unknown as NetworkAction;
  if (!NAMES.has(action.type)) return null;
  const network = applied(networkOf(scene), action);
  (scene as Knowing).network = network;
  const { notice = null } = (factory as WithNetwork).network ?? {};
  return withNetwork(
    factory,
    network,
    action.type === "noticeAnswered" ? undefined : (notice ?? undefined),
  );
}

export const startsReading = (asked: FactoryAction): boolean =>
  ["readRepositories", "goOnReading"].includes(
    (asked as unknown as NetworkAction).type,
  );

/** Whether something is being read now, which goes on by itself. */
export const isReading = (scene: Scene): boolean => {
  const { run } = networkOf(scene);
  return run !== null && !run.stopped;
};

/** One repository further, with the snapshot that says so. */
export function goOn(scene: Scene): void {
  const network = readOn(networkOf(scene));
  (scene as Knowing).network = network;
  const { notice = null } = (scene.factory as WithNetwork).network ?? {};
  scene.factory = withNetwork(scene.factory!, network, notice ?? undefined);
}

/** A repository that was added by its address or folder is known at once, unread. */
export function joinAdded(
  scene: Scene,
  factory: FactorySnapshot & WithRepositories,
): void {
  const { network } = scene as Knowing;
  if (!network) return;
  const fresh = (factory.repositories ?? []).filter(
    (r) => !network.repositories.some((o) => o.id === r.id),
  );
  if (fresh.length === 0) return;
  const added = fresh.map((r) => ({
    ...further(r.id),
    name: r.name,
    depth: "full" as const,
    remote: r.remote,
  }));
  (scene as Knowing).network = {
    ...network,
    repositories: [...network.repositories, ...added],
  };
}

// ---------------------------------------------------------------------------
// What the client is asked

const CALLS = [
  "public async Task<Refund> Refund(OrderId id, Money amount)",
  "{",
  '    var answer = await http.PostAsJsonAsync("refunds",',
  "        new RefundRequest(id, amount));",
  "    answer.EnsureSuccessStatusCode();",
  "    return await answer.Read<Refund>();",
  "}",
];
const ANSWERS = [
  '[ApiController, Route("refunds")]',
  "public sealed class RefundsController(RefundRunner runner)",
  "    [HttpPost]",
  "    public async Task<Refund> Create(RefundRequest request)",
  "    {",
  "        return await runner.Start(request);",
  "    }",
];

export function evidenceOf(network: Network, id: string): ConnectionEvidence {
  const found = network.connections.find((c) => c.id === id);
  if (!found) throw new Error("The sample has no such connection");
  const isRefund = id === REFUNDS;
  // The lines of the refund begin two before the one that is meant.
  const before = isRefund ? 2 : 0;
  const shown = (at: CodePlace | null, lines: string[]) =>
    at && {
      place: at,
      firstLine: Math.max(0, at.line - before),
      lines,
      moved: false,
    };
  return {
    uses: shown(found.uses, isRefund ? CALLS : [`// ${found.name}`]),
    gives: shown(found.gives, isRefund ? ANSWERS : [`// ${found.name}`]),
    steps: found.steps,
  };
}

const HOSTED = [
  "payments",
  "payments-reports",
  "table-plans",
  "guest-app",
  "staff-hours",
];

export const namedLike = (text: string, network: Network): NamedRepository[] =>
  HOSTED.filter((name) => name.includes(text.toLowerCase())).map((name) => ({
    name,
    remote: `https://dev.azure.com/example/project/_git/${name}`,
    access: name !== "staff-hours",
    known: network.repositories.find((r) => r.name === name)?.id ?? null,
  }));

/** The answers of the sample for the calls of `networkCalls`. */
export const networkAnswers = (
  scene: () => Scene | null,
): typeof networkCalls => ({
  network: async () => structuredClone(networkOf(scene())),
  connectionEvidence: async (id) => evidenceOf(networkOf(scene()), id),
  repositoriesNamed: async (_signal, text) =>
    namedLike(text, networkOf(scene())),
});
