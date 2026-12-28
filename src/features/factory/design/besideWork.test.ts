import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useProject } from "@/platform/project";
import {
  provideEditorService,
  type EditorInput,
  type EditorService,
  type OpenOptions,
} from "@/workbench/contributions";
import { BOARD } from "../board/tabs";
import { tableDesign } from "../sample/design";
import { historyRead } from "../sample/setup";
import { tableForTwo } from "../sample/table";
import { useSetup } from "../setup/store";
import { useFactory } from "../store";
import { bookClosed, keepBesideWork } from "./besideWork";
import { DESIGN_KIND } from "./kind";
import { useDesign } from "./state";

const host = vi.hoisted(() => ({ design: vi.fn(), kept: vi.fn(async () => false), setup: vi.fn(async () => null) }));
vi.mock("../client", () => ({ factoryClient: () => host }));

let tabs: EditorInput[] = [];
let told = () => {};
const openInput = vi.fn(async (input: EditorInput, o: OpenOptions = {}) => {
  if (!tabs.some((t) => t.key === input.key)) tabs.splice(o.index ?? tabs.length, 0, input);
  told();
});
const editor = {
  openTabs: () => tabs.map((input) => ({ input, title: "", icon: "", lastActive: 0 })),
  onOpenTabsChange: (fn: () => void) => {
    told = fn;
    return () => (told = () => {});
  },
  openInput,
  closeInput: async (key: string) => close(key),
};
const close = (key: string) => {
  tabs = tabs.filter((t) => t.key !== key);
  if (key === DESIGN_KIND) bookClosed();
  told();
};
const keys = () => tabs.map((t) => t.key);
const settle = () => new Promise((r) => setTimeout(r));
const tab = (key: string): EditorInput => ({ kind: key, key });

let stop = () => {};
const start = async () => {
  stop();
  stop = keepBesideWork();
  await settle();
};

const freshDesign = useDesign.getInitialState();
beforeEach(() => {
  localStorage.clear();
  openInput.mockClear();
  host.design.mockReset().mockResolvedValue({ stamp: "1", book: tableDesign() });
  tabs = [tab(BOARD), tab("browser")];
  provideEditorService(editor as unknown as EditorService);
  useDesign.setState(freshDesign, true);
  useSetup.setState({ ...useSetup.getInitialState(), setup: { ...historyRead(), idea: null } }, true);
  useProject.setState({ project: { root: "/work/orders", name: "orders" } as never });
  useFactory.setState({ factory: null });
});
afterEach(() => {
  stop();
  stop = () => {};
  provideEditorService(undefined);
  useFactory.setState({ factory: undefined });
  useProject.setState({ project: null });
});

it("opens right after Work, behind what is in front", async () => {
  await start();
  expect(keys()).toEqual([BOARD, DESIGN_KIND, "browser"]);
  expect(openInput).toHaveBeenCalledExactlyOnceWith(
    tab(DESIGN_KIND),
    expect.objectContaining({ background: true, focus: false, pinned: true }),
  );
});

it("opens while the project is set up, once the plan is known", async () => {
  useSetup.setState({ setup: null });
  await start();
  expect(keys()).toEqual([BOARD, "browser"]);
  useSetup.setState({ setup: { ...historyRead(), idea: null } });
  await settle();
  expect(keys()).toEqual([BOARD, DESIGN_KIND, "browser"]);
});

it("waits for Work to be there", async () => {
  tabs = [];
  await start();
  expect(host.design).not.toHaveBeenCalled();
  tabs = [tab(BOARD)];
  told();
  await settle();
  expect(keys()).toEqual([BOARD, DESIGN_KIND]);
});

it("stays closed in this project, also in the next session, until it is opened again", async () => {
  await start();
  close(DESIGN_KIND);
  await settle();
  expect(keys()).toEqual([BOARD, "browser"]);
  await start();
  expect(keys()).toEqual([BOARD, "browser"]);

  // Another project was not asked about.
  useProject.setState({ project: { root: "/work/stock", name: "stock" } as never });
  told();
  await settle();
  expect(keys()).toContain(DESIGN_KIND);
  tabs = [tab(BOARD)];
  useProject.setState({ project: { root: "/work/orders", name: "orders" } as never });

  await openInput(tab(DESIGN_KIND));
  tabs = [tab(BOARD)];
  await start();
  expect(keys()).toEqual([BOARD, DESIGN_KIND]);
});

it("goes into Work when the factory starts, which is not closing it", async () => {
  await start();
  useFactory.setState({ factory: tableForTwo() });
  await settle();
  expect(keys()).toEqual([BOARD, "browser"]);
  useFactory.setState({ factory: null });
  await settle();
  expect(keys()).toEqual([BOARD, DESIGN_KIND, "browser"]);
});

it("leaves the tabs of a project with a factory alone", async () => {
  useFactory.setState({ factory: tableForTwo() });
  await start();
  expect(keys()).toEqual([BOARD, "browser"]);
  expect(host.design).not.toHaveBeenCalled();
});

it.each([
  ["no book", { stamp: "", book: null }],
  ["an empty one", { stamp: "2", book: { ...tableDesign(), pages: [], entries: [] } }],
])("opens nothing for a project with %s", async (_, read) => {
  host.design.mockResolvedValue(read);
  await start();
  expect(keys()).toEqual([BOARD, "browser"]);
});
