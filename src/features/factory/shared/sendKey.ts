/** The key that sends, as Settings › Agents › Chat says; every other Enter begins a line. */
import type { KeyboardEvent } from "react";
import { formatBinding } from "@/platform/keymap";
import { useProject } from "@/platform/project";

const useSendWith = () => useProject((s) => s.settings?.agents?.sendWith ?? "enter");

/** That key as the keyboard has it. */
export const useSendKeyName = () => formatBinding(useSendWith() === "enter" ? "Enter" : "Mod+Enter");

export function useSendKey(): (e: KeyboardEvent) => boolean {
  const sendWith = useSendWith();
  return (e) => {
    if (e.key !== "Enter" || e.altKey || e.shiftKey || e.nativeEvent.isComposing) return false;
    return sendWith === "enter" || e.metaKey || e.ctrlKey;
  };
}
