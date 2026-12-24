/** Around every page on the way to a factory: the keyboard starts on its first control, and one stroke goes on. */
import { useCallback, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { hasPrimaryModifier } from "@/platform/keymap";
import { usePaneShown } from "@/workbench/contributions";
import { isNowhere, landOn, useKeyboardFromTab } from "../../shared/pageFocus";

/** The control that has the keyboard when the page opens. */
export const FIRST = { "data-page-first": "" } as const;
/** The control that ⌘↵ presses, wherever the focus is on the page. */
export const GO = { "data-setup-go": "", "aria-keyshortcuts": "Meta+Enter" } as const;

interface PageFrameProps {
  className?: string;
  /** What the page shows; when that changes, a focus that was lost with it lands again. */
  moment: string;
  /** How far the setup is, for what looks the page up. */
  phase?: string;
  pageRef?: (page: HTMLElement | null) => void;
  children: ReactNode;
}

export function PageFrame({ className, moment, phase, pageRef, children }: PageFrameProps) {
  const page = useRef<HTMLDivElement>(null);
  const shown = usePaneShown();
  const take = useCallback(
    (el: HTMLDivElement | null) => {
      page.current = el;
      pageRef?.(el);
    },
    [pageRef],
  );
  useKeyboardFromTab(page);
  useLayoutEffect(() => {
    if (shown && isNowhere(page.current)) landOn(page.current);
  }, [moment, shown]);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Enter" || !hasPrimaryModifier(e.nativeEvent) || e.nativeEvent.isComposing) return;
    // What is typed in a popover or a dialog comes by here too, though it is drawn elsewhere.
    const target = e.target as HTMLElement;
    if (!page.current?.contains(target) || target.closest('[role="dialog"]')) return;
    e.preventDefault();
    e.stopPropagation();
    if (!e.repeat) page.current.querySelector<HTMLElement>("[data-setup-go]")?.click();
  };
  return (
    // The page takes a press on its empty space, so that the stroke still finds it.
    <div ref={take} className={className} data-setup={phase} tabIndex={-1} onKeyDown={onKeyDown}>
      {children}
    </div>
  );
}
