/** A project without a repository or a commit: what the team needs first, on the start page and over the plan. */
import { useState, type ReactNode } from "react";
import { t, tx } from "@/platform/i18n";
import type { FirstCommitFile, GitState, Setup, SetupLook } from "@/platform/ipc";
import { FilePickDialog, type PickedFiles } from "@/ui/FilePickDialog";
import { factoryClient } from "../../client";
import { worded } from "../../shared/hostWords";
import { makeRepository } from "../store";
import { joined } from "./names";

/** The host's reason for a folder that can't be part of this repository. */
const OWN_REPOSITORY = "A repository of its own";
/** Goes into the repository as it is, in every language. */
const FIRST_MESSAGE = "Initial commit";

/** What a plan lacks before the team can start: `null` when it can be copied. The look is newer than what was read. */
export function gitMissing({ facts }: Setup, look: SetupLook | null): GitState | null {
  const git = look?.git ?? facts?.git ?? "ready";
  return git === "ready" ? null : git;
}

/** The button that makes what is missing. */
export const gitLabel = (git: GitState): string =>
  git === "noRepository" ? tx("Create a Repository and Continue") : tx("Make the First Commit and Continue");

/** What is missing, and what the first commit takes. Without a look the files are not counted yet. */
export function gitSaid(
  git: GitState,
  look: SetupLook | null,
  picked: PickedFiles | null,
): { text: string; more: string } {
  const none = git === "noRepository";
  const why = none
    ? tx("The team works in copies, which need a repository.")
    : tx("The team works in copies, which start from a commit.");
  const text = none ? tx("Not in Git") : tx("Nothing is committed yet");
  if (!look || look.git === "ready") return { text, more: why };
  const count = picked?.files.length ?? look.firstCommitFiles;
  const without = picked ? [] : look.leftOut;
  const takes = without.length
    ? t("factory.setup.firstCommitWithout", { count, left: joined(without) })
    : t("factory.setup.firstCommit", { count });
  return { text, more: `${why} ${takes}` };
}

export const saidBy = (e: unknown): string => (e instanceof Error ? worded(e.message) : String(e));

interface FirstCommit {
  picked: PickedFiles | null;
  /** Opens the list of the files. */
  choose: () => void;
  /** Makes the repository and its first commit. False when the host refused; the store has the reason. */
  make: () => Promise<boolean>;
  dialog: ReactNode;
}

/** `tell` takes why the files could not be listed. */
export function useFirstCommit(tell: (problem: string | null) => void): FirstCommit {
  const [picked, setPicked] = useState<PickedFiles | null>(null);
  const [files, setFiles] = useState<FirstCommitFile[] | null>(null);
  const choose = async () => {
    tell(null);
    try {
      setFiles(await factoryClient().setupFirstCommit());
    } catch (e) {
      tell(saidBy(e));
    }
  };
  const make = async () => {
    if (picked) return makeRepository(picked.files, picked.message);
    const all = await factoryClient().setupFirstCommit();
    return makeRepository(
      all.filter((f) => f.wanted).map((f) => f.path),
      FIRST_MESSAGE,
    );
  };
  const dialog = files && (
    <FilePickDialog
      title="First commit"
      confirm="Use These Files"
      before={picked}
      // What is left out, and why, is what there is to check: it stands first.
      files={[...files.filter((f) => !f.wanted), ...files.filter((f) => f.wanted)].map((f) => ({
        path: f.path,
        label: f.folder && !f.path.endsWith("/") ? `${f.path}/` : f.path,
        note: f.why && worded(f.why),
        wanted: f.wanted,
        fixed: f.why === OWN_REPOSITORY,
      }))}
      onDone={(chosen) => {
        setFiles(null);
        if (chosen) setPicked(chosen);
      }}
    />
  );
  return { picked, choose: () => void choose(), make, dialog };
}
