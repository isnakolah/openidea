/** Every state a task or a ticket can be in, at each size and on each surface it is read on: one picture to compare. */
import type { TaskState } from "@/platform/ipc";
import { List, StatusMark, type StatusKind } from "@/ui";
import { registerEditorKind } from "@/workbench/contributions";
import { Card } from "../board/Card";
import { openTab } from "../board/tabs";
import { JiraStatus, StatusChip, TaskStatus } from "../shared/TaskStatus";
import { HistoryWords } from "../task/HistoryWords";
import { at } from "./people";
import styles from "./statuses.module.css";
import { card } from "./table";

const KIND = "factory.sample.statuses";

const SIZES = [12, 14, 16] as const;

const KINDS: readonly (readonly [kind: StatusKind, word: string, stands: string])[] = [
  ["todo", "Planned", "Planned; To Do in Jira"],
  ["progress", "Building", "Building; In Progress in Jira"],
  ["testing", "Testing", "Testing"],
  ["review", "In review", "In review; an open pull request"],
  ["needsYou", "Needs you", "Waits for the person"],
  ["stuck", "Stuck", "Nobody goes on with it"],
  ["setAside", "Set aside", "Taken off the board"],
  ["failed", "Failed", "A check failed; changes asked for"],
  ["done", "Done", "Done; merged"],
  ["waiting", "Waiting", "Not yet done; a session that waits, not for the person"],
  ["neutral", "Triage", "A name in Jira nobody can place"],
];

const STATES: readonly TaskState[] = ["planned", "building", "testing", "review", "needsYou", "done"];

const JIRA = ["To Do", "In Progress", "Code Review", "In Testing", "Done", "待办", "进行中", "已完成", "Triage"];

const MOVES: readonly (readonly [from: StatusKind, was: string, to: StatusKind, now: string])[] = [
  ["todo", "To Do", "progress", "In Progress"],
  ["progress", "In Progress", "testing", "Testing"],
  ["testing", "Testing", "review", "In Review"],
  ["review", "In Review", "done", "Done"],
  ["progress", "In Progress", "todo", "To Do"],
];

function Statuses() {
  return (
    <div className={styles.page} data-statuses="">
      <table>
        <thead>
          <tr>
            {["12", "14", "16", "With its word", "Dense row", "What it was", "Header", "On a card"].map((head) => (
              <th key={head} scope="col">
                {head}
              </th>
            ))}
            <th scope="col">Stands for</th>
          </tr>
        </thead>
        <tbody>
          {KINDS.map(([kind, word, stands]) => (
            <tr key={kind}>
              {SIZES.map((size) => (
                <td key={size}>
                  <StatusMark kind={kind} label={word} iconOnly size={size} />
                </td>
              ))}
              <td>
                <StatusMark kind={kind} label={word} />
              </td>
              <td>
                <StatusMark kind={kind} label={word} size={12} look="quiet" />
              </td>
              <td>
                <StatusMark kind={kind} label={word} size={12} look="past" />
              </td>
              <td>
                <StatusMark kind={kind} label={word} size={16} />
              </td>
              <td className={styles.elevated}>
                <StatusMark kind={kind} label={word} size={12} />
              </td>
              <td className={styles.about}>{stands}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className={styles.places}>
        <section>
          <h2>Selected rows</h2>
          <List
            items={KINDS}
            getKey={([kind]) => kind}
            isSelected={() => true}
            focusable={false}
            aria-label="Selected rows"
            className={styles.selected}
            renderItem={([kind, word]) => <StatusMark kind={kind} label={word} size={12} />}
          />
        </section>
        <section>
          <h2>Header of a page</h2>
          {STATES.map((state) => (
            <StatusChip key={state} state={state} />
          ))}
          <StatusChip state="testing" failed />
          <StatusChip state="building" stuck />
          <StatusChip jira={{ name: "Selected for Work", category: "new" }} />
        </section>
        <section>
          <h2>Beside a name</h2>
          {STATES.map((state) => (
            <TaskStatus key={state} state={state} />
          ))}
        </section>
        <section>
          <h2>History</h2>
          {MOVES.map(([was, from, mark, to]) => (
            <HistoryWords key={from + to} line={{ text: "", change: { what: "Jira", from, was, to, mark } }} />
          ))}
        </section>
        <section>
          <h2>Jira, by name alone</h2>
          {JIRA.map((name) => (
            <JiraStatus key={name} status={{ name }} />
          ))}
        </section>
        <section>
          <h2>Board</h2>
          {[
            card(61, { title: "Print the day's bookings", state: "needsYou" }),
            card(62, { title: "Refund a deposit", state: "testing", checksTotal: 3, checksPassed: 2, checksFailed: 1 }),
          ].map((c) => (
            <Card key={c.id} card={c} now={at("10:10")} />
          ))}
        </section>
      </div>
    </div>
  );
}

export async function openStatuses() {
  registerEditorKind({ kind: KIND, component: Statuses, title: () => "Statuses", singleton: true });
  await openTab(KIND);
}
