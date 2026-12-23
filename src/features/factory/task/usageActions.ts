/** The Usage view of a task and what can be asked of it. */
import { createElement } from "react";
import { registerActions, type Action } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { copyText, lazyComponent } from "@/ui";
import { notifications } from "@/workbench/contributions";
import { factoryClient } from "../client";
import { taskName } from "../shared/names";
import { act, loadTask, refused, useFactory } from "../store";
import { openTaskSubView, registerTaskSubView } from "./taskViews";
import { short, tokensOf, turnsOf } from "./usage";
import { setUsageView } from "./usageView";
import { listed } from "./usageWords";

const field = (arg: unknown, key: string): unknown =>
  typeof arg === "object" && arg !== null ? (arg as Record<string, unknown>)[key] : undefined;

/** The task named by the call, or the open one. */
const taskIn = (arg: unknown): number | null => {
  const task = field(arg, "task");
  return typeof task === "number" ? task : useFactory.getState().openTask;
};

async function copyTrace(task: number): Promise<void> {
  try {
    await copyText(await factoryClient().taskTrace(task));
    notifications().notify({
      level: "info",
      title: "The trace is copied in OpenTelemetry format.",
      key: "factory-trace-copied",
      system: false,
      userInitiated: true,
    });
  } catch (e) {
    refused("The trace could not be copied", e);
  }
}

const setServers = (task: number, off: readonly string[]) => act({ type: "setTaskServers", task, off: [...off] });

/** Turns servers off for one task and offers to take that back; without `names` all are on again. */
async function turnServers(task: number, names: readonly string[]): Promise<void> {
  const before = (await loadTask(task)).usage?.serversOff ?? [];
  const off = names.length > 0 ? [...new Set([...before, ...names])] : [];
  if (!(await setServers(task, off))) return;
  const servers = listed(names.length > 0 ? names : before);
  if (!servers) return;
  const name = taskName(task);
  notifications().notify({
    level: "info",
    title: names.length > 0 ? tx`Off for ${name}: ${servers}.` : tx`On again for ${name}: ${servers}.`,
    body: "It takes effect with each agent's next turn.",
    key: `factory-servers-${task}`,
    system: false,
    userInitiated: true,
    actions: [{ label: "Undo", undo: true, run: () => void setServers(task, before) }],
  });
}

const action = (a: Omit<Action, "category" | "when" | "enabled">): Action => ({
  category: "Software Factory",
  when: "projectOpen",
  enabled: ({ arg }) => taskIn(arg) !== null,
  ...a,
});

export function activateUsage(): () => void {
  const page = lazyComponent(() => import("./UsagePage").then((m) => m.UsagePage));
  const disposers = [
    registerTaskSubView({
      id: "usage",
      count: ({ usage }) => {
        const all = usage ? tokensOf(turnsOf(usage.sessions)).all : 0;
        return all > 0 ? short(all) : null;
      },
      render: ({ detail }) => createElement(page, { detail }),
    }),
    registerActions([
      action({
        id: "factory.usage.open",
        title: "Show Task Usage",
        description: "Shows what used the tokens, the time and the computer in the open task.",
        keywords: ["tokens", "cost", "context", "spend"],
        run: async ({ arg }) => {
          const task = taskIn(arg);
          if (task === null) return;
          setUsageView(task, { trace: false });
          await openTaskSubView(task, "usage");
        },
      }),
      action({
        id: "factory.usage.trace",
        title: "Open Task Trace",
        description: "Shows every turn and tool call of the open task on a timeline.",
        keywords: ["timeline", "waterfall", "opentelemetry"],
        run: async ({ arg }) => {
          const task = taskIn(arg);
          if (task === null) return;
          setUsageView(task, { trace: true });
          await openTaskSubView(task, "usage");
        },
      }),
      action({
        id: "factory.usage.copyTrace",
        title: "Copy Trace as OpenTelemetry",
        description: "Copies the sessions of the open task as OpenTelemetry spans.",
        icon: "copy",
        run: async ({ arg }) => {
          const task = taskIn(arg);
          if (task !== null) await copyTrace(task);
        },
      }),
      action({
        // `{ task, servers }`; without servers all are on again.
        id: "factory.usage.servers",
        title: "Turn MCP Servers Off for a Task",
        hidden: true,
        run: async ({ arg }) => {
          const task = taskIn(arg);
          const servers = field(arg, "servers");
          if (task === null) return;
          await turnServers(
            task,
            Array.isArray(servers) ? servers.filter((s): s is string => typeof s === "string") : [],
          );
        },
      }),
    ]),
  ];
  return () => disposers.reverse().forEach((d) => d());
}
