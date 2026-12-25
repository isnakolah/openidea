import {
  act as reactAct,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FactoryAction, FactorySnapshot } from "@/platform/ipc";
import { ordersFactory } from "../sample/factory";
import { noHealth } from "../sample/health";
import { at } from "../sample/people";
import { reposTeamScenes } from "../sample/scenes/reposTeam";
import { setNow } from "../shared/format";
import { useModels } from "../shared/models";
import type {
  RepositoryAction,
  RepositorySummary,
  WithRepositories,
} from "../shared/repositoryTypes";
import { useFactory } from "../store";
import { dropDrafts } from "./drafts";
import { atWorkIn, placesOf, placesTaken } from "./limits";
import { useManage, useSection } from "./state";
import { workedIn } from "./team";
import {
  applied,
  changes,
  draftFrom,
  mergePlaces,
  readDraft,
  termsOf,
} from "./teamDraft";
import { TeamPage } from "./TeamPage";

const client = vi.hoisted(() => ({
  snapshot: vi.fn(),
  task: vi.fn(),
  act: vi.fn(),
  health: vi.fn(),
  models: vi.fn(),
}));
vi.mock("../client", () => ({ factoryClient: () => client }));
const notify = vi.hoisted(() => vi.fn());
vi.mock("@/workbench/contributions", async (original) => ({
  ...(await original<typeof import("@/workbench/contributions")>()),
  notifications: () => ({ notify }),
}));

type Host = FactorySnapshot &
  WithRepositories & { repositories: readonly RepositorySummary[] };
type Sent = FactoryAction | RepositoryAction;
type One = Pick<
  Extract<RepositoryAction, { type: "editTerms" }>,
  "repository" | "terms" | "revision"
>;
type Edit = One & { also?: One[]; undo?: boolean };

const NOW = at("15:12");
let host: Host;
let refuses: Sent["type"] | null;
/** The one repository whose change is refused. */
let refusesIn: string | null;

const several = () => reposTeamScenes.ReposTeam!().factory as Host;
const withTerms = (
  from: Host,
  id: string,
  over: Partial<RepositorySummary["terms"]>,
): Host => ({
  ...from,
  repositories: from.repositories.map((r) =>
    r.id === id
      ? { ...r, terms: { ...r.terms, ...over }, revision: r.revision + 1 }
      : r,
  ),
});
const termsIn = (id: string) =>
  host.repositories.find((r) => r.id === id)!.terms;

const acted = () => client.act.mock.calls.map(([a]) => a as Sent);
const button = (name: string) => screen.getByRole("button", { name });
const press = (name: string) =>
  reactAct(async () => void fireEvent.click(button(name)));
async function choose(menu: string, option: string) {
  await press(menu);
  await reactAct(
    async () =>
      void fireEvent.click(screen.getByRole("option", { name: option })),
  );
}
const table = () =>
  screen.getByRole("table", {
    name: "Builders and Testers of each repository",
  });
const cellsOf = (name: string) =>
  within(
    within(table())
      .getAllByRole("row")
      .find((r) => r.querySelector("b")?.textContent === name)!,
  )
    .getAllByRole("cell")
    .map((c) => c.textContent);

async function show(factory: Host = several()) {
  host = factory;
  useFactory.setState({ factory, details: new Map() });
  await reactAct(async () => void render(<TeamPage />));
}
const meanwhile = (to: Host) =>
  reactAct(async () => {
    host = to;
    useFactory.setState({ factory: to });
  });

