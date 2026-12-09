/** Open in editor: a JSON document as a scratch file (`response.json`, `response_1.json`…). */
import { activeEditor } from "@/editor/api";
import { tx } from "@/platform/i18n";
import { call, commands, emitLocalIdeEvent } from "@/platform/ipc";
import { scratchesDir } from "@/platform/scratchesDir";
import { editorService, notifications } from "@/workbench/contributions";

export async function openJsonInEditor(text: string): Promise<void> {
  try {
    const dir = await scratchesDir();
    const names = new Set((await call(commands.fsReadDir(dir))).map((e) => e.name.toLowerCase()));
    let name = "response.json";
    for (let i = 1; names.has(name); i++) name = `response_${i}.json`;
    const path = `${dir}/${name}`;
    await call(commands.fsCreateFile(path));
    emitLocalIdeEvent({ type: "fsChanged", created: [path], modified: [], removed: [] });
    await editorService().openFile(path, { focus: true });
    const e = activeEditor();
    if (e?.ctx.path === path) e.view.dispatch({ changes: { from: 0, insert: text } });
  } catch (error) {
    notifications().notify({
      level: "error",
      title: tx("Couldn't open the JSON in the editor"),
      body: error instanceof Error ? error.message : String(error),
    });
  }
}
