import { describe, expect, it } from "vitest";
import { builder1, builder2, lead, tester1 } from "../sample/people";
import { card } from "../sample/table";
import { complete, completionAt, linkTo, mentionsOf, piecesOf, unknownMentions } from "./mentions";

const team = [lead, builder1, builder2, tester1];

describe("mentions", () => {
  it("finds who a message asks, each once", () => {
    expect(mentionsOf("@Builder-1 and (@Tester): please ask @Builder-1, @Lead.")).toEqual([
      "Builder-1",
      "Tester",
      "Lead",
    ]);
  });

  it("asks nobody from code, a quote or an address", () => {
    expect(mentionsOf("`@Lead` and mail a@Lead.com\n> @Tester-1 said so\n```\n@Builder-1\n```")).toEqual([]);
  });

  it("reads a link to one message", () => {
    expect(piecesOf(`See ${linkTo(42, "9f-1")}.`)[1]).toEqual({
      type: "message",
      text: "#42/message-9f-1",
      task: 42,
      id: "9f-1",
    });
  });

  it("reads tasks, code and bold between the words", () => {
    expect(piecesOf("See #42 in `a/b.ts`, **now**").map((p) => [p.type, p.text])).toEqual([
      ["text", "See "],
      ["task", "42"],
      ["text", " in "],
      ["code", "a/b.ts"],
      ["text", ", "],
      ["bold", "now"],
    ]);
  });

  it("names the mentions nobody answers to", () => {
    expect(unknownMentions("@Builder-1 @builder-9 @Tester", team)).toEqual(["builder-9"]);
  });
});

describe("completion", () => {
  it("starts at the sign and only at the start of a word", () => {
    expect(completionAt("ask @Bui", 8)).toEqual({ from: 4, sign: "@", query: "Bui" });
    expect(completionAt("a@Bui", 5)).toBeNull();
    expect(completionAt("```\n@Bui", 8)).toBeNull();
  });

  it("offers people, then the roles that reach one free person", () => {
    const found = complete({ sign: "@", query: "" }, team, [], (r) => `One free ${r}`).map((c) => c.insert);
    expect(found).toEqual(["@Lead", "@Builder-1", "@Builder-2", "@Tester-1", "@Builder", "@Tester"]);
    expect(complete({ sign: "@", query: "builder1" }, team, [], String).map((c) => c.insert)).toEqual(["@Builder-1"]);
  });

  it("offers tasks by number and by title", () => {
    const cards = [card(42), card(44), card(47)];
    expect(complete({ sign: "#", query: "4" }, team, cards, String)).toHaveLength(3);
    expect(complete({ sign: "#", query: "email" }, team, cards, String).map((c) => c.insert)).toEqual(["#47"]);
  });
});
