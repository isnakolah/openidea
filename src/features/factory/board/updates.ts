import type { Briefing } from "@/platform/ipc";

/** What the Lead said then, in a line. */
export const briefly = (b: Briefing) => [...b.now, ...b.needsYou].map((l) => l.text).join(" ");
