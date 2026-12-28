import { createElement } from "react";
import { registerActions, type Action } from "@/platform/actions";
import { t, tx } from "@/platform/i18n";
import type { MemoryHit } from "@/platform/ipc";
import {
  provideUnsavedEdits,
  registerEditorKind,
  registerOverlay,
  registerSearchCategory,
  registerStatusItem,
  type SearchCategory,
} from "@/workbench/contributions";
import { registerWorkView } from "../board/workViews";
import { factoryClient } from "../client";
import { wordedAs } from "../shared/hostWords";
import { taskName, withNames, withoutName } from "../shared/names";
import { useFactory } from "../store";
import { registerAccess } from "./AccessPage";
import { settleUnsaved } from "./closing";
import { registerEdits } from "./Edits";
import { FactoryView } from "./FactoryView";
import { registerHealth } from "./Health";
import { ManageTab } from "./ManageTab";
import { ManageOverlays } from "./Overlays";
import { hasUnsaved } from "./saving";
import { registerRepositories } from "./repositories/Repositories";
import { followNetwork } from "./repositories/model";
import { openHit } from "./search";
import { iconOfSection, partOf } from "./sections";
import { registerSkills, useSkills } from "./Skills";
import { sourceActions } from "./sourceActions";
import { registerSources } from "./Sources";
import { SpendStatus } from "./SpendStatus";
import {
  keepSection,
  MANAGE_TAB,
  openSection,
  sectionOf,
  showLimits,
  showSection,
  useManage,
  useSection,
  type EditRequest,
} from "./state";
import { registerTeam } from "./TeamPage";
import { registerLimits } from "./Usage";
import { registerVersions } from "./Versions";

const CATEGORY = "Software Factory";
const has = () => !!useFactory.getState().factory;
const field = (arg: unknown, name: string) => (arg as Record<string, unknown> | undefined)?.[name];

/** Every id that opens a section: `factory.manage.<name>`. Shortcuts are bound to the older names too. */
const DOORS: Readonly<Record<string, { title: string; keywords?: string[]; hidden?: boolean }>> = {
  usage: {
    title: "Show Limits and Use of the Factory",
    keywords: ["cost", "spend", "memory", "disk", "processor", "clean up", "record"],
  },
  team: {
    title: "Show the Factory's Team and Models",
    keywords: ["models", "builders", "testers", "lead", "effort", "delegation"],
  },
  repos: {
    title: "Show the Factory's Repositories",
    keywords: ["repository", "connections", "neighbours", "network", "owner"],
  },
  edits: { title: "Show Your Unassigned Edits", keywords: ["manual", "unassigned", "my changes"] },
  versions: {
    title: "Show Versions and Workspaces",
    keywords: ["restore", "roll back", "recreate", "worktree", "cleanup"],
  },
  retro: { title: "Show the Retrospective", keywords: ["review", "proposals", "looking back", "what went wrong"] },
  access: {
    title: "Show Access Given in the Factory",
    keywords: ["grants", "permissions", "ledger", "revoke"],
  },
  skills: { title: "Show the Factory's Skills", keywords: ["skill", "update", "conflict"] },
  sources: { title: "Show the Factory's Sources", keywords: ["github", "jira", "issues", "refresh"] },
  // The sections' own names, for those who go by them.
  limits: { title: "Show Limits and Use of the Factory", hidden: true },
  health: { title: "Show the Factory's Health", hidden: true },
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
        description: [
          h.who,
          h.task === null ? null : `${taskName(h.task)} ${withoutName(taskName(h.task), h.taskTitle ?? "")}`.trim(),
          ...h.why.map((why) => withNames(wordedAs("found", why))),
        ]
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
  registerLimits();
  registerTeam();
  registerRepositories();
  registerAccess();
  registerEdits();
  registerVersions();
  registerSkills();
  registerSources();
  const disposers = [
    registerHealth(),
    keepSection(),
    followNetwork(),
    provideUnsavedEdits({ has: hasUnsaved, settle: settleUnsaved }),
    registerEditorKind({
      kind: MANAGE_TAB,
      component: ManageTab,
      title: () => tx("Factory"),
      icon: () => "hot-reload",
      restorable: true,
    }),
    registerOverlay({ id: MANAGE_TAB, component: ManageOverlays }),
    registerWorkView({
      id: "health",
      count: ({ healthWaiting = 0 }) => healthWaiting,
      tip: ({ healthWaiting = 0 }) =>
        healthWaiting > 0
          ? t("factory.view.suggestions", { count: healthWaiting })
          : tx("Health, limits, team and versions"),
      named: () => showSection("health"),
      render: () => createElement(FactoryView),
    }),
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
    registerActions(sourceActions),
    registerActions([
      factoryAction({
        id: "factory.limits.open",
        title: "Show Factory Limits",
        description: "What the project uses of this computer, the plan and the budget, and what waits for room.",
        keywords: ["cost", "spend", "memory", "disk", "processor", "plan", "queue"],
        // `{ anchor? }`: the element the popup opens at.
        run: ({ arg }) => showLimits(field(arg, "anchor")),
      }),
      factoryAction({
        id: "factory.manage.open",
        title: "Manage the Factory",
        // Where "factory" leads in a project that has one.
        rank: 1,
        keywords: ["settings", "limits", "versions", "skills"],
        run: ({ arg }) =>
          field(arg, "section") === undefined
            ? openSection(useSection.getState().section)
            : openSection(sectionOf(arg), partOf(arg)),
      }),
      ...Object.entries(DOORS).map(([name, { title, keywords, hidden }]) =>
        factoryAction({
          id: `factory.manage.${name}`,
          title,
          icon: iconOfSection(sectionOf(name)),
          keywords,
          hidden,
          run: ({ arg }) => {
            const task = field(arg, "task");
            if (name === "versions" && typeof task === "number") return openSection("versions", "workspace", task);
            const repository = field(arg, "repository");
            if (name === "repos") return openSection("repos", typeof repository === "string" ? repository : null);
            const skill = field(arg, "skill");
            if (name === "skills" && typeof skill === "string") useSkills.setState({ open: skill });
            return openSection(sectionOf(name), partOf(name));
          },
        }),
      ),
      factoryAction({
        id: "factory.health.open",
        title: "Show the Factory's Health",
        description: "What keeps going wrong, what the Lead suggests and what earlier changes did.",
        icon: iconOfSection("health"),
        keywords: ["suggestions", "learned", "lessons", "rules", "failures", "restarts"],
        run: () => openSection("health"),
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
        run: () => openSection("team"),
      }),
      factoryAction({
        id: "factory.manage.ledger",
        title: "Access the Lead Has Given",
        keywords: ["grants", "revoke", "permissions"],
        run: () => openSection("access"),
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
