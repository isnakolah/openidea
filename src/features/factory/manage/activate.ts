import { createElement } from "react";
import { executeAction, registerActions, type Action } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import type { MemoryHit } from "@/platform/ipc";
import {
  registerEditorKind,
  registerOverlay,
  registerSearchCategory,
  registerStatusItem,
  type SearchCategory,
} from "@/workbench/contributions";
import { openWorkView, registerWorkView } from "../board/workViews";
import { factoryClient } from "../client";
import { useFactory } from "../store";
import { healthDot } from "./healthNumbers";
import { HealthView } from "./Health";
import { ManageTab, SECTION_TITLES } from "./ManageTab";
import { ManageOverlays } from "./Overlays";
import { openHit } from "./search";
import { useSkills } from "./Skills";
import { SpendStatus } from "./SpendStatus";
import {
  MANAGE_TAB,
  openSection,
  SECTIONS,
  sectionOf,
  showPopup,
  useManage,
  useSection,
  type EditRequest,
  type SectionId,
} from "./state";
import { showWorkspaceOf } from "./Versions";

const CATEGORY = "Software Factory";
const has = () => !!useFactory.getState().factory;
const field = (arg: unknown, name: string) => (arg as Record<string, unknown> | undefined)?.[name];

const KEYWORDS: Record<SectionId, string[]> = {
  usage: ["cost", "spend", "memory", "disk", "processor", "clean up", "record"],
  team: ["models", "builders", "testers", "lead", "effort"],
  edits: ["manual", "unassigned", "my changes"],
  versions: ["restore", "roll back", "recreate", "worktree", "cleanup"],
  retro: ["review", "proposals", "what went wrong"],
  access: ["grants", "permissions", "ledger", "revoke"],
  skills: ["skill", "update", "conflict"],
  sources: ["github", "jira", "issues", "refresh"],
};

const NAMES: Record<SectionId, string> = {
  usage: "Show Limits and Use of the Factory",
  team: "Show the Factory's Team and Models",
  edits: "Show Your Unassigned Edits",
  versions: "Show Versions and Workspaces",
  retro: "Show the Retrospective",
  access: "Show Access Given in the Factory",
  skills: "Show the Factory's Skills",
  sources: "Show the Factory's Sources",
};

const factoryAction = (a: Omit<Action, "category" | "when" | "enabled">): Action => ({
  category: CATEGORY,
  when: "projectOpen",
  enabled: has,
  ...a,
});

/** The hits of the last answer, so that a chosen row opens without a second search. */
let found: MemoryHit[] = [];

/** "History" in Search Everywhere: the same search as the popup, in its own tab. */
const history: SearchCategory = {
  id: "plugin:factory:history",
  title: "History",
  search: async (_request, query, limit) => {
    if (!has() || !query.trim()) return { items: [], hasMore: false };
    found = await factoryClient().search({
      text: query.trim(),
      task: null,
      person: null,
      sinceMs: null,
      untilMs: null,
      version: null,
    });
    return {
      items: found.slice(0, limit).map((h) => ({
        id: h.id,
        title: h.text,
        description: [h.who, h.task === null ? null : `#${h.task} ${h.taskTitle ?? ""}`.trim(), ...h.why]
          .filter(Boolean)
          .join(" · "),
        target: { kind: "command", value: { id: "factory.manage.hit", arg: h.id } },
      })),
      hasMore: found.length > limit,
    };
  },
  command: (id) =>
    id === "factory.manage.hit"
      ? {
          id,
          title: "Open in the Factory's History",
          hidden: true,
          run: async ({ arg }) => {
            const hit = found.find((h) => h.id === arg);
            if (hit) await openHit(hit);
          },
        }
      : undefined,
};

/** Offered in Search Everywhere only where there is a factory to search. */
function offerHistory(): () => void {
  let dispose: (() => void) | null = null;
  const update = () => {
    if (has() && !dispose) dispose = registerSearchCategory(history);
    else if (!has() && dispose) {
      dispose();
      dispose = null;
    }
  };
  update();
  const off = useFactory.subscribe(update);
  return () => {
    off();
    dispose?.();
  };
}

