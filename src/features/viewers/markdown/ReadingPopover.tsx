/**
 * The Read view's Aa popover: typeface, text size, line spacing, page width and the Contents
 * sidebar, applied as they change; Reset to defaults and the full settings page.
 */
import { useId, useRef, useState } from "react";
import clsx from "clsx";
import { executeAction } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import {
  READING_FONT_FAMILIES,
  READING_LIMITS,
  READING_LINE_SPACINGS,
  READING_PAGE_WIDTHS,
  READING_TYPEFACES,
  resetReadingSettings,
  updateReadingSettings,
  useReadingSettings,
  type ReadingTypeface,
} from "@/platform/readingSettings";
import { IconButton, Popup, SegmentedControl, T, Toggle, tooltipAttrs } from "@/ui";
import { READING_SETTINGS_PAGE, toggleContents, useContentsShown, useReadingView } from "./readingView";
import styles from "./Reading.module.css";

/** The typefaces the popover offers; System is on the settings page. */
const POPOVER_TYPEFACES: readonly ReadingTypeface[] = ["serif", "inter", "mono"];

function ReadingPopover({ tabId, onClose }: { tabId: string; onClose: () => void }) {
  const s = useReadingSettings();
  const typefaceLabel = useId();
  const contentsShown = useContentsShown(tabId);
  const hasHeadings = useReadingView((v) => (v.entries[tabId] ?? 0) > 0);
  const step = (delta: number) => {
    const { min, max } = READING_LIMITS.fontSize;
    void updateReadingSettings({
      fontSize: Math.min(max, Math.max(min, s.fontSize + delta)),
    });
  };
  const spacing = READING_LINE_SPACINGS.find((o) => o.value === s.lineHeight)?.value;
  const width = READING_PAGE_WIDTHS.find((o) => o.value === s.pageWidth)?.value;
  return (
    <div className={styles.popover}>
      <div className={styles.popoverHeader}>
        <span className={styles.popoverTitle}>
          <T>Reading</T>
        </span>
        <span className={styles.popoverScope}>
          <T>Markdown, ADRs, agent replies</T>
        </span>
      </div>
      <div className={styles.field}>
        <span className={styles.fieldLabel} id={typefaceLabel}>
          <T>Typeface</T>
        </span>
        <div className={styles.typefaces} role="group" aria-labelledby={typefaceLabel}>
          {POPOVER_TYPEFACES.map((value) => {
            const face = READING_TYPEFACES.find((t) => t.value === value)!;
            const on = s.typeface === value;
            return (
              <button
                key={value}
                type="button"
                className={clsx(styles.typeface, on && styles.typefaceOn)}
                aria-pressed={on}
                onClick={() => void updateReadingSettings({ typeface: value })}
              >
                <span className={styles.typefaceSample} style={{ fontFamily: READING_FONT_FAMILIES[value] }}>
                  Ag
                </span>
                <span>{tx(face.short)}</span>
              </button>
            );
          })}
        </div>
      </div>
      <div className={styles.fieldRow}>
        <span className={styles.fieldLabel}>
          <T>Text size</T>
        </span>
        <span className={styles.sizeStepper}>
          <button
            type="button"
            className={clsx(styles.sizeButton, styles.sizeSmaller)}
            aria-label={tx("Smaller text")}
            {...tooltipAttrs(tx("Smaller text"), undefined, true)}
            disabled={s.fontSize <= READING_LIMITS.fontSize.min}
            onClick={() => step(-1)}
          >
            A
          </button>
          <span className={styles.sizeValue} aria-live="polite">
            {tx`${s.fontSize} px`}
          </span>
          <button
            type="button"
            className={clsx(styles.sizeButton, styles.sizeLarger)}
            aria-label={tx("Larger text")}
            {...tooltipAttrs(tx("Larger text"), undefined, true)}
            disabled={s.fontSize >= READING_LIMITS.fontSize.max}
            onClick={() => step(1)}
          >
            A
          </button>
        </span>
      </div>
      <div className={styles.field}>
        <span className={styles.fieldLabel}>
          <T>Line spacing</T>
        </span>
        <SegmentedControl
          className={styles.segments}
          aria-label="Line spacing"
          value={spacing === undefined ? null : String(spacing)}
          options={READING_LINE_SPACINGS.map((o) => ({
            value: String(o.value),
            label: o.label,
          }))}
          onChange={(v) => void updateReadingSettings({ lineHeight: Number(v) })}
        />
      </div>
      <div className={styles.field}>
        <span className={styles.fieldLabel}>
          <T>Page width</T>
        </span>
        <SegmentedControl
          className={styles.segments}
          aria-label="Page width"
          value={width === undefined ? null : String(width)}
          options={READING_PAGE_WIDTHS.map((o) => ({
            value: String(o.value),
            label: o.label,
          }))}
          onChange={(v) => void updateReadingSettings({ pageWidth: Number(v) })}
        />
      </div>
      <Toggle
        className={styles.contentsToggle}
        checked={contentsShown}
        disabled={!hasHeadings}
        onChange={() => void toggleContents(tabId)}
        label={<T>Contents sidebar</T>}
        aria-label="Contents sidebar"
      />
      <div className={styles.popoverFooter}>
        <button type="button" className={styles.footerButton} onClick={() => void resetReadingSettings()}>
          <T>Reset to defaults</T>
        </button>
        <button
          type="button"
          className={clsx(styles.footerButton, styles.footerLink)}
          onClick={() => {
            onClose();
            void executeAction("file.settings", READING_SETTINGS_PAGE);
          }}
        >
          <T>All reading settings</T>
        </button>
      </div>
    </div>
  );
}

/**
 * The Read view's toolbar buttons: Contents (shows or hides the sidebar) and Aa (the reading
 * settings popover).
 */
export function ReadingActions({ tabId }: { tabId: string }) {
  const contentsShown = useContentsShown(tabId);
  const hasHeadings = useReadingView((v) => (v.entries[tabId] ?? 0) > 0);
  const [open, setOpen] = useState(false);
  const aa = useRef<HTMLButtonElement>(null);
  return (
    <>
      <IconButton
        icon="contents"
        iconSize={16}
        size="small"
        title="Contents"
        pressed={contentsShown}
        disabled={!hasHeadings}
        onClick={() => void toggleContents(tabId)}
      />
      <button
        ref={aa}
        type="button"
        className={clsx(styles.aaButton, open && styles.aaButtonOpen)}
        aria-label={tx("Reading settings")}
        aria-haspopup="dialog"
        aria-expanded={open}
        {...tooltipAttrs(tx("Reading settings"), undefined, true)}
        onClick={() => setOpen((v) => !v)}
      >
        Aa
      </button>
      <Popup
        open={open}
        onClose={() => setOpen(false)}
        anchor={aa}
        placement="bottom-end"
        offset={6}
        role="dialog"
        aria-label="Reading settings"
        trapFocus
        autoFocus
        restoreFocus
      >
        <ReadingPopover tabId={tabId} onClose={() => setOpen(false)} />
      </Popup>
    </>
  );
}
