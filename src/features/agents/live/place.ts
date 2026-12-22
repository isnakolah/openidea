/** How a step is named above its page: the icon of where it happened, and what it is about. Pure. */
import { relativePath } from "@/platform/project";
import { fileIconName, type IconName } from "@/ui/icons";
import { fileName } from "../follow/model";
import type { Step, StepPlace } from "../follow/steps";
import { addressOf } from "./result";

const ICONS: Record<Exclude<StepPlace, "code" | "page">, IconName> = {
  find: "search",
  database: "database",
  build: "build-project",
  run: "run",
  terminal: "terminal",
  api: "api-flow",
  browser: "web",
  debug: "debug",
  commit: "commit",
  push: "git-push",
};

export interface PlaceName {
  icon: IconName;
  /** A file, an address or a request; null where the page itself says what it is about. */
  name: string | null;
  /** All of it, where `name` is short for more. */
  whole: string | null;
}

export function placeName(step: Step, root: string): PlaceName {
  if (step.place === "code" || step.place === "page") {
    const path = step.path ?? "";
    return { icon: fileIconName(fileName(path), path), name: fileName(path), whole: relativePath(root, path) };
  }
  const { title } = step.calls.at(-1)!;
  const name = step.place === "browser" ? (addressOf(step) ?? title) : step.place === "api" ? title : null;
  return { icon: ICONS[step.place], name, whole: name };
}
