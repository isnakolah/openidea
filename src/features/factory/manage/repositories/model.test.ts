import { beforeEach, describe, expect, it } from "vitest";
import {
  aloneNetwork,
  changes,
  foundNetwork,
  readingNetwork,
  readOn,
  storyNetwork,
} from "../../sample/network";
import { at } from "../../sample/people";
import { setNow } from "../../shared/format";
import type { Network, NetworkRepository } from "../../shared/networkTypes";
import { HOME } from "../../shared/repositoryTypes";
import {
  beyond,
  connectionsOf,
  countsOf,
  countWords,
  estimateWords,
  find,
  fullPlace,
  kindWord,
  leftOut,
  listed,
  metThrough,
  newsOf,
  ownerless,
  pageOf,
  placeText,
  readWords,
  runWords,
  whereWords,
  withHome,
} from "./model";

beforeEach(() => setNow(at("15:12")));

const story = storyNetwork();
const ids = (all: NetworkRepository[]) => all.map((r) => r.id);
const put = (
  network: Network,
  id: string,
  over: Partial<NetworkRepository>,
): Network => ({
  ...network,
  repositories: network.repositories.map((r) =>
    r.id === id ? { ...r, ...over } : r,
  ),
});

describe("the list", () => {
  it("has home first, then what home uses most, then who uses home, and last what could not be read", () => {
    expect(ids(listed(story))).toEqual([
      HOME,
      "payments",
      "infra-config",
      "shared-contracts",
      "kitchen-screen",
      "notify",
      "customer-data",
    ]);
  });

  it("counts what stands in it", () => {
    expect(withHome(story, "payments")).toEqual({ uses: 3, usedBy: 0 });
    expect(withHome(story, "kitchen-screen")).toEqual({ uses: 0, usedBy: 2 });
    expect(countsOf(story)).toEqual({
      repositories: 7,
      connections: 12,
      noOwner: 2,
    });
    expect(
      countWords({ repositories: 7, connections: 12, noOwner: 0 }),
    ).not.toContain("owner");
  });

  it("keeps apart what is only a name, and says through whom it is known", () => {
    expect(ids(beyond(story))).toEqual([
      "loyalty",
      "delivery-routes",
      "shop-admin",
    ]);
    expect(metThrough(story, "loyalty")?.id).toBe("payments");
    expect(metThrough(story, "delivery-routes")?.id).toBe("kitchen-screen");
  });

  it("does not list what was left out, and still knows it", () => {
    const without = put(story, "notify", { state: "leftOut" });
    expect(ids(listed(without))).not.toContain("notify");
    expect(ids(leftOut(without))).toEqual(["notify"]);
  });

  it("shows a repository that was added and is connected with nothing yet", () => {
    const added = {
      ...story.repositories[1]!,
      id: "guest-app",
      name: "guest-app",
      state: "notRead",
      depth: "name",
      why: null,
    };
    const network = {
      ...story,
      repositories: [...story.repositories, added as NetworkRepository],
    };
    expect(ids(listed(network))).toContain("guest-app");
  });
});

it("tells connections with an owner from those without, and leaves out what is not used any more", () => {
  const { uses, usedBy } = connectionsOf(story, HOME);
  expect(uses).toHaveLength(8);
  expect(usedBy).toHaveLength(4);
  expect(ownerless(story).map((c) => c.name)).toEqual([
    "POST /geocode",
    "guest-mail",
  ]);
  const unused = {
    ...story,
    connections: story.connections.map((c) => ({ ...c, unused: true })),
  };
  expect(connectionsOf(unused, HOME)).toEqual({ uses: [], usedBy: [] });
  expect(ownerless(unused)).toEqual([]);
});

describe("which page it is", () => {
  it("asks first, reads, and lists", () => {
    expect(pageOf(aloneNetwork("orders"))).toBe("alone");
    expect(pageOf(foundNetwork())).toBe("first");
    expect(pageOf(readingNetwork())).toBe("reading");
    expect(pageOf(story)).toBe("list");
  });

  it("stays at the first reading while it is stopped, and goes to the list at its end", () => {
    const reading = readingNetwork();
    expect(
      pageOf({ ...reading, run: { ...reading.run!, stopped: true } }),
    ).toBe("reading");
    let next = reading;
    for (let i = 0; i < 10 && next.run; i++) next = readOn(next);
    expect(next.run).toBeNull();
    expect(pageOf(next)).toBe("list");
  });

  it("reads again and adds one inside the list", () => {
    const run = {
      ...readingNetwork().run!,
      ids: ["loyalty"],
      now: ["loyalty"],
      done: 0,
    };
    expect(
      pageOf({
        ...put(story, "loyalty", { state: "reading", depth: "full" }),
        run,
      }),
    ).toBe("list");
    expect(
      pageOf({
        ...put(story, "payments", { state: "reading" }),
        run: { ...run, ids: ["payments"] },
      }),
    ).toBe("list");
  });

  it("lists what has no owner even when home has no neighbour", () => {
    const lost = { ...aloneNetwork("orders"), connections: ownerless(story) };
    expect(pageOf(lost)).toBe("list");
  });
});

