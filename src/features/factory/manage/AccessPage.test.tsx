import { act as reactAct, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/platform/i18n";
import type { FactoryAction, FactorySnapshot, Grant, HealthRule } from "@/platform/ipc";
import { at } from "../sample/people";
import { tableForTwo } from "../sample/table";
import { grant } from "../sample/task-parts";
import { setNow } from "../shared/format";
import { useFactory } from "../store";
import { AccessPage } from "./AccessPage";
import { useManage, useSection } from "./state";

const client = vi.hoisted(() => ({ snapshot: vi.fn(), task: vi.fn(), act: vi.fn(), health: vi.fn() }));
vi.mock("../client", () => ({ factoryClient: () => client }));
const notify = vi.hoisted(() => vi.fn());
vi.mock("@/workbench/contributions", async (original) => ({
  ...(await original<typeof import("@/workbench/contributions")>()),
  notifications: () => ({ notify }),
}));

const done = { revision: 1, task: null, message: null, made: null, next: null, repeated: false };
const measure = { hits: 0, of: 0, ms: null };

const edited = (id: string, asked: string, over: Partial<Grant>) =>
  grant(id, 44, "Builder-2", `src/layout/${id}.razor`, "It needs one more line.", asked, { action: "Edit", ...over });

const grants = (): Grant[] => [
  edited("denied", "09:50", { state: "denied", used: null, note: "Not needed after all" }),
  edited("old", "09:42", { state: "ended", answeredMs: at("09:42"), endedMs: at("10:17"), used: "1 file changed" }),
  grant("run", 43, "Tester-2", "chromium", "It needs a browser.", "09:30", {
    action: "Run",
    state: "active",
    until: "until this run ends",
    answeredMs: at("09:31"),
    used: "2 of 5 checks so far",
  }),
];

const flows: HealthRule = {
  id: "l7",
  source: "lesson",
  about: { type: "asked", role: "builder", action: "Edit", target: "flows/**" },
  title: "",
  by: "You",
  atMs: at("08:00"),
  tasks: [],
  before: measure,
  since: measure,
};

let host: FactorySnapshot;
let rules: HealthRule[];

const acted = () => client.act.mock.calls.map(([a]) => a as FactoryAction);
const rows = () =>
  within(screen.getByRole("table", { name: "Access given" }))
    .getAllByRole("row")
    .slice(1);
const cells = (row: HTMLElement) =>
  within(row)
    .getAllByRole("cell")
    .map((c) => c.textContent);
const revoke = (row: HTMLElement) =>
  reactAct(async () => fireEvent.click(within(row).getByRole("button", { name: "Revoke" })));
const lastNotice = () => notify.mock.lastCall![0] as { title: string; actions: { label: string; run: () => void }[] };

async function show(list = grants()) {
  host = { ...tableForTwo(), grants: list };
  useFactory.setState({ factory: host, details: new Map() });
  await reactAct(async () => void render(<AccessPage />));
}

beforeEach(() => {
  setNow(at("10:30"));
  for (const f of [...Object.values(client), notify]) f.mockReset();
  rules = [];
  client.snapshot.mockImplementation(async () => host);
  client.health.mockImplementation(async () => ({ rules }));
  client.act.mockImplementation(async (action: FactoryAction) => {
    const put = (id: string, over: Partial<Grant>) =>
      (host = {
        ...host,
        revision: host.revision + 1,
        grants: host.grants.map((g) => (g.id === id ? { ...g, ...over } : g)),
      });
    if (action.type === "revokeAccess") put(action.grant, { state: "revoked", endedMs: at("10:30") });
    if (action.type === "giveBackAccess") put(action.grant, { state: "active", endedMs: null });
    if (action.type === "forgetLesson") {
      rules = [];
      put("", {});
    }
    return done;
  });
  useManage.setState({ ...useManage.getInitialState(), overlays: true }, true);
  useSection.setState({ ...useSection.getInitialState(), section: "access" }, true);
});

it("says in Chinese what each one may do", async () => {
  await setLocale("zh");
  try {
    await show();
    const table = screen.getByRole("table", { name: "已授予的访问权限" });
    const [run, edit] = within(table).getAllByRole("row").slice(1);
    expect(run).toHaveTextContent("运行 chromium");
    expect(edit).toHaveTextContent("编辑 src/layout/denied.razor");
  } finally {
    await setLocale("en");
  }
});

it("lists what is open first, then the newest, each with its time", async () => {
  await show();
  expect(screen.getByText("1 active now, on top of what each role always has")).toBeInTheDocument();
  expect(rows().map((r) => r.dataset.grant)).toEqual(["run", "denied", "old"]);
  const [run, denied, old] = rows().map(cells);
  expect(run).toEqual(["#43", "Run chromium", "09:31, until this run ends", "2 of 5 checks so far", "ActiveRevoke"]);
  expect(denied!.slice(2)).toEqual(["", "Not needed after all", "Not given"]);
  expect(old!.slice(2)).toEqual(["09:42 to 10:17", "1 file changed", ""]);
});

it("takes access back, says who is told, and gives it again", async () => {
  await show();
  await revoke(rows()[0]!);
  expect(acted()).toEqual([{ type: "revokeAccess", grant: "run" }]);
  expect(lastNotice().title).toBe("Taken back. The Tester is told.");
  expect(rows().map((r) => r.dataset.grant)).toEqual(["denied", "old", "run"]);
  expect(rows()[2]).toHaveTextContent("Taken back");
  await waitFor(() => expect(screen.getByRole("heading", { level: 1 })).toHaveFocus());
  await reactAct(async () => lastNotice().actions[0]!.run());
  expect(acted()[1]).toEqual({ type: "giveBackAccess", grant: "run" });
  expect(rows()[0]!.dataset.grant).toBe("run");
});

it("shows a permission of Health as a row of its own and removes its rule", async () => {
  rules = [flows];
  await show();
  await waitFor(() => expect(rows()).toHaveLength(4));
  expect(cells(rows()[0]!)).toEqual([
    "All",
    "Edit flows/**",
    "now, until you revoke it",
    "From Health, for Builders",
    "ActiveRevoke",
  ]);
  expect(screen.getByText("2 active now, on top of what each role always has")).toBeInTheDocument();
  await revoke(rows()[0]!);
  expect(acted()).toEqual([{ type: "forgetLesson", lesson: "l7" }]);
  await waitFor(() => expect(rows()).toHaveLength(3));
  await reactAct(async () => lastNotice().actions[0]!.run());
  expect(acted()[1]).toEqual({ type: "putBack", rule: "l7" });
});

it("says when nothing was given, and what of Health could not be read", async () => {
  client.health.mockRejectedValue(new Error("busy"));
  // Another project, so that nothing read before is shown.
  host = { ...tableForTwo(), projectId: "orders", grants: [] };
  useFactory.setState({ factory: host, details: new Map() });
  await reactAct(async () => void render(<AccessPage />));
  expect(screen.getByText("The Lead has not given anyone extra access.")).toBeInTheDocument();
  expect(await screen.findByText("What you allowed in Health could not be read.")).toBeInTheDocument();
});
