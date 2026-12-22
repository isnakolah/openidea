/** What a restart of the factory's computer did, task by task. */
import { useTx } from "@/platform/i18n";
import type { FactorySnapshot, ResumeReport } from "@/platform/ipc";
import { shortcutLabel } from "@/platform/keymap";
import { Button, Icon, Kbd } from "@/ui";
import { clock, restartedName } from "../shared/format";
import { Avatar, FactoryRow, Note, personLabel, TaskRef } from "../shared/ui";
import { setView } from "./view";
import styles from "./resume.module.css";

export function ResumePage({ factory, report }: { factory: FactorySnapshot; report: ResumeReport }) {
  const tx = useTx();
  const host = restartedName(factory.host);
  const going = report.tasks.length - report.held.length;
  const back = shortcutLabel("factory.board.open");
  const steps = [
    { title: tx`${clock(report.downMs)} ${host} went down`, text: report.reason },
    {
      title: tx`${clock(report.upMs)} ${host} came back`,
      text:
        factory.host.kind === "server"
          ? tx("The factory started by itself, without a window open.")
          : tx("The factory started by itself."),
    },
    { title: tx("Record checked"), text: tx("The last saved step of each task was compared with its files.") },
    { title: tx("Work resumed"), text: tx("Same people, same worktrees, same conversations.") },
  ];
  return (
    <div className={styles.page}>
      <Note
        tone={report.held.length ? "warning" : "success"}
        action={
          <Button size="small" variant="ghost" onClick={() => setView(factory.projectId, { resume: false })}>
            <>
              {tx("Back to Work")}
              {back && <Kbd>{back}</Kbd>}
            </>
          </Button>
        }
      >
        <b>{tx`${host} restarted at ${clock(report.upMs)} and the work resumed by itself.`}</b>{" "}
        {report.held.length === 0 && tx("Nothing finished was lost.")}
      </Note>
      <FactoryRow left={<h2 className={styles.heading}>{tx("What happened")}</h2>} />
      <div className={styles.scroll}>
        <ol className={styles.steps}>
          {steps.map((s) => (
            <li key={s.title}>
              <b>{s.title}</b>
              <span>{s.text}</span>
            </li>
          ))}
          <li aria-current="step">
            <b>{tx("Now")}</b>
            <span>
              {tx`${going} of ${report.tasks.length} going again`}
              <br />
              {report.held.length
                ? tx`${report.held.length} held, with the reason on the card`
                : tx("Nothing needs you")}
            </span>
          </li>
        </ol>
        <h2 className={styles.heading}>{tx("Each task, from its last saved step")}</h2>
        <table className={styles.tasks}>
          <thead>
            <tr>
              <th scope="col">{tx("Task")}</th>
              <th scope="col">{tx("Who")}</th>
              <th scope="col">{tx("Saved")}</th>
              <th scope="col">{tx("Cut off in the middle")}</th>
              <th scope="col">{tx("Resumed at")}</th>
            </tr>
          </thead>
          <tbody>
            {report.tasks.map((t) => {
              const held = report.held.includes(t.task);
              return (
                <tr key={t.task}>
                  <td>
                    <TaskRef id={t.task} title={t.title} />
                  </td>
                  <td>
                    <span className={styles.who}>
                      <Avatar name={t.member} size="small" />
                      {personLabel(
                        t.member,
                        factory.members.find((m) => m.name === t.member),
                      )}
                    </span>
                  </td>
                  <td>{t.saved}</td>
                  <td>{t.cutOff}</td>
                  <td>
                    <span className={styles.who} data-held={held || undefined}>
                      <Icon name={held ? "warning" : "check"} size={14} />
                      {t.resumedAt}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className={styles.cards}>
          <section>
            <h3>
              <Icon name="archive" size={14} />
              {tx("Kept")}
            </h3>
            <ul>
              {report.kept.map((k) => (
                <li key={k}>
                  <Icon name="check" size={14} />
                  {k}
                </li>
              ))}
            </ul>
          </section>
          <section>
            <h3>
              <Icon name="redo" size={14} />
              {tx("Done again")}
            </h3>
            {report.redone.length ? (
              report.redone.map((r) => <p key={r}>{r}</p>)
            ) : (
              <p>{tx("Nothing had to be done again.")}</p>
            )}
            <small>
              {tx("A step is the most that can be lost. It is saved before it starts and again when it ends.")}
            </small>
          </section>
          <section>
            <h3>
              <Icon name="lock" size={14} />
              {tx("If it cannot resume safely")}
            </h3>
            <p>{tx("The task stops and says why. It never guesses.")}</p>
            <small>
              {tx(
                "A payment, a message or a release is looked up before it is repeated. If the answer is unclear, the card moves to Needs you. After three failed restarts the task is held and the rest go on.",
              )}
            </small>
          </section>
        </div>
      </div>
    </div>
  );
}
