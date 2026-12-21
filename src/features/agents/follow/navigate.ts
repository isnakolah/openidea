import { commands } from "@/bindings";
import { call } from "@/platform/ipc";
import { opensExternally } from "@/workbench/contributions";

/**
 * Whether Follow can show `path` in an editor tab: an existing file, not a folder, that the IDE
 * opens itself rather than handing it to another application. A file the agent deleted, hasn't
 * created yet or can't read would only open a "Cannot open file" tab.
 */
export function canOpen(path: string): Promise<boolean> {
  if (opensExternally(path)) return Promise.resolve(false);
  return call(commands.fsProbe(path)).then(
    () => true,
    () => false,
  );
}
