/** Five numbers in one strip, each with its days as bars. */
import type { Health } from "@/platform/ipc";
import { CountText, Icon, tooltipAttrs } from "@/ui";
import { tilesOf } from "../healthNumbers";
import styles from "../Health.module.css";

export function Tiles({ health, edges }: { health: Health; edges: readonly number[] }) {
  return (
    <dl className={styles.tiles}>
      {tilesOf(health, edges).map((tile) => (
        <div
          key={tile.id}
          data-tone={tile.tone}
          data-tile={tile.id}
          {...tooltipAttrs(`${tile.name}: ${tile.value}, ${tile.note}`, undefined, true)}
        >
          <dt>
            <Icon name={tile.icon} size={12} />
            <span>{tile.name}</span>
          </dt>
          <dd className={styles.value}>
            <b>
              <CountText value={tile.value} />
            </b>
            <span className={styles.bars} aria-hidden="true">
              {tile.bars.map((bar) => (
                <i
                  key={bar.key}
                  data-state={bar.state}
                  style={{ height: bar.height }}
                  {...tooltipAttrs(bar.tip, undefined, true)}
                />
              ))}
            </span>
          </dd>
          <dd className={styles.note}>{tile.note}</dd>
        </div>
      ))}
    </dl>
  );
}
