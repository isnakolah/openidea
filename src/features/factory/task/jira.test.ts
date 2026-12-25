import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { JiraDossier, ProjectInfo } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { sampleClient } from "../sample/client";
import { ticketScenes } from "../sample/ticket";
import { forgetTickets, knownTicket, nextStatus, readAgain, rememberTicket, useDossier } from "./jira";

const status = (name: string) => ({ name, category: null });
const issue = (now: string, ...to: string[]) => ({
  status: status(now),
  transitions: to.map((name) => ({ id: name, name: `Go to ${name}`, to: status(name) })),
});

it("offers the status that goes with the pull request, when Jira offers the move", () => {
  const open = { state: "open" as const };
  expect(nextStatus(issue("In Progress", "Review", "To Do"), open, null)).toBe("Review");
  expect(nextStatus(issue("In Progress", "To Do"), open, null)).toBeNull();
  expect(nextStatus(issue("Review", "Testing"), { state: "merged" }, null)).toBe("Testing");
});

it("offers nothing without a pull request, or when the ticket is there already", () => {
  expect(nextStatus(issue("In Progress", "Review"), null, null)).toBeNull();
  expect(nextStatus(issue("In Progress", "Review"), { state: "abandoned" }, null)).toBeNull();
  expect(nextStatus(issue("review", "Review"), { state: "open" }, null)).toBeNull();
});

it("uses the names of the project's workflow", () => {
  const configured = { review: "Code Review" };
  expect(nextStatus(issue("In Progress", "Review", "Code review"), { state: "open" }, configured)).toBe("Code Review");
});

describe("reading a ticket", () => {
  const dossier = ticketScenes.Ticket!().tickets!["CRT-820"]!;
  afterEach(() => {
    cleanup();
    forgetTickets();
    useProject.setState({ project: null });
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("happens once for everybody who shows it, and again now and then until the last one is gone", async () => {
    vi.useFakeTimers();
    const ticket = vi.spyOn(sampleClient, "ticket").mockResolvedValue(dossier);
    const one = renderHook(() => useDossier("CRT-820"));
    const two = renderHook(() => useDossier("CRT-820"));
    expect(one.result.current.reading).toBe(true);
    await act(async () => {});
    expect(ticket).toHaveBeenCalledTimes(1);
    expect(two.result.current).toEqual({ dossier, failed: null, reading: false });
    one.unmount();
    await act(() => vi.advanceTimersByTimeAsync(3 * 60_000));
    expect(ticket).toHaveBeenCalledTimes(2);
    two.unmount();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(ticket).toHaveBeenCalledTimes(2);
  });

  it("keeps what was read last when Jira does not answer, and says why", async () => {
    const ticket = vi.spyOn(sampleClient, "ticket").mockResolvedValue(dossier);
    const { result } = renderHook(() => useDossier("CRT-820"));
    await act(async () => {});
    ticket.mockRejectedValue(new Error("No answer"));
    act(() => readAgain("CRT-820"));
    expect(result.current.reading).toBe(true);
    await act(async () => {});
    expect(result.current).toEqual({ dossier, failed: "No answer", reading: false });
  });

  it("is not undone by an older answer that comes later", async () => {
    const answers: ((d: JiraDossier) => void)[] = [];
    vi.spyOn(sampleClient, "ticket").mockImplementation(() => new Promise((done) => void answers.push(done)));
    const { result } = renderHook(() => useDossier("CRT-820"));
    act(() => readAgain("CRT-820"));
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    const newer = { ...dossier, issue: { ...dossier.issue, summary: "Newer" } };
    await act(async () => answers[1]!(newer));
    await act(async () => answers[0]!(dossier));
    expect(result.current.dossier!.issue.summary).toBe("Newer");
  });

  it("shows a move at once, before the ticket is read again", async () => {
    vi.spyOn(sampleClient, "ticket").mockResolvedValue(dossier);
    const { result } = renderHook(() => useDossier("CRT-820"));
    await act(async () => {});
    act(() => rememberTicket({ ...dossier.issue, status: { name: "Testing", category: "indeterminate" } }));
    expect(result.current.dossier!.issue.status!.name).toBe("Testing");
    expect(result.current.dossier!.comments).toBe(dossier.comments);
  });

  it("is another ticket in another project, also when the key is the same", async () => {
    const go = (root: string) => useProject.setState({ project: { root } as ProjectInfo });
    const answers: ((d: JiraDossier) => void)[] = [];
    vi.spyOn(sampleClient, "ticket").mockImplementation(() => new Promise((done) => void answers.push(done)));
    const named = (summary: string) => ({ ...dossier, issue: { ...dossier.issue, summary } });
    go("/work/orders");
    const { result } = renderHook(() => useDossier("CRT-820"));
    await vi.waitFor(() => expect(answers).toHaveLength(1));
    await act(async () => answers[0]!(named("Of orders")));
    expect(result.current.dossier!.issue.summary).toBe("Of orders");

    act(() => readAgain("CRT-820"));
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    act(() => go("/work/payments"));
    expect(result.current).toEqual({ dossier: null, failed: null, reading: true });
    expect(knownTicket("CRT-820")).toBeNull();
    await vi.waitFor(() => expect(answers).toHaveLength(3));
    await act(async () => answers[2]!(named("Of payments")));
    // The answer that was on its way belongs to the project that asked.
    await act(async () => answers[1]!(named("Late, of orders")));
    expect(result.current.dossier!.issue.summary).toBe("Of payments");

    act(() => go("/work/orders"));
    expect(result.current.dossier!.issue.summary).toBe("Late, of orders");
  });
});
