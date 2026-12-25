/** "Request Files": every `.http` file of the project that isn't a flow. */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it } from "vitest";
import { commands } from "@/platform/ipc";
import { provideEditorService } from "@/workbench/contributions";
import { useRequestFiles } from "../requestFiles";
import { apiFile, fakeBackend, openProject } from "../testProject";
import { RequestFilesSection } from "./RequestFilesSection";

let back: ReturnType<typeof fakeBackend>;
const opened: string[] = [];

beforeEach(() => {
  back = fakeBackend();
  opened.length = 0;
  useRequestFiles.setState({ root: null, paths: [] });
  back.files["/p/http/flows/keep.http"] = "# @flow Keep an order\n### A\nGET {{host}}/a\n";
  back.files["/p/requests/orders.http"] = "### A\nGET {{host}}/a\n";
  back.files["/p/requests/old.rest"] = "GET https://example.test\n";
  Object.assign(commands, {
    findFiles: (query: string) =>
      Promise.resolve({
        status: "ok",
        data: [...Object.keys(back.files), "/p/docs/http.md"]
          .filter((p) => p.includes(query.slice(1)))
          .map((path) => ({ path })),
      }),
  });
  openProject({ flows: [apiFile("http/flows/keep.http", back.files["/p/http/flows/keep.http"]!)] });
  provideEditorService({
    openFile: (path: string) => (opened.push(path), Promise.resolve()),
    openInput: () => Promise.resolve(),
  } as never);
});
afterEach(() => {
  cleanup();
  provideEditorService(undefined);
  back.restore();
});

const names = () => within(screen.getByRole("tree", { name: "Request Files" })).getAllByRole("treeitem");

it("lists them from anywhere in the project, without the flows", async () => {
  render(<RequestFilesSection query="" always />);
  await waitFor(() => expect(names().map((r) => r.textContent)).toEqual(["old.restrequests", "orders.httprequests"]));
});

it("follows the search, and opens one", async () => {
  render(<RequestFilesSection query="orders" always />);
  await waitFor(() => expect(names()).toHaveLength(1));
  fireEvent.doubleClick(names()[0]!);
  await waitFor(() => expect(opened).toEqual(["/p/requests/orders.http"]));
});

it("makes a new one with a name nobody has", async () => {
  back.files["/p/http/requests.http"] = "### A\nGET {{host}}/a\n";
  render(<RequestFilesSection query="" always />);
  await waitFor(() => expect(names()).toHaveLength(3));
  fireEvent.click(screen.getByRole("button", { name: "New Request File" }));
  await waitFor(() => expect(back.files["/p/http/requests-2.http"]).toContain("GET {{host}}/"));
  await waitFor(() => expect(opened).toEqual(["/p/http/requests-2.http"]));
});

it("stays away in a project with neither endpoints nor files", async () => {
  Object.assign(commands, { findFiles: () => Promise.resolve({ status: "ok", data: [] }) });
  render(<RequestFilesSection query="" always={false} />);
  await new Promise((done) => setTimeout(done, 20));
  expect(screen.queryByText("Request Files")).toBeNull();
});
