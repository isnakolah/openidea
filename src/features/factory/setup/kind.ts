import { FACTORY_KIND, registerProjectKind } from "@/workbench/contributions";
import { FactoryPane } from "./NewFactory";

/** The factory among the kinds of New Project; the New Project window registers it without the rest of the feature. */
export const registerFactoryKind = () =>
  registerProjectKind({
    id: FACTORY_KIND,
    group: "Software Factory",
    label: "Factory Project",
    icon: "hot-reload",
    order: 10,
    keywords: ["software factory", "agents", "team", "idea", "game", "godot"],
    component: FactoryPane,
  });
