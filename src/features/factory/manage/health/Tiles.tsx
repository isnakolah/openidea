/** Five numbers in one strip, each with its days as bars. */
import type { Health } from "@/platform/ipc";
import { CountText, Icon, tooltipAttrs } from "@/ui";
import { tilesOf } from "../healthNumbers";
import { keyTip, useRowKeys } from "../rowKeys";
import styles from "../Health.module.css";

/** Its number, then what each of its bars says. */
const tipOf = ({ name, value, note, bars }: ReturnType<typeof tilesOf>[number]) =>
  [`${name}: ${value}, ${note}`, ...bars.flatMap((bar) => (bar.tip ? [bar.tip] : []))].join("\n");

export function Tiles({ health, edges }: { health: Health; edges: readonly number[] }) {
  const tiles = tilesOf(health, edges);
  const keys = useRowKeys(
    tiles.map((tile) => tile.id),
    true,
  );
  return (
    <dl className={styles.tiles} data-rows="">
      {tiles.map((tile) => (
        <div key={tile.id} data-tone={tile.tone} data-tile={tile.id} {...keys(tile.id)} {...keyTip(tipOf(tile))}>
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
