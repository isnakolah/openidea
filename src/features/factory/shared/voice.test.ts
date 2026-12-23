import { describe, expect, it } from "vitest";
import { inOneVoice } from "./voice";

describe("one voice", () => {
  it("drops whom the words were addressed to", () => {
    expect(inOneVoice("@Tester-1 @Designer please try it again")).toBe("Please try it again");
    expect(inOneVoice("Five passed. @Builder-1 The footer covers Pay.")).toBe("Five passed. The footer covers Pay.");
  });
  it("says the team for its members", () => {
    expect(inOneVoice("Five passed. Builder 1 fixes the rest, then @Tester looks.")).toBe(
      "Five passed. The team fixes the rest, then the team looks.",
    );
    expect(inOneVoice("Builder-2 is on it")).toBe("The team is on it");
    expect(inOneVoice("@Committer-1 sorts it, then Committer 1 is done.")).toBe("Sorts it, then the team is done.");
  });
  it("leaves the project's own names and code", () => {
    for (const text of ["Castle Builder opens", "Read `Builder-1` in the log", "Tester's Guide", "mail me@Tester.com"])
      expect(inOneVoice(text)).toBe(text);
  });
});