beforeEach(() => {
  dropDrafts();
  for (const f of [...Object.values(client), notify]) f.mockReset();
  refuses = null;
  refusesIn = null;
  client.snapshot.mockImplementation(async () => host);
  client.health.mockResolvedValue({ rules: [] });
  client.models.mockResolvedValue([]);
  useModels.setState(useModels.getInitialState(), true);
  client.act.mockImplementation(async (action: Sent) => {
    if (action.type === refuses)
      throw new Error("The factory is being restored");
    if (action.type === "setTeam") host = { ...host, team: action.team };
    if (action.type === "setLimits") host = { ...host, limits: action.limits };
    if (action.type === "editTerms") {
      const {
        repository,
        terms,
        revision,
        also = [],
        undo = false,
      } = action as Edit;
      let next = host;
      // All of them, or none: `host` changes only at the end.
      for (const one of [{ repository, terms, revision }, ...also]) {
        const has = next.repositories.find((r) => r.id === one.repository)!;
        if (one.repository === refusesIn)
          throw new Error(`${has.name} is being prepared.`);
        if (has.revision !== one.revision)
          throw new Error(`${has.name} has changed since you read it`);
        const { builders } = one.terms;
        if (
          !undo &&
          builders > host.limits.builders &&
          builders > has.terms.builders
        )
          throw new Error(`${has.name} would get ${builders}`);
        next = withTerms(next, one.repository, one.terms);
      }
      host = next;
    }
    return {
      revision: 1,
      task: null,
      message: null,
      made: null,
      next: null,
      repeated: false,
    };
  });
  useManage.setState({ ...useManage.getInitialState(), overlays: true }, true);
  useSection.setState(
    { ...useSection.getInitialState(), section: "team" },
    true,
  );
  setNow(NOW);
});

describe("where they work", () => {
  it("is not there while home is alone, or while the others are only read", async () => {
    await show({ ...ordersFactory(noHealth([])), repositories: [] });
    expect(screen.queryByText("Where they work")).toBeNull();
    const { repositories } = several();
    const onlyRead = repositories.map((r) =>
      r.home
        ? r
        : { ...r, work: "readOnly" as const, buildersNow: 0, testersNow: 0 },
    );
    await meanwhile({ ...several(), repositories: onlyRead });
    expect(screen.queryByText("Where they work")).toBeNull();
  });

  it("shows home first, then where the team works, with counts, commands and who is at work", async () => {
    await show();
    const names = within(table())
      .getAllByRole("row")
      .flatMap((r) => r.querySelector("b")?.textContent ?? []);
    expect(names).toEqual([
      "orders",
      "payments",
      "shared-contracts",
      "kitchen-screen",
    ]);
    expect(cellsOf("payments").slice(0, 3)).toEqual(["payments", "1", "1"]);
    expect(cellsOf("payments")[3]).toContain("dotnet build payments.sln");
    expect(cellsOf("payments")[4]).toContain("dotnet test");
    expect(cellsOf("payments")[5]).toBe("CRT-840");
    expect(cellsOf("kitchen-screen")[5]).toBe("CRT-851");
    expect(cellsOf("orders").slice(0, 3)).toEqual(["orders", "3", "2"]);
    expect(
      screen.getByText(
        /^One Lead, Reviewer and Committer for all\. The counts above/,
      ),
    ).toBeInTheDocument();
  });

  it("counts everybody at work once, over all repositories", () => {
    const factory = several();
    const { builder, tester } = placesTaken(factory);
    const all = factory.repositories.flatMap((r) => atWorkIn(factory, r.id));
    expect([...all].sort()).toEqual([...builder, ...tester].sort());
  });

  it("keeps a repository where work was stopped until that work has ended", () => {
    const { projectId, repositories } = several();
    const stopped = (buildersNow: number) =>
      repositories.map((r) =>
        r.id === "payments"
          ? { ...r, work: "stopped" as const, buildersNow }
          : r,
      );
    const ids = (now: number) =>
      workedIn({ projectId, repositories: stopped(now) }).map((r) => r.id);
    expect(ids(1)).toContain("payments");
    expect(ids(0)).not.toContain("payments");
  });

  it("counts the places other factories of this machine take", () => {
    const factory = several();
    const [alone] = placesOf(factory);
    const [builders, testers] = placesOf({
      ...factory,
      machine: {
        builders: 4,
        testers: 2,
        buildersElsewhere: 2,
        testersElsewhere: 0,
      },
    });
    expect(builders!.used).toBe(alone!.used + 2);
    expect(testers!.used).toBe(placesOf(factory)[1]!.used);
  });
});

