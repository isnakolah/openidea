/** Repositories among the kinds of New Project: by address, from each clone source, and Subversion. */
import {
  cloneSourceList,
  registerProjectKind,
  REPOSITORY_KIND,
  SUBVERSION_KIND,
  useCloneSources,
  type CloneSourceContribution,
} from "@/workbench/contributions";
import { RepositoryPane } from "./clone";

const GROUP = "Repository";

function sourceKind(source: CloneSourceContribution, order: number) {
  return registerProjectKind({
    id: `repository.${source.id}`,
    group: GROUP,
    label: source.label,
    icon: source.icon,
    order,
    keywords: ["clone", "git"],
    component: () => <RepositoryPane kind={source} />,
  });
}

export function registerRepositoryKinds(): () => void {
  let known = new Map<CloneSourceContribution, () => void>();
  const follow = () => {
    const next = new Map<CloneSourceContribution, () => void>();
    cloneSourceList().forEach((source, i) => next.set(source, known.get(source) ?? sourceKind(source, 21 + i / 100)));
    for (const [source, off] of known) if (!next.has(source)) off();
    known = next;
  };
  const offs = [
    registerProjectKind({
      id: REPOSITORY_KIND,
      group: GROUP,
      label: "Repository URL",
      icon: "branch",
      order: 20,
      keywords: ["clone repository", "git", "version control"],
      component: () => <RepositoryPane kind="url" />,
    }),
    registerProjectKind({
      id: SUBVERSION_KIND,
      group: GROUP,
      label: "Subversion",
      icon: "subversion",
      order: 29,
      keywords: ["svn", "check out", "version control"],
      component: () => <RepositoryPane kind="subversion" />,
    }),
    useCloneSources.subscribe(follow),
  ];
  follow();
  return () => {
    offs.forEach((off) => off());
    known.forEach((off) => off());
  };
}
