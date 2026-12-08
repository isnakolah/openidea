/**
 * Settings › Editor › Reading: how rendered Markdown (the Read view) and agent replies read.
 * One place shared by the Markdown viewer, the agent panel and the settings page. Stored in
 * `editor.reading` (`ide-core::ReadingSettings`); every value is checked here, so a settings
 * file from a version without them, or with a value out of range, reads as the defaults.
 */
import { call, commands, isTauri } from "./ipc";
import { useProject } from "./project";

export type ReadingTypeface = "serif" | "inter" | "system" | "mono";
export type ReadingContents = "auto" | "always" | "never";
export type ReadingWideTables = "scroll" | "breakOut";

export interface ReadingSettings {
  typeface: ReadingTypeface;
  /** Body text size in px. */
  fontSize: number;
  /** Line spacing as a multiple of the text size. */
  lineHeight: number;
  /** Page width in characters (see {@link readingPageWidthPx}). */
  pageWidth: number;
  contents: ReadingContents;
  wideTables: ReadingWideTables;
  useForMarkdown: boolean;
  /** Architecture decision records ({@link isAdrPath}); other Markdown follows `useForMarkdown`. */
  useForAdrs: boolean;
  useForAgentReplies: boolean;
}

export const READING_DEFAULTS: ReadingSettings = {
  typeface: "serif",
  fontSize: 17,
  lineHeight: 1.7,
  pageWidth: 72,
  contents: "auto",
  wideTables: "scroll",
  useForMarkdown: true,
  useForAdrs: true,
  useForAgentReplies: false,
};

export const READING_LIMITS = {
  fontSize: { min: 13, max: 24 },
  lineHeight: { min: 1.2, max: 2.4 },
  pageWidth: { min: 40, max: 140 },
} as const;

/** The CSS font stack of each typeface; the serif one is bundled (fonts.css). */
export const READING_FONT_FAMILIES: Record<ReadingTypeface, string> = {
  serif: "var(--font-reading-serif)",
  inter: "var(--font-ui)",
  system: "-apple-system, BlinkMacSystemFont, system-ui, sans-serif",
  mono: "var(--font-mono)",
};

/** `face` is the typeface's name (a font name, kept as written; "System" is translated), `short` the status bar's. */
export const READING_TYPEFACES: readonly {
  value: ReadingTypeface;
  face: string;
  short: string;
}[] = [
  { value: "serif", face: "Source Serif", short: "Serif" },
  { value: "inter", face: "Inter", short: "Inter" },
  { value: "system", face: "System", short: "System" },
  { value: "mono", face: "JetBrains Mono", short: "Mono" },
];

export const READING_LINE_SPACINGS = [
  { value: 1.45, label: "Compact" },
  { value: 1.7, label: "Comfortable" },
  { value: 1.95, label: "Loose" },
] as const;

/** Page widths in characters: Narrow / Medium / Wide are 600 / 720 / 900 px. */
export const READING_PAGE_WIDTHS = [
  { value: 60, label: "Narrow" },
  { value: 72, label: "Medium" },
  { value: 90, label: "Wide" },
] as const;

/**
 * Pixels per character of page width: the settings page counts characters, the reading view's
 * presets are 600 / 720 / 900 px, so a character counts as 10 px whatever the text size.
 */
const PX_PER_CHARACTER = 10;

export const readingPageWidthPx = (s: Pick<ReadingSettings, "pageWidth">) => s.pageWidth * PX_PER_CHARACTER;

/** The Contents sidebar appears for a document with at least this many entries under `auto`. */
export const CONTENTS_MIN_HEADINGS = 3;

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});

function oneOf<T extends string>(v: unknown, values: readonly T[], fallback: T): T {
  return values.includes(v as T) ? (v as T) : fallback;
}

function inRange(v: unknown, { min, max }: { min: number; max: number }, fallback: number, integer = false): number {
  if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max) return fallback;
  return integer ? Math.round(v) : Math.round(v * 100) / 100;
}

/** `raw` (the stored `editor.reading`, possibly absent or from another version) with every field valid. */
export function validateReadingSettings(raw: unknown): ReadingSettings {
  const r = obj(raw);
  const d = READING_DEFAULTS;
  return {
    typeface: oneOf(r.typeface, ["serif", "inter", "system", "mono"] as const, d.typeface),
    fontSize: inRange(r.fontSize, READING_LIMITS.fontSize, d.fontSize, true),
    lineHeight: inRange(r.lineHeight, READING_LIMITS.lineHeight, d.lineHeight),
    pageWidth: inRange(r.pageWidth, READING_LIMITS.pageWidth, d.pageWidth, true),
    contents: oneOf(r.contents, ["auto", "always", "never"] as const, d.contents),
    wideTables: oneOf(r.wideTables, ["scroll", "breakOut"] as const, d.wideTables),
    useForMarkdown: typeof r.useForMarkdown === "boolean" ? r.useForMarkdown : d.useForMarkdown,
    useForAdrs: typeof r.useForAdrs === "boolean" ? r.useForAdrs : d.useForAdrs,
    useForAgentReplies: typeof r.useForAgentReplies === "boolean" ? r.useForAgentReplies : d.useForAgentReplies,
  };
}

