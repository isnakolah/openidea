import { editorService, type EditorInput } from "@/workbench/contributions";
import { DiffEditor } from "./DiffEditor";
import type { DiffData } from "./diffInput";
import { LeftOutLine, usePlanCounter } from "./LeftOutLine";

export function DiffEditorTab({ input }: { input: EditorInput }) {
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
      />
    </>
  );
}
