/** The "Factory" tab: everything about running this factory that is not the work itself. */
import { executeAction } from "@/platform/actions";
import { t, useTx } from "@/platform/i18n";
import type { FactorySnapshot } from "@/platform/ipc";
import { Button, EmptyState, Icon, Spinner, T } from "@/ui";
import { FactoryRow, Note } from "../shared/ui";
import { useFactory } from "../store";
import { AccessView, TeamView } from "./Delegation";
import { EditsSection } from "./Edits";
import { RetroSection } from "./Retro";
import { SkillsView } from "./Skills";
import { SourcesView } from "./Sources";
import { openSection, SECTIONS, showPopup, useSection, type SectionId } from "./state";
import { UsageSection } from "./Usage";
import { VersionsSection } from "./Versions";
import styles from "./manage.module.css";

export const SECTION_TITLES: Record<SectionId, { title: string; icon: string }> = {
  usage: { title: "Limits and use", icon: "toolwindow-profiler" },
  team: { title: "Team and delegation", icon: "toolwindow-agents" },
  edits: { title: "Your edits", icon: "edit" },
  versions: { title: "Versions", icon: "commit" },
  retro: { title: "Retrospective", icon: "history" },
  access: { title: "Access given", icon: "lock" },
  skills: { title: "Skills", icon: "skills" },
  sources: {
    get title() {
      return t("factory.sources");
    },
    icon: "list",
  },
};

function Body({ section, factory }: { section: SectionId; factory: FactorySnapshot }) {
  switch (section) {
    case "usage":
      return <UsageSection factory={factory} />;
    case "team":
      return <TeamView factory={factory} />;
    case "edits":
      return <EditsSection factory={factory} />;
    case "versions":
      return <VersionsSection factory={factory} />;
    case "retro":
      return <RetroSection factory={factory} />;
    case "access":
      return (
        <div className={styles.pane}>
          <AccessView factory={factory} />
        </div>
      );
    case "skills":
      return (
        <div className={styles.pane}>
          <SkillsView factory={factory} />
        </div>
      );
    case "sources":
      return (
        <div className={styles.pane}>
          <SourcesView factory={factory} />
        </div>
      );
  }
}

/** The number a section shows beside its name: what waits there for the owner. */
export function waiting(section: SectionId, factory: FactorySnapshot): number {
  if (section === "edits") return factory.unassigned.length;
  if (section === "usage") return factory.decisions.filter((d) => d.kind === "limit" && d.state === "waiting").length;
  if (section === "access") return factory.grants.filter((g) => g.state === "active").length;
  return 0;
}

export function ManageTab() {
  const tx = useTx();
  const factory = useFactory((s) => s.factory);
  const section = useSection((s) => s.section);
  if (factory === undefined)
    return (
      <EmptyState title="Reading the factory…">
        <Spinner size={14} />
      </EmptyState>
    );
  if (factory === null)
    return (
      <EmptyState
        title="This project has no factory"
        actions={
          <Button variant="primary" onClick={() => void executeAction("factory.setup.enable")}>
            Enable Factory
          </Button>
        }
      />
    );
  return (
    <div className={styles.tab}>
      <FactoryRow
        left={<b>{tx(SECTION_TITLES[section].title)}</b>}
        right={
          <Button size="small" variant="ghost" icon="search" onClick={() => showPopup("memory")}>
            Search the History
          </Button>
        }
      />
      {factory.external !== "none" && (
        <Note tone="info">
          <T>Another tool manages this project. The factory only reads it, so nothing here can be changed.</T>
        </Note>
      )}
      {!factory.host.connected && (
        <Note tone="warning">{tx`${factory.host.name} is out of reach. This is a copy for reading.`}</Note>
      )}
      <div className={styles.columns}>
        <nav aria-label={tx("Factory sections")}>
          {SECTIONS.map((id) => {
            const count = waiting(id, factory);
            return (
              <button
                key={id}
                type="button"
                aria-current={id === section ? "page" : undefined}
                onClick={() => void openSection(id)}
              >
                <Icon name={SECTION_TITLES[id].icon} size={16} />
                <span>{tx(SECTION_TITLES[id].title)}</span>
                {count > 0 && <span className={styles.muted}>{count}</span>}
              </button>
            );
          })}
        </nav>
        <div className={styles.content}>
          <Body section={section} factory={factory} />
        </div>
      </div>
    </div>
  );
}
