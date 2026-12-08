/**
 * Editor › Reading: how rendered Markdown (the Read view) and agent replies read: typeface,
 * text size, line spacing, page width, Contents, wide tables, where it applies, and a live
 * preview. One column, so the preview keeps the page's width.
 */
import { useId, type CSSProperties } from "react";
import clsx from "clsx";
import { T } from "@/ui";
import { tx } from "@/platform/i18n";
import {
  READING_FONT_FAMILIES,
  READING_LIMITS,
  READING_TYPEFACES,
  readingStyleVars,
  validateReadingSettings,
  type ReadingContents,
  type ReadingTypeface,
  type ReadingWideTables,
} from "@/platform/readingSettings";
import { NumberInput, Row, SearchLabel } from "../../components/Form";
import { useSetting } from "../../components/context";
import type { PageSpec } from "../spec";
import { editorPage, type EditorSection } from "./kit";
import styles from "./Editor.module.css";

const K = "editor.reading";

function Intro() {
  return (
    <p className={styles.readingIntro}>
      <T>One place for how rendered Markdown reads. The source editor keeps its own font.</T>
    </p>
  );
}

function TypefaceRow() {
  const [typeface, setTypeface] = useSetting<ReadingTypeface>(`${K}.typeface`);
  const label = useId();
  return (
    <div className={styles.readingField}>
      <span id={label} className={styles.readingFieldLabel}>
        <SearchLabel text="Typeface" />
      </span>
      <div className={styles.readingTypefaces} role="group" aria-labelledby={label}>
        {READING_TYPEFACES.map((face) => {
          const on = typeface === face.value;
          return (
            <button
              key={face.value}
              type="button"
              className={clsx(styles.readingTypeface, on && styles.readingTypefaceOn)}
              aria-pressed={on}
              onClick={() => setTypeface(face.value)}
            >
              <span className={styles.readingSample} style={{ fontFamily: READING_FONT_FAMILIES[face.value] }}>
                Ag
              </span>
              <span>{tx(face.face)}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function LineSpacingRow() {
  const [lineHeight, setLineHeight] = useSetting<number>(`${K}.lineHeight`);
  const id = useId();
  return (
    <Row label="Line spacing" htmlFor={id}>
      <NumberInput
        id={id}
        value={lineHeight}
        onChange={setLineHeight}
        {...READING_LIMITS.lineHeight}
        step={0.05}
        unit={tx("× text size")}
        aria-label="Line spacing"
      />
    </Row>
  );
}

function PageWidthRow() {
  const [pageWidth, setPageWidth] = useSetting<number>(`${K}.pageWidth`);
  const id = useId();
  return (
    <Row label="Page width" htmlFor={id}>
      <NumberInput
        id={id}
        value={pageWidth}
        onChange={setPageWidth}
        {...READING_LIMITS.pageWidth}
        integer
        unit={tx("characters")}
        aria-label="Page width"
      />
    </Row>
  );
}

/* The sample text is content, like the Font page's, so it stays as written. */
function Preview() {
  const [raw] = useSetting<unknown>(K);
  const s = validateReadingSettings(raw);
  return (
    <div className={styles.readingPreviewBlock}>
      <div className={styles.readingFieldLabel}>
        <T>Preview</T>
      </div>
      <div
        className={styles.readingPreview}
        style={readingStyleVars(s) as CSSProperties}
        aria-label={tx("Reading preview")}
        role="document"
      >
        <h4>4. The dispatcher</h4>
        <p>
          <code>OutboxDispatcher</code> is a <code>BackgroundService</code> on every server. It wakes on the local
          signal or every <code>Outbox:PollInterval</code>, and claims up to 20 due rows in one statement.
        </p>
        <p>A server that dies mid-batch loses its lease after five minutes, and another server claims those rows.</p>
      </div>
    </div>
  );
}

const CONTENTS_OPTIONS: { value: ReadingContents; label: string }[] = [
  { value: "auto", label: "Show with 3+ headings" },
  { value: "always", label: "Always" },
  { value: "never", label: "Never" },
];

const WIDE_TABLE_OPTIONS: { value: ReadingWideTables; label: string }[] = [
  { value: "scroll", label: "Scroll inside a box" },
  { value: "breakOut", label: "Break out of the page width" },
];

const SECTIONS: EditorSection[] = [
  {
    items: [
      {
        t: "custom",
        label: "Reading",
        keywords: ["rendered Markdown", "Read view"],
        component: Intro,
      },
      {
        t: "custom",
        label: "Typeface",
        keywords: ["Source Serif", "Inter", "System", "JetBrains Mono", "font"],
        component: TypefaceRow,
      },
      {
        t: "number",
        key: `${K}.fontSize`,
        label: "Text size",
        min: READING_LIMITS.fontSize.min,
        max: READING_LIMITS.fontSize.max,
        unit: "px",
      },
      {
        t: "custom",
        label: "Line spacing",
        keywords: ["line height"],
        component: LineSpacingRow,
      },
      {
        t: "custom",
        label: "Page width",
        keywords: ["measure", "column width"],
        component: PageWidthRow,
      },
      {
        t: "select",
        key: `${K}.contents`,
        label: "Contents",
        options: CONTENTS_OPTIONS,
      },
      {
        t: "select",
        key: `${K}.wideTables`,
        label: "Wide tables",
        options: WIDE_TABLE_OPTIONS,
      },
    ],
  },
  {
    title: "Use for",
    items: [
      { t: "check", key: `${K}.useForMarkdown`, label: "Markdown documents" },
      {
        t: "check",
        key: `${K}.useForAdrs`,
        label: "Architecture decision records (ADRs)",
        hint: "Files under an adr, adrs or decisions folder, or numbered files in docs",
      },
      { t: "check", key: `${K}.useForAgentReplies`, label: "Agent replies" },
    ],
  },
];

export const READING_PAGE: PageSpec = editorPage({
  id: "editor.reading",
  title: "Reading",
  order: 23.5,
  projectScope: false,
  alignFields: true,
  keywords: ["reading mode", "Markdown preview", "typography", "serif", "table of contents", "agent replies"],
  sections: SECTIONS,
  footer: Preview,
});
