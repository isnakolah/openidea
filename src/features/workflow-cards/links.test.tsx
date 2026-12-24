import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const host = vi.hoisted(() => ({ status: vi.fn() }));
vi.mock("@/platform/ipc", async (original) => {
  const real = await original<typeof import("@/platform/ipc")>();
  return { ...real, call: (answer: unknown) => answer, commands: { ...real.commands, jiraAuthStatus: host.status } };
});

import { installAccountSite } from "@/features/jira/site";
import { useProjectWorkflow } from "@/platform/projectWorkflow";
import { forgetAccountTicketSite } from "@/workbench/contributions";
import { TicketLink } from "./links";

const signedIn = (baseUrl: string | null) =>
  host.status.mockResolvedValue({ baseUrl, baseUrlSource: baseUrl && "saved" });
const project = (baseUrl: string | null) =>
  act(async () => useProjectWorkflow.setState({ workflow: baseUrl ? ({ jira: { baseUrl } } as never) : null }));
const show = () => act(async () => void render(<TicketLink ticketKey="CRT-733" />));
const link = () => screen.queryByRole("link", { name: "CRT-733" })?.getAttribute("href") ?? null;

let off = () => {};
beforeEach(() => {
  host.status.mockReset();
  signedIn(null);
  off = installAccountSite();
});
afterEach(async () => {
  await project(null);
  act(() => off());
});

it("links a ticket to the project's own Jira, and does not look for another", async () => {
  signedIn("https://tickets.example.test");
  await project("https://jira.example.test/");
  await show();
  expect(link()).toBe("https://jira.example.test/browse/CRT-733");
  expect(host.status).not.toHaveBeenCalled();
});

it("links it to the Jira the person is signed in to when the project names none", async () => {
  signedIn("https://tickets.example.test");
  await show();
  expect(link()).toBe("https://tickets.example.test/browse/CRT-733");
  expect(host.status).toHaveBeenCalledExactlyOnceWith(null);
  signedIn(null);
  await act(async () => forgetAccountTicketSite());
  expect(link()).toBeNull();
});

it("leaves the key as text when no Jira is known, or it can't be read", async () => {
  await show();
  expect(link()).toBeNull();
  expect(screen.getByText("CRT-733").tagName).toBe("SPAN");
  host.status.mockRejectedValue(new Error("Restricted"));
  await act(async () => forgetAccountTicketSite());
  expect(link()).toBeNull();
  await project("https://jira.example.test");
  expect(link()).toBe("https://jira.example.test/browse/CRT-733");
});
