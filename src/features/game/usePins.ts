/** The numbered pins of the task: what was sent and is open, then the drafts. */
import { useMemo } from "react";
import { useComments } from "./comments";
import type { ShownPin } from "./Picture";
import { isOpen, pinned } from "./pins";
import { usePlace } from "./source";

export function usePins(): ShownPin[] {
  const messages = usePlace((s) => s.detail?.messages);
  const drafts = useComments((s) => s.drafts);
  return useMemo(() => {
    const open = pinned(messages ?? []).filter(isOpen);
    return [
      ...open.map((m, i) => ({
        id: m.id,
        number: i + 1,
        place: { x: m.pin.x, y: m.pin.y },
        label: m.text,
        draft: false,
      })),
      ...drafts.map((d, i) => ({ id: d.id, number: open.length + i + 1, place: d.place, label: d.text, draft: true })),
    ];
  }, [messages, drafts]);
}