export function activateManage(): () => void {
  const disposers = [
    registerEditorKind({
      kind: MANAGE_TAB,
      component: ManageTab,
      title: () => tx("Factory"),
      icon: () => "hot-reload",
      restorable: true,
    }),
    registerOverlay({ id: MANAGE_TAB, component: ManageOverlays }),
    registerWorkView({ id: "health", dot: healthDot, render: () => createElement(HealthView) }),
    registerStatusItem({
      id: "factory.spend",
      title: "Factory limits",
      align: "right",
      priority: 58,
      component: SpendStatus,
    }),
    offerHistory(),
    useFactory.subscribe((s, before) => {
      if (s.factory?.projectId !== before.factory?.projectId)
        useSkills.setState({ skills: null, error: null, open: null });
    }),
    registerActions([
      factoryAction({
        id: "factory.limits.open",
        title: "Show Factory Limits",
        description: "What the project uses of this computer, the plan and the budget, and what waits for room.",
        keywords: ["cost", "spend", "memory", "disk", "processor", "plan", "queue"],
        run: () => showPopup("limits"),
      }),
      factoryAction({
        id: "factory.manage.open",
        title: "Manage the Factory",
        keywords: ["settings", "limits", "versions", "skills"],
        run: ({ arg }) =>
          openSection(field(arg, "section") === undefined ? useSection.getState().section : sectionOf(arg)),
      }),
      ...SECTIONS.map((section) =>
        factoryAction({
          id: `factory.manage.${section}`,
          title: NAMES[section],
          icon: SECTION_TITLES[section].icon,
          keywords: KEYWORDS[section],
          run: ({ arg }) => {
            const task = field(arg, "task");
            if (section === "versions" && typeof task === "number") showWorkspaceOf(task);
            const skill = field(arg, "skill");
            if (section === "skills" && typeof skill === "string") useSkills.setState({ open: skill });
            // Beside the plan it looks back on.
            if (section === "retro") return void executeAction("factory.plan.retro");
            return openSection(section);
          },
        }),
      ),
      factoryAction({
        id: "factory.health.open",
        title: "Show the Factory's Health",
        description: "What keeps going wrong, what the Lead suggests and what earlier changes did.",
        icon: "shield-check",
        keywords: ["suggestions", "learned", "lessons", "rules", "failures", "restarts"],
        run: () => openWorkView("health"),
      }),
      factoryAction({
        id: "factory.manage.memory",
        title: "Search the Factory's History…",
        icon: "search",
        keywords: ["memory", "find", "conversation", "transcript", "decision"],
        run: ({ arg }) => {
          const text = field(arg, "text");
          useManage.setState({ popup: "memory", query: typeof text === "string" ? text : "" });
        },
      }),
      factoryAction({
        id: "factory.manage.delegation",
        title: "What You Delegated to the Lead",
        keywords: ["protected", "allowed", "decide", "permissions"],
        run: () => showPopup("delegation"),
      }),
      factoryAction({
        id: "factory.manage.ledger",
        title: "Access the Lead Has Given",
        keywords: ["grants", "revoke", "permissions"],
        run: () => showPopup("access"),
      }),
      factoryAction({
        id: "factory.manage.cleanUp",
        title: "Clean Up Finished Work…",
        keywords: ["disk", "worktree", "cache"],
        run: () => useManage.setState({ cleaning: true }),
      }),
      factoryAction({
        id: "factory.manage.restore",
        title: "Restore a Version",
        hidden: true,
        run: ({ arg }) => {
          const version = field(arg, "version");
          if (typeof version === "number") useManage.setState({ restore: version });
        },
      }),
      {
        // Setup edits its review with the same forms before there is a factory.
        id: "factory.manage.edit",
        title: "Edit the Factory's Settings",
        hidden: true,
        run: ({ arg }) => useManage.setState({ edit: arg as EditRequest }),
      },
    ]),
  ];
  return () => disposers.reverse().forEach((d) => d());
}
