/** Whether this computer is kept awake (System Settings › Keep the computer awake), as the backend last said. */
import { create } from "zustand";
import { call, commands, isTauri, onIdeEvent, type KeepAwakeStatus } from "./ipc";

export const useKeepAwake = create<{ status: KeepAwakeStatus | null }>(() => ({ status: null }));

export async function loadKeepAwake(): Promise<void> {
  if (!isTauri()) return;
  // A server that a browser is connected to has no such command.
  const status = await call(commands.keepAwakeStatus()).catch(() => null);
  useKeepAwake.setState({ status });
}

/** Keeps the status current until disposed. */
export function followKeepAwake(): () => void {
  void loadKeepAwake();
  return onIdeEvent("keepAwakeChanged", () => void loadKeepAwake());
}