describe("editing the counts", () => {
  it("sends only the repository that changed, with the rest of its terms, and Undo puts it back", async () => {
    await show();
    const { branch, build, commit } = termsIn("payments");
    await press("Edit");
    expect(
      screen.queryByRole("button", { name: "Builders at most in orders" }),
    ).toBeNull();
    await choose("Builders at most in payments", "2");
    await press("Save");
    expect(acted()).toHaveLength(1);
    expect(acted()[0]).toMatchObject({
      type: "editTerms",
      repository: "payments",
      revision: 1,
      terms: { builders: 2, testers: 1, branch, build, commit },
      also: [],
      undo: false,
    });
    expect(cellsOf("payments")[1]).toBe("2");
    const { actions } = notify.mock.lastCall![0] as {
      actions: { run: () => void }[];
    };
    await reactAct(async () => actions[0]!.run());
    expect(termsIn("payments").builders).toBe(1);
  });

  it("sends nothing on Cancel", async () => {
    await show();
    await press("Edit");
    await choose("Testers at most in payments", "2");
    await press("Cancel");
    expect(acted()).toEqual([]);
    expect(cellsOf("payments")[2]).toBe("1");
  });

  it("offers no more than this machine takes, also when that is being changed", async () => {
    await show();
    await press("Edit");
    const offered = async () => {
      await press("Builders at most in payments");
      const all = screen.getAllByRole("option").map((o) => o.textContent);
      await reactAct(
        async () =>
          void fireEvent.keyDown(document.activeElement!, { key: "Escape" }),
      );
      return all;
    };
    expect(await offered()).toEqual(["1", "2", "3"]);
    await choose("How many: Builder", "2");
    expect(await offered()).toEqual(["1", "2"]);
    expect(cellsOf("orders")[1]).toBe("2");
  });

  it("names a repository that is over the machine's count, and goes to its field", async () => {
    await show();
    await press("Edit");
    await choose("Builders at most in payments", "3");
    await choose("How many: Builder", "2");
    await press("Save");
    expect(acted()).toEqual([]);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "payments: Builders can be at most 2, the limit of this machine",
    );
    expect(button("Builders at most in payments")).toHaveFocus();
    await choose("Builders at most in payments", "2");
    await press("Save");
    expect(acted().map((a) => a.type)).toEqual([
      "setTeam",
      "setLimits",
      "editTerms",
    ]);
  });

  it("says that the counts are not saved when they are refused, and keeps them", async () => {
    refuses = "editTerms";
    await show();
    await press("Edit");
    await choose("Builders at most in payments", "2");
    await press("Save");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "How many work at once in payments is not saved.",
    );
    expect(button("Builders at most in payments")).toHaveTextContent("2");
  });

  const undo = () =>
    reactAct(async () =>
      (
        notify.mock.lastCall![0] as { actions: { run: () => void }[] }
      ).actions[0]!.run(),
    );
  const both = () => [
    termsIn("payments").builders,
    termsIn("kitchen-screen").builders,
  ];
  async function chooseTwo() {
    await press("Edit");
    await choose("Builders at most in payments", "2");
    await choose("Builders at most in kitchen-screen", "3");
  }

  it("sends several repositories in one change, and Undo is one change too", async () => {
    await show();
    await chooseTwo();
    await press("Save");
    expect(acted()).toHaveLength(1);
    expect(acted()[0]).toMatchObject({
      type: "editTerms",
      repository: "payments",
      terms: { builders: 2 },
      also: [
        {
          repository: "kitchen-screen",
          terms: { builders: 3, testers: 1 },
          revision: 1,
        },
      ],
    });
    expect(both()).toEqual([2, 3]);
    client.act.mockClear();
    await undo();
    expect(acted()).toHaveLength(1);
    expect(acted()[0]).toMatchObject({ type: "editTerms", undo: true });
    expect(both()).toEqual([1, 1]);
  });

  it("takes back a lowered count that stood above the machine's", async () => {
    await show(withTerms(several(), "payments", { builders: 5 }));
    expect(host.limits.builders).toBeLessThan(5);
    await press("Edit");
    await choose("Builders at most in payments", "2");
    await press("Save");
    expect(termsIn("payments").builders).toBe(2);
    await undo();
    expect(termsIn("payments").builders).toBe(5);
  });

  it("saves none when one is refused, lets the factory say which, and keeps both fields", async () => {
    refusesIn = "kitchen-screen";
    await show();
    await chooseTwo();
    await press("Save");
    const said = screen.getByRole("alert");
    expect(said).toHaveTextContent(
      "How many work at once in each repository is not saved.",
    );
    expect(said).toHaveTextContent("kitchen-screen is being prepared.");
    expect(both()).toEqual([1, 1]);
    expect(button("Builders at most in payments")).toHaveTextContent("2");
    expect(button("Builders at most in kitchen-screen")).toHaveTextContent("3");
    // Nothing was saved, so there is nothing to undo but the typing.
    await press("Cancel");
    expect(notify.mock.lastCall![0]).toMatchObject({
      title: "Your changes are discarded.",
    });
  });

  it.each([1, 2])(
    "Undo covers the team when the repositories are given up after %i tries",
    async (tries) => {
      refusesIn = "payments";
      await show();
      const before = host.team;
      await press("Edit");
      await choose("Effort of Builder", "Medium");
      await choose("Builders at most in payments", "2");
      await press("Save");
      expect(screen.getByRole("alert")).toHaveTextContent("The team is saved.");
      if (tries === 2) await press("Save");
      await press("Cancel");
      expect(notify.mock.lastCall![0]).toMatchObject({
        title: "Saved. Work that runs finishes on the model it started with.",
      });
      await undo();
      expect(host.team).toEqual(before);
    },
  );

  it("asks when somebody else changed the same count, and follows one nobody touched here", async () => {
    await show();
    await press("Edit");
    await choose("Builders at most in payments", "2");
    await meanwhile(
      withTerms(
        withTerms(host, "payments", { builders: 3 }),
        "kitchen-screen",
        { builders: 2 },
      ),
    );
    expect(
      screen.getByRole("group", { name: "Changed meanwhile" }),
    ).toHaveTextContent("payments, Builders is now 3.");
    expect(button("Builders at most in kitchen-screen")).toHaveTextContent("2");
    await press("Save");
    expect(acted()).toEqual([]);
    await press("Take the New Values");
    expect(button("Builders at most in payments")).toHaveTextContent("3");
  });
});

