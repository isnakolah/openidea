import type { AgentTask } from "@/bindings";
import { useTx } from "@/platform/i18n";
import { Button, Icon, IconButton, Spinner } from "@/ui";
import { notifications } from "@/workbench/contributions";
import { sendToTask } from "../askBox/enqueue";
import { Markdown } from "../Markdown";
import { providerIcon } from "../model";
import { useAgents } from "../store";
import { dismissSideQuestion, useTaskSideQuestions, type SideQuestion } from "./store";
import styles from "./SideQuestions.module.css";

/** The chat's `/btw` questions and their answers, above the composer until dismissed. */
export function SideQuestions({ task }: { task: AgentTask }) {
  const list = useTaskSideQuestions(task.id);
  return list.map((q) => <SideQuestionCard key={q.id} task={task} q={q} />);
}

function SideQuestionCard({ task, q }: { task: AgentTask; q: SideQuestion }) {
  const tx = useTx();
  const base = useAgents((s) => s.providers.find((p) => p.id === task.provider)?.base);
  const waiting = q.answer === null && q.error === null;
  const askInChat = () => {
    sendToTask(task.id, q.question).then(
      () => dismissSideQuestion(task.id, q),
      (e: unknown) => notifications().notify({ level: "error", title: "Couldn't send the message", body: String(e) }),
    );
  };
  return (
    <section className={styles.card} aria-label={tx("Side question")}>
      <div className={styles.head}>
        <Icon name={providerIcon(task.provider, base)} size={14} />
        <span className={styles.question} title={q.question}>
          {q.question}
        </span>
        <IconButton icon="close" size="small" title="Dismiss" onClick={() => dismissSideQuestion(task.id, q)} />
      </div>
      <div className={styles.body} aria-live="polite">
        {waiting && (
          <span className={styles.note}>
            <Spinner size={12} />
            {tx("Answering on the side…")}
          </span>
        )}
        {q.error !== null && <span className={styles.error}>{q.error}</span>}
        {q.answer !== null && (
          <Markdown text={q.answer} cwd={task.cwd} projectRoot={task.projectRoot} isolation={task.isolation} />
        )}
      </div>
      {!waiting && (
        <div className={styles.actions}>
          <span className={styles.note}>{tx("Not in the chat")}</span>
          <Button size="small" variant="ghost" onClick={askInChat}>
            Ask in Chat
          </Button>
        </div>
      )}
    </section>
  );
}
