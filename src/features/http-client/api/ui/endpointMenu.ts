/** The commands of one or several endpoints, wherever they are right-clicked. */
import { tx } from "@/platform/i18n";
import { shortcutLabel } from "@/platform/keymap";
import type { MenuItem } from "@/ui";
import { editorService, maybeAgentsService, type EndpointEntry } from "@/workbench/contributions";
import { routeName } from "../cover";
import { addToFlow, buildFlowFor, buildGroup, createFlowFrom, fitsIn } from "../create";
import { openRequest } from "../open";
import { useApi } from "../project";
import { withoutFlow } from "../upkeep";
import { everyone } from "./RequestPanel";
import { sendEntry } from "./SendState";

/** What a group of endpoints offers: a controller, a feature folder, a module. */
export const groupMenu = (name: string, list: readonly EndpointEntry[]): MenuItem[] => [
  ...(useApi.getState().profiles.length
    ? [{ id: "everyone", label: "Run as Everyone", icon: "run", run: () => everyone(list, name) }]
    : []),
  { id: "create", label: "Create Flow", icon: "api-flow", run: () => void createFlowFrom(list) },
  ...(maybeAgentsService()
    ? [{ id: "claude", label: "Ask Claude to Cover It", icon: "agent-claude", run: () => void buildGroup(name, list) }]
    : []),
];

/** What an endpoint's row and its gutter icon offer. */
export const endpointMenu = (list: readonly EndpointEntry[]): MenuItem[] => {
  const one = list.length === 1 ? list[0]! : null;
  const flows = useApi.getState().flows;
  const fits = one ? fitsIn(one).map((f) => f.file) : [];
  const targets = [...fits, ...flows.filter((f) => !fits.includes(f))].slice(0, 8);
  const skipped = one && useApi.getState().setup?.withoutFlow?.includes(routeName(one));
  return [
    {
      id: "create",
      label: one ? "Create Flow" : tx`Create Flow from ${list.length} Endpoints`,
      icon: "api-flow",
      shortcut: shortcutLabel("http.createFlow"),
      run: () => void createFlowFrom(list),
    },
    ...(fits[0]
      ? [
          {
            id: "fit",
            label: tx`Add to “${fits[0].title}”`,
            verbatim: true,
            icon: "plus",
            run: () => void addToFlow(fits[0]!.path, list),
          },
        ]
      : []),
    ...(targets.length
      ? [
          {
            id: "add",
            label: "Add to Flow",
            icon: fits[0] ? undefined : "plus",
            submenu: targets.map((f) => ({
              id: f.path,
              label: f.title,
              verbatim: true,
              icon: "api-flow",
              run: () => void addToFlow(f.path, list),
            })),
          },
        ]
      : []),
    ...(maybeAgentsService() && one
      ? [{ id: "claude", label: "Ask Claude to Cover It", icon: "agent-claude", run: () => void buildFlowFor(one) }]
      : []),
    { kind: "separator" },
    ...(one
      ? [
          { id: "send", label: "Send", icon: "run", run: () => sendEntry(one) },
          { id: "debug", label: "Debug and Send", icon: "debug", run: () => sendEntry(one, true) },
          { id: "tab", label: "Open in Editor Tab", icon: "maximize", run: () => openRequest(one) },
        ]
      : []),
    ...(useApi.getState().profiles.length
      ? [{ id: "everyone", label: "Run as Everyone", icon: "api-person", run: () => everyone(list) }]
      : []),
    ...(one
      ? ([
          { kind: "separator" },
          {
            id: "handler",
            label: "Open Handler",
            icon: "edit-source",
            shortcut: shortcutLabel("project.open"),
            run: () =>
              void editorService().openFile(one.path, { selection: { line: one.line, col: one.col }, focus: true }),
          },
          {
            id: "without",
            label: "Doesn't Need a Flow",
            checked: !!skipped,
            run: () => void withoutFlow(routeName(one), !skipped),
          },
        ] satisfies MenuItem[])
      : []),
  ];
};
