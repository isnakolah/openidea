/**
 * The session header's Tag ▾ and Ticket ▾, in projects with a workflow: what kind of work the
 * chat is (Task, Review, Research) and the ticket Sessions groups it under.
 */
import type { AgentTask, SessionTag } from "@/bindings";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import { useProjectWorkflow } from "@/platform/projectWorkflow";
import { Select, type SelectOption } from "@/ui";
import { TicketSelect } from "../sessions/TicketPicker";
import type { GroupUnderTicketArgs, SetTagArgs } from "../sessions/workflowActions";
import { SESSION_TAGS, TAG_DETAIL, TAG_LABEL } from "../sessions/workflowModel";
import styles from "../Session.module.css";

const NO_TAG = "";

const TAG_OPTIONS: SelectOption[] = [
  { value: "\u0000heading", label: "Tag this chat", section: true },
  ...SESSION_TAGS.map((tag) => ({
    value: tag,
    label: TAG_LABEL[tag],
    detail: TAG_DETAIL[tag],
  })),
  { value: NO_TAG, label: "No tag" },
];

export function TagPicker({ task }: { task: AgentTask }) {
  const tx = useTx();
  const tag = task.workflow?.tag ?? null;
  return (
    <Select
      variant="ghost"
      aria-label="Tag"
      title={tx("Tag this chat")}
      value={tag ?? NO_TAG}
      options={TAG_OPTIONS}
      alignDetails
      renderValue={() => tx(tag ? TAG_LABEL[tag] : "No tag")}
      onChange={(value) =>
        void executeAction("agents.setSessionTag", {
          task: task.id,
          tag: (value || null) as SessionTag | null,
        } satisfies SetTagArgs)
      }
    />
  );
}

/** Both pickers; nothing in a project without `.openidea/workflow.toml`. */
export function TagTicketPickers({ task }: { task: AgentTask }) {
  const enabled = useProjectWorkflow((s) => s.workflow !== null);
  if (!enabled || task.status === "archived") return null;
  return (
    <span className={styles.workflowPickers}>
      <TagPicker task={task} />
      <TicketSelect
        task={task}
        onChoose={(key) =>
          void executeAction("agents.groupUnderTicket", {
            task: task.id,
            key,
          } satisfies GroupUnderTicketArgs)
        }
      />
    </span>
  );
}
