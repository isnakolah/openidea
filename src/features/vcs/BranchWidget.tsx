/** Title bar branch widget (branch name + incoming / outgoing markers); its popup is `BranchesPopup`. */
import { useMemo } from "react";
import clsx from "clsx";
import { BarButton, Icon, toolbarGroupChevron } from "@/ui";
import { useWorkPlace, useWorkPlaces } from "@/workbench/contributions";
import { placeFolder, PlaceWords } from "@/workbench/PlaceItem";
import { useOutsideBranch, usePlaceRepository, useWidgetBranch } from "./activeRepository";
import { branchPresentation, useBranchWidgetExtensions } from "./branchWidgetExtensions";
import { inProgress, operationTitle } from "./operations";
import { branchRepositoryRoots, widgetShowsRepo } from "./repoBranches";
import { repoName, unfetchedBranch, useVcs, useVcsKind } from "./store";
import { vcsIcon } from "./vcsKind";
import { BranchSync } from "./BranchSync";
import { showBranchSync } from "./syncCommitsState";
import { outgoingCount, outgoingDestination, type SyncDirection } from "./syncCommits";
import styles from "./BranchWidget.module.css";
import { tx } from "@/platform/i18n";
import { useBranchesPopup, type BranchWidgetPlace } from "./branchesPopupState";

export function headLabel(branch: { head: string | null; headCommit: string | null } | null): string {
  if (!branch) return "";
  if (branch.head) return branch.head;
  return branch.headCommit ? branch.headCommit.slice(0, 8) : tx("No commits");
}

export function useBranchRepositories(roots: readonly string[], current: string | null) {
  const branchRoots = useVcs((s) => s.branchRoots);
  return useMemo(() => branchRepositoryRoots(roots, branchRoots, current), [roots, branchRoots, current]);
}

export function StatusBranchWidget() {
  return <BranchWidget place="status" />;
}

export function BranchWidget({ place = "toolbar" }: { place?: BranchWidgetPlace }) {
  const available = useVcs((s) => s.available);
  const { repo: current, roots: ofPlace, outside } = usePlaceRepository();
  const roots = useBranchRepositories(ofPlace, current);
  const count = outside ? 1 : roots.length;
  const known = useWidgetBranch(current);
  const read = useOutsideBranch(outside);
  const branch = outside ? read : known;
  const factory = useWorkPlaces((s) => s.factory);
  const shown = useWorkPlace();
  const kind = useVcsKind(current);
  const heads = useVcs((s) => s.heads);
  const branchRoot = useVcs((s) => (current ? (s.branchRoots[current] ?? current) : null));
  const selected = useVcs((s) => s.repo ?? s.roots[0] ?? null);
  // Several repositories on different branches: the tooltip names the current one (the button,
  // like IDEA's widget, shows only the branch).
  const diverged = widgetShowsRepo(roots.map((r) => ({ head: heads[r]?.head ?? null })));
  const pending = useVcs((s) =>
    outside ? undefined : unfetchedBranch(s.unfetched, current, branch?.head, branch?.trackedTip),
  );
  const open = useBranchesPopup((s) => s.open && (s.from ?? "toolbar") === place);
  const extensions = useBranchWidgetExtensions((s) => s.extensions);
  if (!available || !branch) return null;
  const toolbar = place === "toolbar";
  // With a factory the title bar shows it as a flat button, with the smaller icons of the place beside it.
  const flat = toolbar && factory;
  const folder = factory && shown ? placeFolder(shown) : null;
  // Another feature presents the current branch (the GitHub pull request on it).
  const presented = current === selected && !outside ? branchPresentation(extensions) : null;
  const repo = diverged && branchRoot && !outside ? repoName(branchRoot) : null;
  const head = branch.operation ? `${headLabel(branch)} (${branch.operation})` : headLabel(branch);
  const ahead = outgoingCount(branch);
  const destination = outgoingDestination(branch.outgoing);
  const sync =
    branch.behind > 0 && ahead > 0
      ? tx`${branch.behind} incoming, ${ahead} outgoing commits`
      : branch.behind > 0
        ? tx`${branch.behind} incoming commits`
        : ahead > 0
          ? tx`${ahead} outgoing commits`
          : "";
  const tooltip = [
    presented?.tooltip ?? "",
    repo ? tx`Repository: ${repo}` : "",
    kind === "subversion" && !outside ? tx`Subversion: ${head}` : tx`Git branch: ${head}`,
    folder ? tx`In ${folder}` : "",
    branch.upstream ? tx`Tracking ${branch.upstream}` : "",
    destination && destination !== branch.upstream ? tx`Push destination: ${destination}` : "",
    count > 1 && !repo ? tx`In all ${count} repositories` : "",
    sync,
    pending ? tx("Remote changes available to fetch") : "",
  ]
    .filter(Boolean)
    .join("\n");
  // A marker lists its commits; the rest of the widget keeps opening the branches popup.
  const openSync = (direction: SyncDirection) => {
    useBranchesPopup.setState({ open: false, from: place });
    showBranchSync(current, branch, direction);
  };
  const label = inProgress(branch.operation)
    ? operationTitle(inProgress(branch.operation)!, branch.head)
    : (presented?.text ?? headLabel(branch));
  return (
    <>
      <BarButton
        data-branches-widget={place}
        data-toolbar-icon-dropdown={toolbar ? "" : undefined}
        variant={toolbar ? "title" : undefined}
        className={toolbar ? styles.widget : styles.statusWidget}
        tooltip={tooltip}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => useBranchesPopup.setState({ open: !open, from: place })}
      >
        <Icon
          name={presented?.icon ?? (outside ? null : vcsIcon(kind)) ?? (branch.head ? "branch" : "commit")}
          size={flat ? 14 : 16}
          className={styles.icon}
        />
        <span className={styles.name} data-toolbar-label={toolbar ? "" : undefined}>
          {flat ? <PlaceWords value={label} /> : label}
        </span>
        {branch.operation && !inProgress(branch.operation) && (
          <span className={styles.operation}>{branch.operation}</span>
        )}
        {/* Like IDEA's widget: icons only; counts are in the tooltip. */}
        <BranchSync
          behind={branch.behind}
          ahead={ahead}
          unfetched={!!pending}
          showCounts={false}
          onSelect={outside ? undefined : openSync}
        />
        {toolbar && (
          <Icon name="chevron-down" size={flat ? 12 : 16} className={clsx(styles.widgetChevron, toolbarGroupChevron)} />
        )}
      </BarButton>
    </>
  );
}
