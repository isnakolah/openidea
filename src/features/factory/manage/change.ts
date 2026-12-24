import type { FactoryAction } from "@/platform/ipc";
import { act } from "../store";

/** Asks the factory for a change; `false` when it refused, which is shown. */
export const change = async (action: FactoryAction): Promise<boolean> => (await act(action)) !== null;
