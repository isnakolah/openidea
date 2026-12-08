import { describe, expect, it } from "vitest";
import {
  agentReplyReadingSize,
  isAdrPath,
  readingAppliesTo,
  READING_DEFAULTS,
  readingSettingsOf,
  readingStatusLabel,
  readingStyleVars,
  showsContents,
  validateReadingSettings,
} from "./readingSettings";
import { validateEditorExtras } from "./editorSettings";

describe("reading settings", () => {
  it("defaults to Source Serif 17px, 1.7, 72 characters (720px)", () => {
    expect(READING_DEFAULTS).toEqual({
      typeface: "serif",
      fontSize: 17,
      lineHeight: 1.7,
      pageWidth: 72,
      contents: "auto",
      wideTables: "scroll",
      useForMarkdown: true,
      useForAdrs: true,
      useForAgentReplies: true,
    });
    expect(readingStyleVars(READING_DEFAULTS)["--reading-width"]).toBe("720px");
  });

  it("reads settings written before reading mode existed as the defaults", () => {
    expect(validateReadingSettings(undefined)).toEqual(READING_DEFAULTS);
    expect(validateReadingSettings(null)).toEqual(READING_DEFAULTS);
    expect(validateReadingSettings([])).toEqual(READING_DEFAULTS);
    expect(readingSettingsOf({ editor: { fontSize: 13 } })).toEqual(READING_DEFAULTS);
    expect(readingSettingsOf(null)).toEqual(READING_DEFAULTS);
  });

  it("keeps the valid keys of partial or newer data and defaults the rest", () => {
    expect(validateReadingSettings({ typeface: "mono", fontSize: 20, futureKey: 1 })).toEqual({
      ...READING_DEFAULTS,
      typeface: "mono",
      fontSize: 20,
    });
  });

  it("replaces out-of-range and malformed values with the defaults", () => {
    const s = validateReadingSettings({
      typeface: "comic",
      fontSize: 40,
      lineHeight: "loose",
      pageWidth: 10,
      contents: "sometimes",
      wideTables: 3,
      useForMarkdown: "yes",
      useForAgentReplies: false,
    });
    expect(s).toEqual({ ...READING_DEFAULTS, useForAgentReplies: false });
    expect(validateReadingSettings({ fontSize: 16.6, lineHeight: 1.4567 })).toMatchObject({
      fontSize: 17,
      lineHeight: 1.46,
    });
  });

  it("is part of the validated editor settings", () => {
    expect(validateEditorExtras({ fontSize: 14 }).reading).toEqual(READING_DEFAULTS);
    expect(validateEditorExtras({ reading: { pageWidth: 90 } }).reading).toEqual({
      ...READING_DEFAULTS,
      pageWidth: 90,
    });
  });

  it("shows Contents with 3+ headings, always or never", () => {
    expect(showsContents("auto", 2)).toBe(false);
    expect(showsContents("auto", 3)).toBe(true);
    expect(showsContents("always", 1)).toBe(true);
    expect(showsContents("always", 0)).toBe(false);
    expect(showsContents("never", 9)).toBe(false);
  });

  it("labels the status bar item and fits agent replies to the panel", () => {
    expect(readingStatusLabel(READING_DEFAULTS)).toEqual({
      typeface: "Serif",
      size: 17,
    });
    expect(agentReplyReadingSize(READING_DEFAULTS)).toBe(15);
    expect(agentReplyReadingSize({ ...READING_DEFAULTS, fontSize: 13 })).toBe(13);
  });

  it("scales the paragraph and list gaps with the line height", () => {
    const compact = readingStyleVars({ ...READING_DEFAULTS, lineHeight: 1.45 });
    const loose = readingStyleVars({ ...READING_DEFAULTS, lineHeight: 1.95 });
    expect(parseInt(compact["--reading-paragraph-gap"]!)).toBeLessThan(parseInt(loose["--reading-paragraph-gap"]!));
    expect(readingStyleVars(READING_DEFAULTS, { size: 15 })["--reading-size"]).toBe("15px");
  });

  it("recognises architecture decision records", () => {
    expect(isAdrPath("/repo/docs/adr/0007-outbox.md")).toBe(true);
    expect(isAdrPath("/repo/ADRs/use-postgres.md")).toBe(true);
    expect(isAdrPath("/repo/doc/Decisions/x.mdx")).toBe(true);
    expect(isAdrPath("/repo/architecture-decisions/notes.md")).toBe(true);
    expect(isAdrPath("/repo/docs/0012-retry-policy.md")).toBe(true);
    expect(isAdrPath("/repo/docs/design/012-cache.mdx")).toBe(true);
    expect(isAdrPath("C:\\repo\\docs\\adr\\1-x.md")).toBe(true);
    expect(isAdrPath("/repo/README.md")).toBe(false);
    expect(isAdrPath("/repo/notes/0012-retry-policy.md")).toBe(false);
    expect(isAdrPath("/repo/docs/12-short.md")).toBe(false);
    expect(isAdrPath("/repo/docs/0012-retry-policy.txt")).toBe(false);
    expect(isAdrPath("/repo/adr.md")).toBe(false);
    expect(isAdrPath("/repo/src/adrian/x.md")).toBe(false);
  });

  it("applies to ADRs and other Markdown by their own switches", () => {
    const adr = "/repo/docs/adr/0001-x.md";
    const doc = "/repo/docs/guide.md";
    const only = (useForMarkdown: boolean, useForAdrs: boolean) => ({ useForMarkdown, useForAdrs });
    expect([readingAppliesTo(only(true, false), adr), readingAppliesTo(only(true, false), doc)]).toEqual([false, true]);
    expect([readingAppliesTo(only(false, true), adr), readingAppliesTo(only(false, true), doc)]).toEqual([true, false]);
  });
});
