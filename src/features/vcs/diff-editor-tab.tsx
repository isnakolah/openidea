import { editorService, type EditorInput } from "@/workbench/contributions";
import { hideAllToolWindows, useToolWindowLayout } from "@/workbench/toolwindows/store";
import { shortcutLabel } from "@/platform/keymap";
import { IconButton } from "@/ui";
import { DiffEditor } from "./DiffEditor";
import type { DiffData } from "./diffInput";
import { LeftOutLine, usePlanCounter } from "./LeftOutLine";

export function DiffEditorTab({ input }: { input: EditorInput }) {
  const maximized = useToolWindowLayout((state) => !!state.stashed && !Object.values(state.visible).some(Boolean));
  const data = input.data as DiffData;
  const counter = usePlanCounter(data);
  if (data.embedded) return <DiffEditor input={input} tabInput={input} />;
  return (
    <>
      <LeftOutLine data={data} />
      <DiffEditor
        input={input}
        tabInput={input}
        counterText={counter}
        onClose={() => void editorService().closeInput?.(input.key)}
        toolbarActions={
          <IconButton
            icon={maximized ? "minimize" : "maximize"}
            title={maximized ? "Restore Size" : "Maximize Editor"}
            shortcut={shortcutLabel("toolwindow.hideAll")}
            pressed={maximized}
            size="small"
            onClick={hideAllToolWindows}
          />
        }
      />
    </>
  );
}
