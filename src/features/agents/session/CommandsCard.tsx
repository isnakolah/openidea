/**
 * The `commands` card: shell commands the agent asks the user to run, such as ones it may not run
 * itself. Run all goes through them in order and stops at one that fails; each can be run on its
 * own. The output shows in the conversation, and the agent carries on once all have run.
 */
import { useTx } from "@/platform/i18n";
import { Icon, IconButton, Spinner } from "@/ui";
import { ChatCardFrame, type ChatCardButton } from "@/workbench/ChatCard";
import type { ChatCardProps } from "@/workbench/contributions";
import { cardCommands, commandsTitle } from "../requests/cardAsks";
import { cardKey } from "../requests/cardAnswers";
import { runCardCommand, statesOf, useCommandRuns, type CommandState } from "../requests/commandRuns";
import { useAgents } from "../store";
import styles from "./CommandsCard.module.css";

const NO_STATES: readonly (CommandState | undefined)[] = [];

export function CommandsCard(props: ChatCardProps) {
  const t = useTx();
  const { task, card, cwd, runAction } = props;
  const key = cardKey(task, card.id);
  const states = useCommandRuns((s) => s.runs.get(key)) ?? NO_STATES;
  const commands = cardCommands(card);
  const count = commands.length;
  if (!count) return props.fallback;
  const { text } = (card.data ?? {}) as { text?: unknown };
  const asking = card.state === "active";
  const isOver = (s: CommandState | undefined) => s === "ran" || s === "opened";
  const left = commands.flatMap((_, i) => (isOver(states[i]) ? [] : [i]));
  const running = states.includes("running");
  const failed = states.indexOf("failed");

  const tell = () => {
    const now = statesOf(key);
    const said = commands.map((c, i) => {
      const how = {
        ran: "ran",
        opened: "opened in a terminal",
        failed: "failed",
        running: "still running",
      };
      const state = now[i];
      return `"${c.command}" ${state ? how[state] : "was not run"}`;
    });
    const all = commands.every((_, i) => isOver(now[i]));
    runAction("ran", {
      name: all ? (count === 1 ? "Run" : "Run all") : "Send the results",
      note: `${said.join(", ")}; the output is in the conversation`,
    });
  };
  const run = async (indexes: readonly number[]) => {
    for (const i of indexes) {
      // oxlint-disable-next-line no-await-in-loop -- in order: a later command may need an earlier one
      if (!(await runCardCommand(task, cwd, key, i, commands[i]!))) return;
    }
    const now = statesOf(key);
    // How a command in a terminal ended isn't known: then the user says when they are done.
    if (commands.every((_, i) => now[i] === "ran") && useAgents.getState().tasks.has(task)) tell();
  };

  const buttons: ChatCardButton[] = [];
  if (asking && left.length)
    buttons.push({
      id: "run",
      label:
        failed >= 0 ? t("Run again") : left.length < count ? t("Run the rest") : count === 1 ? t("Run") : t("Run all"),
      kind: "main",
      busy: running,
      run: () => void run(left),
    });
  if (asking && !running && left.length < count + (failed >= 0 ? 1 : 0))
    buttons.push({
      id: "ran",
      label: left.length ? t("Send the results") : t("Done"),
      kind: left.length ? "variant" : "main",
      run: tell,
    });
  return (
    <ChatCardFrame
      props={props}
      title={card.title ?? t("Commands to run")}
      ask={card.title ?? commandsTitle(count)}
      caption={count > 1 ? t("In order") : undefined}
      figure={count === 1 ? t("1 command") : t`${count} commands`}
      icon="terminal"
      buttons={buttons}
    >
      {typeof text === "string" && text.trim() && <p className={styles.text}>{text}</p>}
      <ul className={styles.commands}>
        {commands.map((c, i) => {
          const state = states[i];
          return (
            // oxlint-disable-next-line react/no-array-index-key -- a command can repeat; its place is its identity
            <li key={i} className={styles.command}>
              <span className={styles.line}>
                <code>{c.command}</code>
                {(c.note || c.interactive) && <span className={styles.note}>{c.note ?? t("Opens in a terminal")}</span>}
              </span>
              {state && (
                <span className={styles.state} data-state={state} role="status">
                  {state === "running" ? (
                    <Spinner size={12} label={t("Running")} />
                  ) : state === "failed" ? (
                    t("Failed")
                  ) : state === "opened" ? (
                    t("In terminal")
                  ) : (
                    <Icon name="check" size={12} label={t("Ran")} />
                  )}
                </span>
              )}
              {asking && props.surface === "dock" && (
                <IconButton
                  icon={isOver(state) ? "refresh" : "run"}
                  size="small"
                  title={t`Run ${c.command}`}
                  disabled={running}
                  onClick={() => void run([i])}
                />
              )}
            </li>
          );
        })}
      </ul>
    </ChatCardFrame>
  );
}
