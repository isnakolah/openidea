/** What is offered when a request can't go out, and when someone corrects a flow Claude wrote. */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerAction } from "@/platform/actions";
import { commands } from "@/platform/ipc";
import { provideEditorService, useWebRunConfigs } from "@/workbench/contributions";
import { MessagesHost } from "@/workbench/messages";
import { useKeptFlows } from "../learn";
import { useApi } from "../project";
import { launchApi, NotStarted, runFlow } from "../send";
import { apiFile, fakeBackend, openProject } from "../testProject";
import { FlowEditor } from "./FlowEditor";
import { TroubleBanner } from "./SendState";

let back: ReturnType<typeof fakeBackend>;
let offs: (() => void)[] = [];
const ran: unknown[] = [];
const nothing = () => {};
beforeEach(() => {
  localStorage.clear();
  back = fakeBackend(() => ({ body: { id: "a1", updatedAt: "2", createdAt: "1" } }));
  ran.length = 0;
  provideEditorService({ openInput: async () => {}, openFile: async () => {} } as never);
  offs = ["terminal.runCommand", "run.startInBackground"].map((id) =>
    registerAction({ id, title: id, run: ({ arg }) => void ran.push([id, arg]) }),
  );
  openProject();
});
afterEach(() => {
  cleanup();
  for (const off of offs) off();
  useWebRunConfigs.setState({ configs: [] });
  useKeptFlows.setState({ text: {} });
  provideEditorService(undefined);
  vi.restoreAllMocks();
  back.restore();
});
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

it("trusts the development certificate in the terminal, or allows it for localhost only", async () => {
  let again = 0;
  const banner = { error: null, profile: null, start: "Start and Send", onStart: nothing };
  render(<TroubleBanner {...banner} trouble="certificate" onAgain={() => void again++} />);
  press("Trust Certificate");
  expect(ran).toEqual([
    ["terminal.runCommand", { program: "dotnet", args: ["dev-certs", "https", "--trust"], keepOpen: true }],
  ]);
  expect((screen.getByRole("button", { name: "Trust Certificate" }) as HTMLButtonElement).disabled).toBe(true);
  press("Allow for localhost");
  await waitFor(() => expect(again).toBe(1));
  expect(JSON.parse(back.files["/p/http/api.json"]!)).toEqual({ allowUntrustedLocalhost: true });
});

describe("another process on the API's port", () => {
  const holder = { pid: 4711, name: "Acme.Api", forwarder: false };
  let released: unknown[] = [];
  const hold = (more: object = {}) => {
    released = [];
    useWebRunConfigs.setState({
      configs: [{ id: "web", name: "Acme.Api", url: "http://localhost:5000", running: false }] as never,
    });
    Object.assign(commands, {
      httpPortHolder: async () => ({ status: "ok", data: { ...holder, ...more } }),
      httpPortRelease: async (...a: unknown[]) => {
        released.push(a);
        useWebRunConfigs.setState((s) => ({ configs: s.configs.map((c) => ({ ...c, running: true })) }));
        return { status: "ok", data: null };
      },
    });
  };

  it("is stopped only after someone agrees", async () => {
    hold();
    render(<MessagesHost />);
    const starting = launchApi();
    await screen.findByText(/“Acme.Api” \(process 4711\) serves localhost:5000/);
    expect(released).toEqual([]);
    press("Stop and Start Here");
    await starting;
    expect(released).toEqual([["http://localhost:5000", 4711]]);
    expect(ran).toEqual([["run.startInBackground", { id: "web", debug: false, watch: false }]]);
  });

  it("is left running when they don't", async () => {
    hold();
    render(<MessagesHost />);
    const starting = launchApi();
    const refused = expect(starting).rejects.toBeInstanceOf(NotStarted);
    await screen.findByText(/process 4711/);
    press("Cancel");
    await refused;
    expect([released, ran]).toEqual([[], []]);
  });

  it("is never stopped when it is a container or tunnel", async () => {
    hold({ name: "com.docker.backend", forwarder: true });
    await expect(launchApi()).rejects.toThrow("Stop the container or tunnel first");
    expect(released).toEqual([]);
  });
});

describe("a check added to a flow Claude wrote", () => {
  const file = (check: string) =>
    apiFile(
      "http/flows/keep.http",
      `# @flow Keep a todo\n\n### Create a todo\nPOST {{host}}/api/todos\n\n> {%\nclient.test("Status is 200", function () {\n  client.assert(response.status === 200);\n});\n${check}%}\n`,
    );
  const ADDED = file(
    'client.test("updatedAt is set", function () {\n  client.assert(response.body.updatedAt != null);\n});\n',
  );
  const open = async () => {
    back.files[ADDED.path] = ADDED.text;
    useKeptFlows.setState({ text: { [ADDED.path]: file("").text } });
    openProject({ flows: [ADDED] });
    await runFlow(ADDED.path);
    render(<FlowEditor input={{ kind: "api-flow", key: "f", data: { path: ADDED.path } }} />);
    await screen.findByText(/Should every flow do it\?/);
  };

  it("becomes a rule for every flow", async () => {
    await open();
    press("Add as a Rule");
    await waitFor(() => expect(back.files["/p/http/rules.md"]).toContain("- After creating something, check that"));
    expect(back.files["/p/http/rules.md"]).toContain("updatedAt is set");
  });

  it("or stays in this one", async () => {
    await open();
    press("Just This Once");
    await waitFor(() => expect(screen.queryByText(/Should every flow do it\?/)).toBeNull());
    expect(back.files["/p/http/rules.md"]).toBeUndefined();
    expect(useApi.getState().rules).toBeNull();
  });
});
