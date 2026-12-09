/**
 * What happens in a checkout this window keeps in the background (a run ends, a debug session
 * pauses): told as a notification that offers to switch there.
 */
import { tx } from "@/platform/i18n";
import { commands, onIdeEvent, type CheckoutActivity } from "@/platform/ipc";
import { basename } from "@/platform/project";
import { notifications } from "@/workbench/contributions";
import { switchCheckout } from "@/workbench/switchCheckout";

async function runName(run: number): Promise<string> {
  const runs = await commands.runList().catch(() => []);
  return runs.find((r) => r.id === run)?.name ?? tx("Run");
}

async function notify(root: string, activity: CheckoutActivity) {
  const checkout = basename(root);
  const switchThere = { label: tx`Switch to ${checkout}`, run: () => void switchCheckout(root) };
  if (activity.kind === "runExited") {
    const name = await runName(activity.run);
    const code = activity.code;
    const failed = code != null && code !== 0;
    notifications().notify({
      level: failed ? "warning" : "info",
      group: "tools",
      key: `checkout:${root}:run:${activity.run}`,
      title: failed ? tx`'${name}' exited with code ${code} in ${checkout}` : tx`'${name}' finished in ${checkout}`,
      actions: [switchThere],
    });
  } else {
    const name = activity.name || tx("Debug");
    notifications().notify({
      level: "info",
      group: "tools",
      key: `checkout:${root}:debug:${activity.session}`,
      title: tx`'${name}' paused in ${checkout}`,
      body: activity.reason,
      sticky: true,
      actions: [switchThere],
    });
  }
}

export function installCheckoutActivity(): () => void {
  return onIdeEvent("checkoutActivity", (e) => void notify(e.root, e.activity));
}
