/** The tab the sections had of their own: one that was kept leads on to the Factory view, and closes itself. */
import { useEffect } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import { Button, EmptyState, Spinner } from "@/ui";
import { maybeEditorService, type EditorInput } from "@/workbench/contributions";
import { makeTitle, useProjectName } from "../setup/page/names";
import { useFactory } from "../store";
import { partOf, sectionOf } from "./sections";
import { openSection } from "./state";

async function goOn({ key, data }: EditorInput): Promise<void> {
  await openSection(sectionOf(data), partOf(data));
  await maybeEditorService()?.closeInput?.(key);
}

export function ManageTab({ input }: { input: EditorInput }) {
  const tx = useTx();
  const project = useProjectName();
  const factory = useFactory((s) => s.factory);
  const ready = !!factory;
  useEffect(() => {
    if (ready) void goOn(input);
  }, [ready, input]);
  if (factory === undefined)
    return (
      <EmptyState title="Reading the factory…">
        <Spinner size={14} />
      </EmptyState>
    );
  if (factory === null)
    return (
      <EmptyState
        title="This project has no factory"
        actions={
          <Button variant="primary" onClick={() => void executeAction("factory.setup.enable")}>
            {project ? makeTitle(project) : tx("Make This Project a Factory")}
          </Button>
        }
      />
    );
  return null;
}
