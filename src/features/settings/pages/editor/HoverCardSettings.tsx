/** Settings › Editor › Hover Card: the card's detail and text size, with a live preview. */
import { lazy, Suspense, useId } from "react";
import { useTx } from "@/platform/i18n";
import { hoverCardSizes, type HoverCardFont } from "@/platform/editorSettings";
import { NumberInput, Row, Select } from "../../components/Form";
import { useSetting } from "../../components/context";
import styles from "./Editor.module.css";

// The settings window boots without editor modules; the preview loads when the page shows.
const HoverCardPreview = lazy(() => import("@/editor/lsp/HoverCard").then((m) => ({ default: m.HoverCardPreview })));

const P = "editor.codeEditing";

const FONT_OPTIONS = [
  { value: "smaller", label: "Smaller than the editor" },
  { value: "same", label: "Same as the editor" },
  { value: "custom", label: "Custom size" },
] as const;

export function HoverCardSizeRow() {
  const [font, setFont] = useSetting<HoverCardFont>(`${P}.hoverCardFont`);
  const [smallerBy, setSmallerBy] = useSetting<number>(`${P}.hoverCardSmallerBy`);
  const [custom, setCustom] = useSetting<number>(`${P}.hoverCardCustomSize`);
  const [codeSmaller] = useSetting<boolean>(`${P}.hoverCardCodeSmaller`);
  const [editorSize] = useSetting<number>("editor.fontSize");
  const id = useId();
  const tx = useTx();
  const sizes = hoverCardSizes(editorSize || 13, {
    hoverCardFont: font,
    hoverCardSmallerBy: smallerBy,
    hoverCardCustomSize: custom,
    hoverCardCodeSmaller: codeSmaller,
  } as Parameters<typeof hoverCardSizes>[1]);
  return (
    <>
      <Row label="Text size">
        <Select value={font} options={FONT_OPTIONS} onChange={setFont} aria-label="Text size" />
        {font === "smaller" && (
          <NumberInput
            id={id}
            value={smallerBy}
            onChange={setSmallerBy}
            min={1}
            max={4}
            integer
            unit="pt"
            aria-label="Smaller by"
          />
        )}
        {font === "custom" && (
          <NumberInput
            id={id}
            value={custom}
            onChange={setCustom}
            min={8}
            max={32}
            integer
            unit="pt"
            aria-label="Custom size"
          />
        )}
      </Row>
      <p className={styles.hoverCardSummary}>
        {tx("Editor {editor} pt · card text {text} pt · code {code} pt")
          .replace("{editor}", String(editorSize || 13))
          .replace("{text}", String(sizes.text))
          .replace("{code}", String(sizes.code))}
      </p>
      <div className={styles.hoverCardPreview} aria-label="Preview">
        <Suspense fallback={null}>
          <HoverCardPreview />
        </Suspense>
      </div>
    </>
  );
}
