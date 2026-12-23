import { describe, expect, it } from "vitest";
import { compare } from "./words";

const same = (text: string) => ({ text, changed: false });
const changed = (text: string) => ({ text, changed: true });

describe("two wordings", () => {
  it("have nothing in common", () => {
    expect(compare("Keep it short.", "Name every guest")).toEqual({
      before: [changed("Keep it short.")],
      after: [changed("Name every guest")],
    });
  });

  it("are equal, however they are spaced", () => {
    const text = "Ask one question at a time.";
    expect(compare(text, text)).toEqual({ before: [same(text)], after: [same(text)] });
    expect(compare(text, "Ask  one question\nat a time.")).toEqual({ before: [same(text)], after: [same(text)] });
  });

  it("differ in one word", () => {
    expect(compare("Write times in the zone of the shop.", "Write times in the zone of the guest.")).toEqual({
      before: [same("Write times in the zone of the"), changed("shop.")],
      after: [same("Write times in the zone of the"), changed("guest.")],
    });
  });

  it("only gain or only lose words", () => {
    expect(compare("Say what you tested.", "Say what you tested. Then say how.")).toEqual({
      before: [same("Say what you tested.")],
      after: [same("Say what you tested."), changed("Then say how.")],
    });
    expect(compare("Ask first.", "")).toEqual({ before: [changed("Ask first.")], after: [] });
  });

  it("take code and an address as one word, with the marks beside them", () => {
    const { before, after } = compare(
      "Always run (`pnpm lint`), then read https://handbook.example.test/menu?lang=en#guests.",
      "Always run (`pnpm lint --fix`), then read https://handbook.example.test/menu?lang=de#guests.",
    );
    expect(before).toEqual([
      same("Always run"),
      changed("(`pnpm lint`), then read https://handbook.example.test/menu?lang=en#guests."),
    ]);
    expect(after[1]).toEqual(
      changed("(`pnpm lint --fix`), then read https://handbook.example.test/menu?lang=de#guests."),
    );
    expect(compare("Use `a b` in every test", "Use `a c` in every test").before).toEqual([
      same("Use"),
      changed("`a b`"),
      same("in every test"),
    ]);
  });

  it("keep one or two shared words between two changes with the change", () => {
    expect(compare("Open with the guest and close", "Begin with the kitchen and close").before).toEqual([
      changed("Open with the guest"),
      same("and close"),
    ]);
    expect(compare("Open with what the guest sees", "Begin with what the kitchen sees").before).toEqual([
      changed("Open"),
      same("with what the"),
      changed("guest"),
      same("sees"),
    ]);
  });

  it("are shown whole when they are too long to compare", () => {
    const long = Array.from({ length: 401 }, (_, i) => `word${i}`).join(" ");
    expect(compare(long, "word1 word2 word3")).toEqual({
      before: [changed(long)],
      after: [changed("word1 word2 word3")],
    });
  });
});
