import { useEffect, useMemo, useState } from "react";
import { PhoneLinkStatus } from "@/phone/PhoneLinkStatus";
import { onPhoneProjectsChanged } from "@/phone/project";
import { phoneServes } from "@/phone/route";
import { executeAction, useActions } from "@/platform/actions";
import { useFormFactor } from "@/platform/formFactor";
import { tx } from "@/platform/i18n";
import { call, commands, isTauri, type OpenProject } from "@/platform/ipc";
import { groupProjects, projectKey } from "@/platform/projectList";
import { parseRemoteLocation } from "@/platform/remote";
import { IconButton, PickerPopup, type IconName } from "@/ui";
import type { ProjectPopupProps } from "@/workbench/contributions";
import { requestProjectWindow, type ProjectWindowOverride } from "@/workbench/projectWindow";
import { runOffer } from "./offer";
import styles from "./ProjectPopup.module.css";
import { ProjectField, ProjectRows } from "./ProjectRows";
import { loadRecent, openRecent, useRecent } from "./recent";
import type { ProjectEntry } from "./rows";
import { useProjectList } from "./useProjectList";

/** The buttons beside the field; the phone has two of its own. */
const ACTIONS: { id: string; title: string; icon: IconName }[] = [
  { id: "file.newProject", title: "New Project…", icon: "plus" },
  { id: "file.openProject", title: "Open…", icon: "open" },
  { id: "vcs.clone", title: "Clone Repository…", icon: "branch" },
  { id: "remote.connect", title: "Remote Development…", icon: "remote" },
  { id: "phone.projectsAndConnections", title: "Switch Project…", icon: "remote-hop" },
  { id: "phone.closeProject", title: "Close Project", icon: "close" },
];

function useOpenProjects(): OpenProject[] {
  const [open, setOpen] = useState<OpenProject[]>([]);
  useEffect(() => {
    let request = 0;
    const load = () => {
      const id = ++request;
      void loadRecent();
      if (!isTauri()) return;
      void call(commands.windowOpenProjects())
        .then((list) => id === request && setOpen(list))
        .catch(() => undefined);
    };
    // On the phone the desktop says when a project opens or closes there.
    const off = import.meta.env.VITE_OPENIDEA_PHONE ? onPhoneProjectsChanged(load) : undefined;
    load();
    return () => {
      request++;
      off?.();
    };
  }, []);
  return open;
}

function openEntry({ m, open }: ProjectEntry, override: ProjectWindowOverride | null) {
  // An open project goes to its window; the phone opens it alongside the desktop's.
  if (open && !import.meta.env.VITE_OPENIDEA_PHONE && !parseRemoteLocation(m.project.path))
    void requestProjectWindow(m.project.path, false)
      .then((outcome) => outcome.kind === "current" && openRecent(m.project, override))
      .catch(() => undefined);
  // Opening a remote location focuses the window already connected to it.
  else void openRecent(m.project, override);
}

/** The title bar project widget's popup: Welcome's field and list, the open projects first in their section. */
export function ProjectPopup({ anchor, onClose }: ProjectPopupProps) {
  const actions = useActions((s) => s.actions);
  const recent = useRecent((s) => s.projects);
  const windows = useOpenProjects();
  const phone = useFormFactor((s) => s.formFactor === "phone");
  const canClose = !!import.meta.env.VITE_OPENIDEA_PHONE && phoneServes("mobile_close_project");
  const { projects, open } = useMemo(() => {
    const grouped = groupProjects(recent, windows);
    return {
      projects: [...grouped.open, ...grouped.recent],
      open: new Set(grouped.open.map((p) => projectKey(p.path))),
    };
  }, [recent, windows]);
  const list = useProjectList({
    projects,
    open,
    onOpen: (entry, override) => {
      onClose();
      openEntry(entry, override);
    },
    onOffer: (offer) => {
      onClose();
      runOffer(offer);
    },
    onDone: onClose,
  });

  return (
    <PickerPopup open anchor={anchor} onClose={onClose} role="dialog" aria-label="Projects" className={styles.popup}>
      <div className={styles.top}>
        <ProjectField list={list} autoFocus={!phone} />
        <div className={styles.actions} role="group" aria-label={tx("Project actions")}>
          {ACTIONS.filter((a) => actions.has(a.id)).map((a) => (
            <IconButton
              key={a.id}
              icon={a.icon}
              title={a.title}
              onClick={() => {
                onClose();
                void executeAction(a.id);
              }}
            />
          ))}
        </div>
      </div>
      <ProjectRows
        list={list}
        layout="card"
        label={tx("Projects")}
        hoverSelects
        focusable={phone}
        className={styles.list}
        trailing={
          canClose
            ? (entry) =>
                entry.open && (
                  <IconButton
                    icon="close"
                    className={styles.close}
                    title="Close Project"
                    onClick={(e) => {
                      e.stopPropagation();
                      onClose();
                      void executeAction("phone.closeProject", entry.m.project);
                    }}
                  />
                )
            : undefined
        }
      />
      {import.meta.env.VITE_OPENIDEA_PHONE && <PhoneLinkStatus />}
    </PickerPopup>
  );
}