describe("what is read", () => {
  const base = termsOf(several());
  const read = (over: Partial<ReturnType<typeof draftFrom>>, from = base) =>
    readDraft({ ...draftFrom(from), ...over }, from, NOW, several().host);

  it("reads back what it was given, also a count that was over the machine's before", () => {
    expect(read({}).terms).toEqual(base);
    const over = {
      ...base,
      repositories: base.repositories.map((r) => ({ ...r, builders: 9 })),
    };
    expect(read({}, over).terms).toEqual(over);
    expect(read({ goal: "Orders by phone" }, over).terms).not.toBeNull();
  });

  it("changes one count over what others changed", () => {
    const [first, ...rest] = base.repositories;
    const patch = changes(base, {
      ...base,
      repositories: [{ ...first!, builders: 2 }, ...rest],
    });
    const now = { ...base, repositories: [{ ...first!, testers: 2 }, ...rest] };
    expect(applied(patch, now).repositories[0]).toMatchObject({
      builders: 2,
      testers: 2,
    });
  });

  it("merges by repository: a new one comes in, one that is gone goes", () => {
    const one = { builders: "1", testers: "1" };
    const { over, both } = mergePlaces(
      { a: one, b: one },
      { a: { ...one, builders: "2" }, b: { ...one, testers: "3" } },
      { a: { builders: "3", testers: "2" }, c: one },
    );
    expect(over).toEqual({ a: { builders: "2", testers: "2" }, c: one });
    expect(both).toEqual([{ id: "a", field: "builders" }]);
  });
});
