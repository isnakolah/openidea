import { describe, expect, it } from "vitest";
import type { Candidate, FactorySnapshot, GameInfo, Member, Message, TaskDetail } from "@/platform/ipc";
import { checksOn, clipsOf, firstClip, pairOf, versionOf, viewOf, watchedOf } from "./place";

const candidate = (letter: string, round: number, state: Candidate["state"]) =>
  ({ letter, round, state, commit: `c${letter}` }) as Candidate;
const result = (letter: string, kind = "recording") =>
  ({ candidate: letter, proof: [{ digest: `clip-${letter}`, kind, available: true }] }) as unknown as Message;

const detail = (over: Record<string, unknown> = {}, card: Record<string, unknown> = {}) =>
  ({
    card: { id: 7, state: "done", candidate: "B", returns: 1, ...card },
    candidates: [candidate("A", 1, "returned"), candidate("B", 1, "integrated")],
    messages: [result("A"), result("B")],
    checks: [],
    rounds: [],
    landing: null,
    ...over,
  }) as unknown as TaskDetail;
const factory = (versions: unknown[] = []) => ({ versions }) as unknown as FactorySnapshot;

describe("what the Game tab shows of a task", () => {
  it("starts with the clip that sent the task back, until a new round begins", () => {
    const clips = clipsOf(detail());
    expect(clips.map((c) => c.proof.digest)).toEqual(["clip-A", "clip-B"]);
    expect(firstClip(clips, 1)?.candidate.letter).toBe("A");
    expect(firstClip(clips, 2)?.candidate.letter).toBe("B");
  });

  it("takes only recordings for clips", () => {
    expect(clipsOf(detail({ messages: [result("A", "log")] }))).toEqual([]);
    expect(viewOf(detail({ messages: [] }), factory(), null)).toBe("play");
  });

  it("compares candidates of two rounds, not two tries of one", () => {
    expect(pairOf(detail())).toBeNull();
    const second = detail({
      candidates: [...detail().candidates, candidate("C", 2, "passed")],
      messages: [...detail().messages, result("C")],
    });
    expect([pairOf(second)?.before.candidate.letter, pairOf(second)?.after.candidate.letter]).toEqual(["B", "C"]);
    expect(viewOf({ ...second, card: { ...second.card, state: "needsYou" } }, factory(), null)).toBe("round");
  });

  it("follows the task's state, and the person's choice where it exists", () => {
    expect(viewOf(detail({}, { state: "testing" }), factory(), null)).toBe("play");
    expect(viewOf(detail(), factory(), null)).toBe("clip");
    expect(viewOf(detail(), factory([{ task: 7, current: true, restores: 3 }]), null)).toBe("versions");
    expect(viewOf(detail(), factory(), "versions")).toBe("clip");
    expect(viewOf(detail(), factory(), "play")).toBe("play");
  });

  it("knows a candidate's version by its exact commit", () => {
    const b = candidate("B", 1, "integrated");
    expect(versionOf(detail(), factory([{ number: 3, task: 7, commit: "cB" }]), b)).toBe(3);
    expect(versionOf(detail(), factory([{ number: 3, task: 7, commit: "other" }]), b)).toBeNull();
  });

  it("never shows one candidate's results on another", () => {
    const checks = [
      { text: "One", state: "passed", note: "30", candidate: "B" },
      { text: "Two", state: "passed", note: null, candidate: "A" },
    ];
    const lines = checksOn(detail({ checks }), candidate("B", 1, "integrated"), null);
    expect(lines.map((l) => l.state)).toEqual(["passed", "notRun"]);
  });

  it("watches the Builder while it builds, then the Tester, and anybody without a task", () => {
    const member = (name: string, role: string, session: string) =>
      ({ name, label: name.replace("-", " "), role, session, state: "working", task: 7 }) as unknown as Member;
    const people = [member("Builder-1", "builder", "b"), member("Tester-1", "tester", "t")];
    const game = (id: number, owner: string, inTab = false) =>
      ({ id, owner, by: `by ${owner}`, inTab, test: null }) as GameInfo;
    const games = [game(1, "t"), game(2, "b"), game(3, "other"), game(4, "", true)];
    const at = (state: string) => watchedOf(games, detail({ people }, { state, people: [] }), null);
    expect(at("building")).toEqual({ game: 2, who: "Builder 1", test: null });
    expect(at("testing")).toEqual({ game: 1, who: "Tester 1", test: null });
    expect(at("done")).toBeNull();
    expect(watchedOf(games, null, null)).toEqual({ game: 3, who: "by other", test: null });
    expect(watchedOf(games.slice(0, 2), null, { members: people } as unknown as FactorySnapshot)?.who).toBe(
      "Builder 1",
    );
    expect(watchedOf([game(4, "", true)], null, null)).toBeNull();
    // A play test is the newest thing its Tester plays while it runs.
    const test = { ...game(5, "t"), test: "Catch a firefly" };
    expect(watchedOf([...games, test], detail({ people }, { state: "testing", people: [] }), null)).toEqual({
      game: 5,
      who: "Tester 1",
      test: "Catch a firefly",
    });
  });
});
