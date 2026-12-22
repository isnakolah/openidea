import { useSyncExternalStore } from "react";
import { maybeEditorService } from "@/workbench/contributions";

const subscribe = (fn: () => void) => maybeEditorService()?.onActiveInputChange?.(fn) ?? (() => {});
const kind = () => maybeEditorService()?.activeInput?.()?.kind ?? null;

/** The kind of the editor tab in front: `factory.board`, `factory.plan`, `file`… */
export const useActiveTab = () => useSyncExternalStore(subscribe, kind);
