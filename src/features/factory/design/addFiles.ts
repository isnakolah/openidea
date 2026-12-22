/** Files that become designs: pictures and pages picked from the disk or dropped from the project. */
import { open } from "@/platform/dialog";
import { tx } from "@/platform/i18n";
import { notifications } from "@/workbench/contributions";
import { change } from "./state";

const EXTENSIONS = ["html", "htm", "svg", "png", "jpg", "jpeg", "webp", "gif"];

export const isDesignFile = (path: string) => EXTENSIONS.includes(path.slice(path.lastIndexOf(".") + 1).toLowerCase());

export async function addPaths(paths: readonly string[]): Promise<void> {
  const designs = paths.filter(isDesignFile);
  if (designs.length) await change({ type: "designAdd", paths: designs });
  else
    notifications().notify({
      level: "warning",
      title: tx("The design book takes pages (HTML) and pictures"),
      userInitiated: true,
    });
}

export async function addFiles(): Promise<void> {
  try {
    const picked = await open({
      multiple: true,
      title: tx("Add Designs"),
      filters: [{ name: tx("Pages and pictures"), extensions: EXTENSIONS }],
    });
    if (picked?.length) await addPaths(picked);
  } catch (e) {
    notifications().notify({ level: "error", title: tx("The files could not be picked"), body: String(e) });
  }
}
