/** What happens to a factory at work on this computer when OpenIDEA quits, once the person has said it. */
import { commands } from "@/platform/ipc";
import { useProject } from "@/platform/project";

export type WhenQuitting = "ask" | "keepRunning" | "pause";

const CHOICES: readonly WhenQuitting[] = ["ask", "keepRunning", "pause"];

const choiceIn = (settings: unknown): WhenQuitting => {
  const stored = (settings as { factory?: { whenQuitting?: string } } | null)?.factory?.whenQuitting;
  return CHOICES.find((c) => c === stored) ?? "ask";
};

export const whenQuitting = (): WhenQuitting => choiceIn(useProject.getState().settings);
export const useWhenQuitting = (): WhenQuitting => useProject((s) => choiceIn(s.settings));

/** Rejects with the reason when the setting could not be saved. */
export async function setWhenQuitting(choice: WhenQuitting): Promise<void> {
  if (whenQuitting() === choice) return;
  const r = await commands.settingsSet("global", "factory.whenQuitting", JSON.stringify(choice));
  if (r.status === "error") throw new Error(r.error.message);
  useProject.setState({ settings: r.data });
}
