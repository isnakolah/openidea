/** "Spend by role", a part of Health: which role on which model the time cost what it did. */
import { useTx } from "@/platform/i18n";
import type { Health, RoleSpend } from "@/platform/ipc";
import { Button } from "@/ui";
import { money } from "../../shared/format";
import { keyTip, useRowKeys } from "../rowKeys";
import { openSection } from "../state";
import { modelName, ROLES } from "../team";
import { Part } from "./Part";
import { costSaid, silentSessions, spentInAll, spentOf } from "./spent";
import styles from "./spend.module.css";

const rowOf = ({ role, model }: RoleSpend) => `${role}:${model}`;

export function SpendByRole({ health }: { health: Health }) {
  const tx = useTx();
  const rows = spentOf(health);
  const keys = useRowKeys(rows.map(rowOf));
  if (rows.length === 0) return null;
  const most = Math.max(...rows.map((r) => r.usd ?? 0));
  /** The id of the model, and what the number leaves out. */
  const tipOf = ({ model, usd, unpriced }: RoleSpend) =>
    [
      model ?? tx("Unknown"),
      usd !== null && unpriced > 0 && tx`At least ${money(usd)}`,
      unpriced > 0 && silentSessions(unpriced),
    ]
      .filter(Boolean)
      .join("\n");
  return (
    <Part
      title="Spend by role"
      fact={spentInAll(rows)}
      actions={
        <Button
          size="small"
          variant="ghost"
          onClick={() => void openSection("team")}
        >
          Choose the Models
        </Button>
      }
    >
      <div
        role="table"
        aria-label={tx("Spend by role")}
        className={styles.spend}
      >
        <div role="row">
          <span role="columnheader">{tx("Role")}</span>
          <span role="columnheader">{tx("Model")}</span>
          <span role="columnheader" data-end="">
            {tx("Cost")}
          </span>
        </div>
        {rows.map((r) => (
          <div
            role="row"
            key={rowOf(r)}
            {...keys(rowOf(r))}
            {...keyTip(tipOf(r))}
          >
            <span role="cell">{r.role ? tx(ROLES[r.role]) : tx("Others")}</span>
            <span role="cell">
              {r.model ? modelName(r.model) : tx("Unknown")}
            </span>
            <span role="cell" data-end="">
              {r.usd !== null && (
                <i aria-hidden="true">
                  <i
                    style={{
                      width: `${most > 0 ? Math.round((r.usd / most) * 100) : 0}%`,
                    }}
                  />
                </i>
              )}
              <span>{costSaid(r)}</span>
            </span>
          </div>
        ))}
      </div>
    </Part>
  );
}
