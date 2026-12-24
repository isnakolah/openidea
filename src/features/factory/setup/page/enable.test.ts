import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getAction, isActionEnabled, registerActions } from "@/platform/actions";
import { setContext } from "@/platform/context";
import { setLocale } from "@/platform/i18n";
import type { Setup } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { matchActions, matchSettings, mergeActionResults } from "@/features/search/everywhere/model";
import { provideEditorService, provideNotificationService, type EditorService } from "@/workbench/contributions";
import { useKept } from "../../board/kept";
import { activateManage } from "../../manage/activate";
import { historyRead } from "../../sample/setup";
import { tableForTwo } from "../../sample/table";
import { useFactory } from "../../store";
import { activateSetup } from "../activate";
import { useSetup } from "../store";
import { endBegun, hasBegun } from "./begun";
import { followEnable } from "./enable";

const client = vi.hoisted(() => ({
  setup: vi.fn(),
  setupStart: vi.fn(),
  setupLook: vi.fn(),
  snapshot: vi.fn(),
  kept: vi.fn(),
}));
vi.mock("../../client", () => ({ factoryClient: () => client }));

const ID = "factory.setup.enable";
const openInput = vi.fn(async () => {});
const editor = { openTabs: () => [], openInput, closeInput: vi.fn(async () => true), activeInput: () => null };
const named = (name: string) => useProject.setState({ project: { root: `/work/${name}`, name } as never });
const command = () => getAction(ID)!;
const run = () => command().run({ ctx: {} as never });

let stop = () => {};
beforeEach(() => {
  for (const f of Object.values(client)) f.mockReset();
  openInput.mockClear();
  localStorage.clear();
  client.setup.mockResolvedValue(null);
  client.snapshot.mockResolvedValue(null);
  client.kept.mockResolvedValue(false);
  provideEditorService(editor as unknown as EditorService);
  setContext("projectOpen", true);
  named("orders");
  endBegun();
  useKept.setState({ kept: false });
  useFactory.setState({ factory: null });
  useSetup.setState(useSetup.getInitialState(), true);
});
afterEach(async () => {
  stop();
  stop = () => {};
  await setLocale("en");
  setContext("projectOpen", false);
  provideEditorService(undefined);
  useFactory.setState({ factory: undefined });
  useProject.setState({ project: null });
});

describe("the command", () => {
  beforeEach(() => void (stop = followEnable()));

  it("is called after the project, in the language of the window", async () => {
    expect(command().title).toBe("Make orders a Factory");
    named("menu");
    expect(command().title).toBe("Make menu a Factory");
    await setLocale("zh");
    expect(command().title).toContain("menu");
    expect(command().title).not.toMatch(/Factory/);
  });

  it("is off with the reason where there is a factory, or another tool", () => {
    expect(isActionEnabled(command())).toBe(true);
    useFactory.setState({ factory: tableForTwo() });
    expect(isActionEnabled(command())).toBe(false);
    expect(command().description).toBe("orders is a factory already");
    useFactory.setState({ factory: null });
    useSetup.setState({ setup: historyRead({ external: "inspect" }) });
    expect(isActionEnabled(command())).toBe(false);
    expect(command().description).toBe("Another tool already runs this project.");
  });

  it("opens Work on the start page and reads nothing", async () => {
    await run();
    expect(openInput).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ key: "factory.board" }), {
      focus: true,
    });
    expect(hasBegun()).toBe(true);
    expect(client.setupStart).not.toHaveBeenCalled();
  });

  it("leaves a factory that was turned off to Work, which turns it on", async () => {
    client.kept.mockResolvedValue(true);
    await run();
    expect(openInput).toHaveBeenCalledTimes(1);
    expect(hasBegun()).toBe(false);
    expect(useKept.getState().kept).toBe(true);
    expect(client.setupStart).not.toHaveBeenCalled();
  });

  it("reads on when the kept factory was just set aside to start over", async () => {
    useKept.setState({ kept: true });
    client.setupStart.mockResolvedValue(historyRead({ reading: true }));
    await run();
    expect(client.setupStart).toHaveBeenCalledExactlyOnceWith({ idea: null, kind: null, sources: null, host: null });
  });
});

describe("Search Everywhere", () => {
  const titles = (query: string) => {
    const ids = [ID, "factory.setup.new", "factory.setup.open"];
    return matchActions(
      ids.flatMap((id) => getAction(id) ?? []),
      query,
      { isEnabled: isActionEnabled, recent: [] },
    ).map((a) => a.title);
  };
  beforeEach(() => void (stop = activateSetup()));

  it("has the open project above a new one, also with a long name", () => {
    for (const name of ["orders", "restaurant-orders-and-deliveries"]) {
      named(name);
      expect(titles("factory").slice(0, 2)).toEqual([`Make ${name} a Factory`, "New Factory Project…"]);
    }
  });

  it("has the factory's door above the settings with that word, with and without a factory", () => {
    const settings = [
      { pageId: "factory.skills", title: "Factory Skills", path: ["Software Factory"] },
      { pageId: "factory.limits", title: "Limits", path: ["Software Factory"] },
    ] as Parameters<typeof matchSettings>[0];
    const first = (query: string, ids: string[]) => {
      const actions = ids.flatMap((id) => getAction(id) ?? []);
      const hits = matchActions(actions, query, { isEnabled: isActionEnabled, recent: [] });
      return mergeActionResults(hits, matchSettings(settings, query)).map((i) => ("title" in i ? i.title : ""))[0];
    };
    for (const name of ["orders", "restaurant-orders-and-deliveries"]) {
      named(name);
      expect(first("factory", [ID, "factory.setup.new"])).toBe(`Make ${name} a Factory`);
    }
    // Letters scattered over a long name lift nothing.
    named("theater-menus");
    const theme = [{ pageId: "look", title: "Theme", path: ["Appearance"] }] as Parameters<typeof matchSettings>[0];
    const hits = matchActions([getAction(ID)!], "theme", { isEnabled: isActionEnabled, recent: [] });
    expect(mergeActionResults(hits, matchSettings(theme, "theme"))[0]).toMatchObject({ kind: "setting" });
    named("restaurant-orders-and-deliveries");
    // The page itself is found by its own name.
    expect(first("factory skills", [ID, "factory.setup.new"])).toBe("Factory Skills");
    useFactory.setState({ factory: tableForTwo() });
    const off = activateManage();
    expect(first("factory", [ID, "factory.setup.new", "factory.manage.open"])).toBe("Manage the Factory");
    off();
  });

  it("opens the review only of a project made from an idea; an existing one is on Work", () => {
    const review = () => isActionEnabled(getAction("factory.setup.open")!);
    expect(review()).toBe(false);
    useSetup.setState({ setup: historyRead() });
    expect(review()).toBe(false);
    useSetup.setState({ setup: { ...historyRead(), idea: "A booking site" } as Setup });
    expect(review()).toBe(true);
    expect(getAction("factory.setup.open")!.title).toBe("Open the Review");
  });

  it("opens Work from the notice that the plan is ready", () => {
    const open = vi.fn();
    const off = registerActions([{ id: "factory.board.open", title: "Work", run: open }]);
    const notify = vi.fn();
    provideNotificationService({ notify } as never);
    useSetup.setState({ setup: historyRead({ reading: true }) });
    useSetup.setState({ setup: historyRead() });
    notify.mock.calls[0]![0].actions[0].run();
    expect(open).toHaveBeenCalledTimes(1);
    off();
  });
});
