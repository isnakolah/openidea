/** Starting a silent Lead again, from wherever it is said that it doesn't answer. */
import { useRef, useState } from "react";
import { useTx } from "@/platform/i18n";
import type { FactorySnapshot } from "@/platform/ipc";
import { Button } from "@/ui";
import { writeInTalk } from "@/workbench/contributions";
import { talkId } from "../place/context";
import { act } from "../store";
import { isFixed, lead } from "./model";

/** On the model that was approved to stand in, else on its own. */
export function RestartLead({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const [busy, setBusy] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const who = lead(factory);
  if (!who || isFixed(factory)) return null;
  const setup = factory.team.find((r) => r.role === "lead");
  const model = setup?.fallback.find((m) => m !== who.model) ?? who.model ?? setup?.model;
  if (!model) return null;
  const restart = async () => {
    setBusy(true);
    const done = await act({
      type: "setModel",
      member: who.name,
      model,
      effort: null,
      reason: "The Lead was not answering",
    });
    setBusy(false);
    // The button goes with what it was about: the keyboard goes on in the message box.
    requestAnimationFrame(() => {
      if (document.activeElement !== document.body) return;
      if (done) writeInTalk(talkId());
      else button.current?.focus();
    });
  };
  return (
    <Button ref={button} size="small" disabled={busy} onClick={() => void restart()}>
      {tx`Restart the Lead on ${model}`}
    </Button>
  );
}
