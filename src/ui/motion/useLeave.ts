import { useEffect, useState } from "react";
import { calm } from "./engine";
import { TIME } from "./names";

/**
 * Keeps a thing mounted while it leaves, for what is animated by its own styles. In a `MotionGroup` nobody needs it:
 * there a copy leaves, and the thing itself is gone at once.
 */
export function useLeave(open: boolean, ms: number = TIME.base): { shown: boolean; leaving: boolean } {
  const [state, setState] = useState<"open" | "leaving" | "gone">(open ? "open" : "gone");
  if (open && state !== "open") setState("open");
  if (!open && state === "open") setState(calm() ? "gone" : "leaving");
  useEffect(() => {
    if (state !== "leaving") return;
    const timer = setTimeout(() => setState("gone"), ms);
    return () => clearTimeout(timer);
  }, [state, ms]);
  return { shown: state !== "gone", leaving: state === "leaving" };
}
