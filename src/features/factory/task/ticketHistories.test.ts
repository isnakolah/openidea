import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { JiraActivity, ProjectInfo, TicketWorkHistory } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { sampleClient } from "../sample/client";
import { ticketScenes } from "../sample/ticket";
import { forgetJiraHistory, rememberMe, useJiraHistory, useJiraHistoryState, YOU } from "./jiraHistory";
import { forgetWorkHistory, useWorkHistory } from "./workHistory";

const go = (root: string) => useProject.setState({ project: { root } as ProjectInfo });

afterEach(() => {
  cleanup();
  forgetJiraHistory();
  forgetWorkHistory();
  useProject.setState({ project: null });
  vi.restoreAllMocks();
});

it("keeps what was done for a ticket apart by project", async () => {
  const of = (me: string): TicketWorkHistory => ({ commits: [], pullRequests: [], me, missing: null });
  const read = vi.spyOn(sampleClient, "ticketWorkHistory").mockResolvedValue(of("orders"));
  go("/work/orders");
  const { result } = renderHook(() => useWorkHistory("CRT-820"));
  await vi.waitFor(() => expect(result.current?.me).toBe("orders"));

  read.mockResolvedValue(of("payments"));
  act(() => go("/work/payments"));
  expect(result.current).toBeNull();
  await vi.waitFor(() => expect(result.current?.me).toBe("payments"));

  act(() => go("/work/orders"));
  expect(result.current?.me).toBe("orders");
});

it("keeps what Jira tells of a ticket, and who the person is there, apart by project", async () => {
  const dossier = ticketScenes.Ticket!().tickets!["CRT-820"]!;
  const person = { ...dossier.issue.reporter!, name: "me", displayName: "Noor Bakr" };
  const event = { kind: "status", author: "Noor Bakr", from: "To Do", to: "Review" } as JiraActivity;
  const read = vi.spyOn(sampleClient, "ticketHistory").mockResolvedValue([event]);
  go("/work/orders");
  const { result } = renderHook(() => ({
    events: useJiraHistory("CRT-820"),
    state: useJiraHistoryState("CRT-820"),
  }));
  await vi.waitFor(() => expect(result.current.state).toBe("read"));
  act(() => rememberMe({ ...dossier, me: "me", issue: { ...dossier.issue, reporter: person } }));
  expect(result.current.events[0]!.author).toBe(YOU);

  read.mockResolvedValue([event, event]);
  act(() => go("/work/payments"));
  expect(result.current).toEqual({ events: [], state: "reading" });
  await vi.waitFor(() => expect(result.current.events).toHaveLength(2));
  // Somebody else can have that name in the other project's Jira.
  expect(result.current.events[0]!.author).toBe("Noor Bakr");
});