let cache: { raw: unknown; value: ReadingSettings } | null = null;

/** The reading settings in `settings` (a whole settings object). */
export function readingSettingsOf(settings: unknown): ReadingSettings {
  const raw = obj(obj(settings).editor).reading;
  if (cache && cache.raw === raw) return cache.value;
  const value = validateReadingSettings(raw);
  cache = { raw, value };
  return value;
}

/** Reactive reading settings of the open project. */
export function useReadingSettings(): ReadingSettings {
  return useProject((s) => readingSettingsOf(s.settings));
}

/** Saves the changed fields (global settings): the Aa popover applies them live. */
export async function updateReadingSettings(patch: Partial<ReadingSettings>): Promise<void> {
  const current = readingSettingsOf(useProject.getState().settings);
  const next = validateReadingSettings({ ...current, ...patch });
  const changed = (Object.keys(next) as (keyof ReadingSettings)[]).filter((k) => next[k] !== current[k]);
  if (!changed.length) return;
  const settings = useProject.getState().settings;
  if (settings) {
    // Shown at once; the backend's answer below replaces it.
    const editor = { ...obj(settings.editor), reading: next } as unknown as typeof settings.editor;
    useProject.setState({ settings: { ...settings, editor } });
  }
  if (!isTauri()) return;
  let saved = useProject.getState().settings;
  for (const key of changed) {
    // oxlint-disable-next-line no-await-in-loop -- one write at a time; each answer is the settings after it
    saved = await call(commands.settingsSet("global", `editor.reading.${key}`, JSON.stringify(next[key])));
  }
  if (saved) useProject.setState({ settings: saved });
}

export const resetReadingSettings = () => updateReadingSettings(READING_DEFAULTS);

/** The short typeface name and size the status bar shows ("Serif 17"). */
export function readingStatusLabel(s: Pick<ReadingSettings, "typeface" | "fontSize">): {
  typeface: string;
  size: number;
} {
  return {
    typeface: READING_TYPEFACES.find((t) => t.value === s.typeface)!.short,
    size: s.fontSize,
  };
}

/** Whether the Contents sidebar shows for a document with `headings` entries. */
export function showsContents(contents: ReadingContents, headings: number): boolean {
  if (contents === "never" || headings === 0) return false;
  return contents === "always" || headings >= CONTENTS_MIN_HEADINGS;
}

/**
 * The CSS custom properties a reading surface sets: `--reading-font`, `--reading-size`,
 * `--reading-line-height`, `--reading-width` and the heading / paragraph / list gaps, which
 * scale with the line height.
 */
export function readingStyleVars(s: ReadingSettings, options: { size?: number } = {}): Record<string, string> {
  const size = options.size ?? s.fontSize;
  return {
    "--reading-font": READING_FONT_FAMILIES[s.typeface],
    "--reading-size": `${size}px`,
    "--reading-line-height": String(s.lineHeight),
    "--reading-width": `${readingPageWidthPx(s)}px`,
    "--reading-paragraph-gap": `${Math.max(4, Math.round(size * (s.lineHeight - 0.75)))}px`,
    "--reading-list-gap": `${Math.max(2, Math.round(size * (s.lineHeight - 1.2)))}px`,
  };
}

/** Agent replies use the reading settings fitted to the panel: two px smaller, never under the minimum. */
export const agentReplyReadingSize = (s: ReadingSettings) => Math.max(READING_LIMITS.fontSize.min, s.fontSize - 2);

const ADR_FOLDER = /^(adrs?|decisions|architecture-decisions)$/i;
const NUMBERED_RECORD = /^\d{3,4}-.+\.mdx?$/i;

/**
 * Whether `path` is an architecture decision record: it sits under a folder named `adr`, `adrs`,
 * `decisions` or `architecture-decisions`, or is a numbered Markdown file (`0007-outbox.md`)
 * under `docs/`.
 */
export function isAdrPath(path: string): boolean {
  const segments = path.replace(/\\/g, "/").split("/").filter(Boolean);
  const name = segments.pop() ?? "";
  if (segments.some((s) => ADR_FOLDER.test(s))) return true;
  return NUMBERED_RECORD.test(name) && segments.some((s) => s.toLowerCase() === "docs");
}

/** Whether reading mode applies to the Markdown file at `path`: ADRs and other Markdown each have their own switch. */
export function readingAppliesTo(s: Pick<ReadingSettings, "useForMarkdown" | "useForAdrs">, path: string): boolean {
  return isAdrPath(path) ? s.useForAdrs : s.useForMarkdown;
}
