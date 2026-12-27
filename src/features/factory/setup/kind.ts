import { FACTORY_KIND, registerProjectKind } from "@/workbench/contributions";
import { FactoryPane } from "./NewFactory";

/**
 * The factory among the kinds of New Project, first in its list and where it opens from Welcome; the New Project
 * window registers it without the rest of the feature.
 */
export const registerFactoryKind = () =>
  registerProjectKind({
    id: FACTORY_KIND,
    group: "Software Factory",
    label: "Say what you want built",
    icon: "hot-reload",
    order: 10,
    keywords: ["factory project", "software factory", "agents", "team", "idea", "build", "game", "godot"],
    component: FactoryPane,
  });