describe("words", () => {
  it("has a word for each kind of connection", () => {
    expect(kindWord("queue")).toBe("Queue");
    expect(kindWord("endpoint")).toBe("API");
  });

  it("shortens a place to its file and line", () => {
    expect(
      placeText({
        path: "src/Orders.Api/GeoClient.cs",
        line: 21,
        commit: "",
        digest: "",
      }),
    ).toBe("GeoClient.cs:22");
    expect(
      fullPlace({ path: "src/GeoClient.cs", line: 0, commit: "", digest: "" }),
    ).toBe("src/GeoClient.cs:1");
  });

  it("says when it was read, or why not", () => {
    const words = (over: Partial<NetworkRepository>) =>
      readWords({ ...story.repositories[1]!, ...over });
    expect(words({})).toBe("12 min ago");
    expect(words({ state: "reading" })).toBe("Being read");
    expect(words({ state: "notRead", readMs: null })).toBe("Not read yet");
    expect(words({ state: "noAccess", readMs: null })).toBe(
      "Not read: you have no access",
    );
  });

  it("tells how far a run is", () => {
    const { run } = readingNetwork();
    expect(runWords(run!)).toBe("3 of 7, $1.10 so far, about 6 min to go");
    expect(runWords({ ...run!, stopped: true })).toBe(
      "Stopped. 3 of 7 are read and can be used",
    );
    expect(runWords({ ...run!, costUsd: 0, leftMs: null })).toBe("3 of 7");
  });

  it("estimates what is ticked, and speaks of limits only where there is one", () => {
    const estimate = {
      repositories: 5,
      ms: 600_000,
      costUsd: 4,
      measured: false,
    };
    const spend = {
      used: 5,
      reserved: 6,
      peak: 6,
      limit: 20,
      enforced: true,
      estimate: false,
    };
    expect(estimateWords(estimate, 5)).toBe("About 10 min and $4");
    expect(estimateWords(estimate, 5, spend)).toBe(
      "About 10 min and $4, within your limits",
    );
    expect(estimateWords(estimate, 5, { ...spend, limit: 9 })).toBe(
      "About 10 min and $4, more than your limit leaves",
    );
    expect(estimateWords(estimate, 0, spend)).toBe("");
  });

  it("names the host, whatever its address looks like", () => {
    const where = (remote: string | null) =>
      whereWords({ ...story.repositories[1]!, remote }, { projectId: "p" });
    expect(where("dev.azure.com/example/project/payments")).toBe(
      "Azure DevOps",
    );
    expect(
      where("https://someone@dev.azure.com/example/project/_git/payments"),
    ).toBe("Azure DevOps");
    expect(where("git@github.com:example/payments.git")).toBe("GitHub");
    expect(where("git.example.org/payments")).toBe("git.example.org");
    expect(where(null)).toBe("");
  });
});

describe("what changed", () => {
  it("puts what waits for an answer first, then the newest", () => {
    const news = newsOf({ ...story, changes: changes() })!;
    expect(news.changes.map((c) => c.id)).toEqual([
      "owner",
      "refused",
      "deposit",
      "contracts",
      "open",
    ]);
    expect(news.title).toBe("Changed since Friday");
  });

  it("keeps a question that was only seen, and drops the rest", () => {
    const seen = changes().map((c) => ({ ...c, seen: true }));
    expect(
      newsOf({ ...story, changes: seen })!.changes.map((c) => c.id),
    ).toEqual(["owner"]);
    expect(
      newsOf({
        ...story,
        changes: seen.map((c) => ({ ...c, conflict: false })),
      }),
    ).toBeNull();
  });
});

it("finds repositories by name and words, and connections by what they are called", () => {
  expect(ids(find(story, "card pay").repositories)).toEqual(["payments"]);
  expect(find(story, "refunds").links.map((c) => c.name)).toEqual([
    "POST /refunds",
  ]);
  expect(find(story, "nothing like it")).toEqual({
    repositories: [],
    links: [],
  });
});
