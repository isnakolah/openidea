/** Status bar: "Reading · Serif 17" while a Read view is the active editor; opens Settings › Editor › Reading. */
import { executeAction } from "@/platform/actions";
import { useContextKeys } from "@/platform/context";
import { tx } from "@/platform/i18n";
import { readingStatusLabel, useReadingSettings } from "@/platform/readingSettings";
import { BarButton } from "@/ui";
import { READING_CONTEXT, READING_SETTINGS_PAGE } from "./readingView";

export function ReadingStatus() {
  const active = useContextKeys((s) => s[READING_CONTEXT] === true);
  const settings = useReadingSettings();
  if (!active) return null;
  const { typeface, size } = readingStatusLabel(settings);
  return (
    <BarButton tooltip="Reading settings" onClick={() => void executeAction("file.settings", READING_SETTINGS_PAGE)}>
      {tx`Reading · ${tx(typeface)} ${size}`}
    </BarButton>
  );
}
