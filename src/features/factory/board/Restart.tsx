/** Starting a silent Lead again, from wherever it is said that it doesn't answer. */
import { useState } from "react";
import { useTx } from "@/platform/i18n";
import type { FactorySnapshot } from "@/platform/ipc";
import { Button } from "@/ui";
import { act } from "../store";
import { isFixed, lead } from "./model";

/** On the model that was approved to stand in, else on its own. */
export function RestartLead({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const [busy, setBusy] = useState(false);
  const who = lead(factory);
  if (!who || isFixed(factory)) return null;
  const setup = factory.team.find((r) => r.role === "lead");
  const model = setup?.fallback.find((m) => m !== who.model) ?? who.model ?? setup?.model;
  if (!model) return null;
  const restart = async () => {
    setBusy(true);
    await act({ type: "setModel", member: who.name, model, effort: null, reason: "The Lead was not answering" });
    setBusy(false);
  };
  return (
    <Button size="small" disabled={busy} onClick={() => void restart()}>
      {tx`Restart the Lead on ${model}`}
    </Button>
  );
}
