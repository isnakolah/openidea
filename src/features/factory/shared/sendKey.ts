/** The key that sends, as Settings › Agents › Chat says; every other Enter begins a line. */
import type { KeyboardEvent } from "react";
import { useProject } from "@/platform/project";

export function useSendKey(): (e: KeyboardEvent) => boolean {
  const sendWith = useProject((s) => s.settings?.agents?.sendWith ?? "enter");
  return (e) => {
    if (e.key !== "Enter" || e.altKey || e.shiftKey || e.nativeEvent.isComposing) return false;
    return sendWith === "enter" || e.metaKey || e.ctrlKey;
  };
}
