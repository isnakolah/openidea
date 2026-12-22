import { RadioGroup } from "@/ui";
import { refused } from "../store";
import { setWhenQuitting, useWhenQuitting } from "./quitChoice";

/** Settings › Software Factory: what the quit dialog asked once. */
export function WhenQuitting() {
  return (
    <RadioGroup
      aria-label="When you quit while the team is at work on this computer"
      value={useWhenQuitting()}
      onChange={(choice) => void setWhenQuitting(choice).catch((e) => refused("The setting was not saved", e))}
      options={[
        { value: "ask", label: "Ask", detail: "Your answer is then remembered here." },
        {
          value: "keepRunning",
          label: "Keep it running in the background",
          detail: "The team goes on until you open OpenIDEA again, log out or restart the computer.",
        },
        {
          value: "pause",
          label: "Pause it, then quit",
          detail: "The current step finishes and the work is saved. The team starts again when you open the project.",
        },
      ]}
    />
  );
}
