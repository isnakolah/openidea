import { executeAction } from "@/platform/actions";
import { useKeepAwake } from "@/platform/keepAwake";
import { IconButton } from "@/ui";

const WORDS = {
  working: {
    closed: "Keeping the computer awake: agents or tasks are running. Stays awake with the lid closed.",
    open: "Keeping the computer awake: agents or tasks are running. Closing the lid puts it to sleep.",
  },
  open: {
    closed: "Keeping the computer awake: OpenIDEA is open. Stays awake with the lid closed.",
    open: "Keeping the computer awake: OpenIDEA is open. Closing the lid puts it to sleep.",
  },
} as const;
const LOW =
  "The battery is low, so the computer may go to sleep. It is kept awake again when it has power or is charged above 25%.";

/** Shown while the computer is kept awake, and while a low battery prevents that. */
export function KeepAwakeStatus() {
  const status = useKeepAwake((s) => s.status);
  if (!status?.reason && !status?.lowBattery) return null;
  const words = status.reason ? WORDS[status.reason][status.lidClosed ? "closed" : "open"] : LOW;
  return (
    <IconButton
      icon={status.reason ? "sun" : "moon"}
      size="small"
      title={words}
      onClick={() => void executeAction("file.settings", "general")}
    />
  );
}
