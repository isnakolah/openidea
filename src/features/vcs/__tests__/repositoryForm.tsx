import { PaneDialog } from "@/workbench/newProject/holders";
import { RepositoryPane } from "../clone";

/** The form of a repository as New Project holds it in a page. */
export const RepositoryForm = ({
  kind = "url",
  text,
  onClose = () => {},
}: {
  kind?: "url" | "subversion";
  text?: string;
  onClose?: () => void;
}) => (
  <PaneDialog text={text} onClose={onClose} onShow={() => {}}>
    <RepositoryPane kind={kind} />
  </PaneDialog>
);
