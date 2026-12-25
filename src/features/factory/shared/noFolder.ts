import { tx } from "@/platform/i18n";
import { notifications } from "@/workbench/contributions";

/** What was asked for is in repository `name`, which is not on this computer. */
export function noFolder(name: string): void {
  notifications().notify({
    level: "info",
    title: tx`${name} has no folder on this computer.`,
    userInitiated: true,
    system: false,
  });
}
