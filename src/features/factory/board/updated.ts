/** Says once that a factory from an earlier OpenIDEA was brought up to date. */
import { tx, useI18n } from "@/platform/i18n";
import { openExternalUrl } from "@/platform/openUrl";
import { notifications } from "@/workbench/contributions";
import { factoryClient } from "../client";
import { useFactory } from "../store";

/** Opening a project brings its tabs up first. */
const SETTLE_MS = 2000;

/** `copy` is the record as it was before. */
export function sayUpdated(copy: string) {
  notifications().notify({
    level: "info",
    key: "factory.updated",
    title: tx("This factory was updated. A copy of its record from before is kept."),
    body: tx`The team has a Committer now, which sorts the work into commits at each hand-over. The copy: ${copy}`,
    verbatim: true,
    system: false,
    actions: [
      {
        label: tx("What Is New"),
        run: () => {
          const language = useI18n.getState().locale.startsWith("zh") ? "zh" : "en";
          void openExternalUrl(`https://openidea.sh/${language}/guide/software-factory/updating`).catch(() => {});
        },
      },
    ],
  });
}

async function tell() {
  // A server from before this question has updated nothing.
  const copy = await factoryClient()
    .upgraded()
    .catch(() => null);
  if (copy !== null) sayUpdated(copy);
}

/** The host answers only once with the copy, so that no other window and no later start says it again. */
export function keepUpdatedSaid(): () => void {
  let asked: string | null = null;
  let settling: ReturnType<typeof setTimeout> | undefined;
  const look = () => {
    const { factory } = useFactory.getState();
    if (!factory?.host.connected || factory.projectId === asked) return;
    asked = factory.projectId;
    clearTimeout(settling);
    settling = setTimeout(() => void tell(), SETTLE_MS);
  };
  look();
  const off = useFactory.subscribe((s, before) => s.factory !== before.factory && look());
  return () => {
    clearTimeout(settling);
    off();
  };
}
