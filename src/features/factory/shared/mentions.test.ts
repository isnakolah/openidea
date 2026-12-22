import { describe, expect, it } from "vitest";
import { builder1, builder2, lead } from "../sample/people";
import { calledIn, linkTo, mentionsOf, piecesOf } from "./mentions";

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
});

it("calls a member by the role while nobody shares it", () => {
  expect(calledIn("Builder-1", [lead, builder1])).toBe("Builder");
  expect(calledIn("Builder-1", [lead, builder1, builder2])).toBe("Builder 1");
  expect(calledIn("Builder-1", [lead, builder1, { ...builder2, state: "gone" }])).toBe("Builder");
  expect(calledIn("Builder-7", [lead])).toBe("Builder 7");
});
