/** Starting a project: say what to build, take a template, or bring something. All there is on the first day. */
import clsx from "clsx";
import { useEffect, useId, useState } from "react";
import { executeAction, useActions } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import { commands, isTauri, type GeneratorInfo } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { Button, hasIcon, Icon, T, type IconName } from "@/ui";
import styles from "./panes.module.css";

/** The ones most start with; the window lists all of them. */
const TEMPLATES = [
  "vite",
  "nextjs",
  "node",
  "dotnet",
  "spring-boot",
  "java",
  "kotlin",
  "python",
  "fastapi",
  "rust",
  "go",
  "flutter",
];

const BRING: { id: string; label: string; icon?: IconName }[] = [
  { id: "file.openProject", label: "Open a Folder", icon: "folder-open" },
  { id: "vcs.clone", label: "Clone Repository", icon: "branch" },
  { id: "remote.connect", label: "Remote Development", icon: "remote" },
  { id: "file.importJetBrainsRecentProjects", label: "Import from JetBrains IDE…" },
];

function useTemplates(): GeneratorInfo[] {
  const [all, setAll] = useState<GeneratorInfo[]>([]);
  useEffect(() => {
    if (!isTauri()) return;
    let over = false;
    void commands
      .scaffoldCatalog()
      .then((list) => !over && setAll(list))
      .catch(() => undefined);
    return () => {
      over = true;
    };
  }, []);
  return TEMPLATES.flatMap((id) => all.find((g) => g.id === id) ?? []);
}

export function StartPane({ first }: { first: boolean }) {
  const tx = useTx();
  const id = useId();
  const actions = useActions((s) => s.actions);
  const opening = useProject((s) => s.opening);
  const templates = useTemplates();
  const [idea, setIdea] = useState("");
  const say = () => void executeAction("factory.setup.new", { idea: idea.trim() });
  return (
    <div className={clsx(styles.body, styles.start)}>
      <h2 className={styles.title}>{first ? <T>Start your first project</T> : <T>New Project</T>}</h2>
      {actions.has("factory.setup.new") && (
        <section>
          <label htmlFor={id} className={styles.label}>
            <T>Say what you want built</T>
          </label>
          <div className={styles.wishBox}>
            <textarea
              id={id}
              className={styles.wish}
              value={idea}
              placeholder={tx("A team of agents plans, builds and tests it.")}
              onChange={(e) => setIdea(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
                e.preventDefault();
                if (idea.trim()) say();
              }}
            />
            {idea.trim() && (
              <Button variant="primary" onClick={say}>
                Continue
              </Button>
            )}
          </div>
        </section>
      )}
      {actions.has("file.newProject") && (
        <section>
          <h3 className={styles.label}>
            <T>Or start from a template</T>
          </h3>
          {templates.length > 0 && (
            <div className={styles.templates}>
              {templates.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  className={styles.template}
                  disabled={opening}
                  onClick={() => void executeAction("file.newProject", { generator: g.id })}
                >
                  <Icon name={hasIcon(g.icon) ? g.icon : "folder"} size={16} />
                  <span className={styles.cut}>{g.name}</span>
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            className={styles.link}
            disabled={opening}
            onClick={() => void executeAction("file.newProject")}
          >
            <T>All Templates</T>
          </button>
        </section>
      )}
      <section>
        <h3 className={styles.label}>
          <T>Or bring something you have</T>
        </h3>
        <div className={styles.bring}>
          {BRING.filter((b) => actions.has(b.id)).map((b) => (
            <Button key={b.id} icon={b.icon} disabled={opening} onClick={() => void executeAction(b.id)}>
              {tx(b.label)}
            </Button>
          ))}
        </div>
      </section>
    </div>
  );
}
