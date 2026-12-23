/** Settings › Software Factory: the owner's settings of this project's factory. */
import { useEffect, type ReactNode } from "react";
import { executeAction } from "@/platform/actions";
import { t } from "@/platform/i18n";
import type { FactorySnapshot } from "@/platform/ipc";
import { Button, EmptyState, Spinner, T } from "@/ui";
import { registerSettingsPages } from "@/workbench/contributions";
import { WhenQuitting } from "../shared/WhenQuitting";
import { MakeFactory } from "../setup/page/MakeFactory";
import { useFactory } from "../store";
import { DelegationView, PauseButton } from "./Delegation";
import { EditDialog } from "./EditDialog";
import { Section } from "./parts";
import { SkillsView } from "./Skills";
import { SourcesView } from "./Sources";
import { editInDialog, ensureFactory, useManage } from "./state";
import { TurnOffButton } from "./TurnOff";
import { Meters } from "./Usage";
import styles from "./manage.module.css";

const GROUP = "Software Factory";

/** The other pages lead to the one that makes the project a factory. */
const NoFactory = (): ReactNode => (
  <EmptyState
    title="This project has no factory"
    actions={<Button onClick={() => void executeAction("file.settings", "factory")}>Open Software Factory</Button>}
  >
    <T>Make it a factory on the Software Factory page. These settings are here then.</T>
  </EmptyState>
);

/** Each page reads the factory of the open project. */
function page(view: (factory: FactorySnapshot) => ReactNode, none: () => ReactNode = NoFactory) {
  return function FactoryPage() {
    const factory = useFactory((s) => s.factory);
    const overlays = useManage((s) => s.overlays);
    useEffect(ensureFactory, []);
    if (factory === undefined)
      return (
        <EmptyState title="Reading the factory…">
          <Spinner size={14} />
        </EmptyState>
      );
    if (factory === null) return none();
    return (
      <div className={styles.settings}>
        {view(factory)}
        {!overlays && <EditDialog />}
      </div>
    );
  };
}

const changeButton = (what: "limits" | "delegation") => (
  <Button size="small" onClick={() => editInDialog(what)}>
    Change…
  </Button>
);

const FactoryPage = page(
  (f) => (
    <div className={styles.stackWide}>
      <Section title="Pause">
        <div className={styles.answers}>
          <PauseButton factory={f} />
        </div>
      </Section>
      {f.host.kind === "thisComputer" && f.external === "none" && (
        <Section title="After you quit OpenIDEA">
          <WhenQuitting />
        </Section>
      )}
      {f.external === "none" && (
        <Section title="Turn off">
          <p className={styles.muted}>
            <T>The project goes back to what it was without a factory. Everything the factory made stays.</T>
          </p>
          <div className={styles.answers}>
            <TurnOffButton factory={f} />
          </div>
        </Section>
      )}
    </div>
  ),
  () => <MakeFactory />,
);

const DelegationPage = page((f) => (
  <Section title="What you delegated to the Lead" action={changeButton("delegation")}>
    <DelegationView factory={f} />
  </Section>
));
const LimitsPage = page((f) => (
  <Section title="In use now" action={changeButton("limits")}>
    <Meters factory={f} />
  </Section>
));
const SourcesPage = page((f) => <SourcesView factory={f} />);
const SkillsPage = page((f) => <SkillsView factory={f} />);

export function activateSettingsPages(): () => void {
  return registerSettingsPages([
    {
      id: "factory",
      title: GROUP,
      order: 480,
      keywords: ["agents", "team", "lead", "pause", "turn off", "background", "make it a factory", "set up"],
      component: FactoryPage,
    },
    {
      id: "factory.delegation",
      title: "Delegation",
      order: 481,
      keywords: ["lead", "protected", "allowed"],
      component: DelegationPage,
    },
    {
      id: "factory.limits",
      title: "Limits",
      order: 482,
      keywords: ["spend", "cost", "memory", "disk", "processor"],
      component: LimitsPage,
    },
    {
      id: "factory.sources",
      get title() {
        return t("factory.sources");
      },
      order: 483,
      keywords: ["github", "jira", "azure devops", "issues"],
      component: SourcesPage,
    },
    {
      id: "factory.skills",
      title: "Factory Skills",
      order: 484,
      keywords: ["skill", "roles", "update", "roll back"],
      component: SkillsPage,
    },
  ]);
}
