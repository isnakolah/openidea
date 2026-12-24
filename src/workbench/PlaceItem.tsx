/** The title bar's place button: in which folder Build, Run and the branch work, following the tab or kept at one. */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import { useProject } from "@/platform/project";
import { BarButton, Icon, MotionGroup, Popup } from "@/ui";
import {
  keepPlace,
  placeOfRoot,
  usePlaceState,
  useWorkPlace,
  useWorkPlaces,
  type PlaceState,
  type WorkPlace,
} from "./contributions";
import styles from "./PlaceItem.module.css";

/** From here down the menu opens to the left, as the button is near the window's middle. */
const NARROW = 860;

/** A place's folder as people know it: "orders", or "orders.worktrees/CRT-733" for a worktree. */
export function placeFolder(place: WorkPlace): string {
  const parts = place.root.split(/[\\/]+/).filter(Boolean);
  return parts.slice(place.isProject ? -1 : -2).join("/");
}

/** Words in the title bar that change over with the place. */
export function PlaceWords({ value }: { value: string }) {
  return (
    <MotionGroup when={value} page={value} className={styles.words}>
      {value}
    </MotionGroup>
  );
}

/** The first line of a menu about one place: "In orders.worktrees/CRT-733", and `note` when something is off there. */
export function PlaceHead({ place, note }: { place: WorkPlace; note?: string }) {
  const tx = useTx();
  const folder = placeFolder(place);
  return (
    <div className={styles.head} data-place-head="">
      <div className={styles.headFolder} title={place.root}>
        {tx`In ${folder}`}
      </div>
      {note && <div className={styles.note}>{note}</div>}
    </div>
  );
}

function usePlaceTooltip(place: WorkPlace | null, kept: boolean): string {
  const tx = useTx();
  if (!place) return "";
  const { ref, title, branch } = place;
  if (!place.isProject)
    return kept ? tx`Build and run in ${ref} ${title}, kept` : tx`Build and run in ${ref} ${title}, as the tab`;
  if (!branch) return kept ? tx`Build and run in ${ref} itself, kept` : tx`Build and run in ${ref} itself, as the tab`;
  return kept
    ? tx`Build and run in ${ref} itself, on ${branch}, kept`
    : tx`Build and run in ${ref} itself, on ${branch}, as the tab`;
}

export function PlaceItem() {
  const factory = useWorkPlaces((s) => s.factory);
  const kept = useWorkPlaces((s) => s.kept !== null);
  const place = useWorkPlace();
  const tooltip = usePlaceTooltip(place, kept);
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  if (!factory || !place) return null;
  // Following the tab the project goes without its name, which stands beside it. Kept, the pin says of what.
  const ref = place.isProject && !kept ? "" : place.ref;
  return (
    <>
      <BarButton
        ref={button}
        variant="title"
        className={styles.button}
        tooltip={tooltip}
        aria-label={tooltip}
        aria-haspopup="menu"
        aria-expanded={open}
        data-work-place={place.id}
        data-toolbar-icon-dropdown=""
        onClick={() => setOpen((v) => !v)}
      >
        <Icon name={kept ? "pin" : "folder"} size={14} className={styles.icon} />
        <span className={clsx(styles.ref, !ref && styles.noRef)} data-toolbar-label="">
          <PlaceWords value={ref} />
        </span>
        <Icon name="chevron-down" size={12} className={styles.chevron} />
      </BarButton>
      {open && <PlaceMenu anchor={button} onClose={() => setOpen(false)} />}
    </>
  );
}

function PlaceMenu({ anchor, onClose }: { anchor: { current: HTMLButtonElement | null }; onClose: () => void }) {
  const tx = useTx();
  const tab = useWorkPlaces((s) => s.tab);
  const kept = useWorkPlaces((s) => s.kept);
  const published = useWorkPlaces((s) => s.places);
  const root = useProject((s) => s.project?.root);
  const rows = useRef<HTMLDivElement>(null);
  const places = useMemo(() => {
    const project = published.find((p) => p.isProject) ?? placeOfRoot(root);
    const others = published.filter((p) => !p.isProject).sort((a, b) => a.order - b.order);
    return project ? [project, ...others] : others;
  }, [published, root]);
  const ofTab = places.find((p) => p.id === tab) ?? places.find((p) => p.isProject);
  const ref = ofTab?.ref;
  const choose = (id: string | null) => {
    onClose();
    keepPlace(id);
  };

  // A long list opens where the chosen place is.
  useEffect(() => {
    rows.current?.querySelector('[aria-checked="true"]')?.scrollIntoView({ block: "nearest" });
  }, []);

  const onKeyDown = (e: KeyboardEvent) => {
    const items = [...(rows.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const step: Record<string, number> = {
      ArrowDown: at + 1,
      ArrowUp: at < 0 ? items.length - 1 : at - 1,
      Home: 0,
      End: items.length - 1,
    };
    if (e.key === "Tab") {
      e.preventDefault();
      onClose();
      return;
    }
    const next = step[e.key];
    if (next === undefined || !items.length) return;
    e.preventDefault();
    items[(next + items.length) % items.length]?.focus();
  };

  return (
    <Popup
      open
      anchor={anchor}
      onClose={onClose}
      placement={window.innerWidth <= NARROW ? "bottom-end" : "bottom-start"}
      role="menu"
      aria-label={tx("Where Build and Run work")}
      className={styles.menu}
    >
      <div ref={rows} role="presentation" onKeyDown={onKeyDown}>
        <MenuRow checked={kept === null} mark="check" onChoose={() => choose(null)}>
          <span className={styles.title}>{tx("Follow the Tab")}</span>
          {ref && <span className={styles.state}>{tx`now ${ref}`}</span>}
        </MenuRow>
        <div role="separator" className={styles.separator} />
        <div role="group" aria-label={tx("Keep one place")}>
          <div className={styles.heading} aria-hidden="true">
            {tx("Keep one place")}
          </div>
          {places.map((place) => (
            <PlaceRow key={place.id} place={place} kept={kept === place.id} onChoose={() => choose(place.id)} />
          ))}
        </div>
      </div>
    </Popup>
  );
}

const TONES: Record<PlaceState["tone"], string | undefined> = {
  danger: styles.danger,
  info: styles.info,
  muted: undefined,
};

function PlaceRow({ place, kept, onChoose }: { place: WorkPlace; kept: boolean; onChoose: () => void }) {
  const tx = useTx();
  const state = usePlaceState(place.root);
  const folder = placeFolder(place);
  const { branch } = place;
  return (
    <MenuRow
      checked={kept}
      mark="pin"
      tooltip={branch ? tx`${folder}, on ${branch}` : folder}
      onChoose={onChoose}
      id={place.id}
    >
      {!place.isProject && <span className={styles.rowRef}>{place.ref}</span>}
      <span className={styles.title}>{place.title}</span>
      {state && <span className={clsx(styles.state, TONES[state.tone])}>{state.text}</span>}
    </MenuRow>
  );
}

/** One choice: the pointer moves the focus with it, so there is only ever one highlighted row. */
function MenuRow({
  checked,
  mark,
  tooltip,
  id,
  onChoose,
  children,
}: {
  checked: boolean;
  mark: "check" | "pin";
  tooltip?: string;
  id?: string;
  onChoose: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={checked}
      tabIndex={-1}
      className={styles.row}
      title={tooltip}
      data-place={id}
      data-autofocus={checked ? "" : undefined}
      onPointerMove={(e) => {
        if (document.activeElement !== e.currentTarget) e.currentTarget.focus({ preventScroll: true });
      }}
      onClick={onChoose}
    >
      <span className={styles.mark}>{checked && <Icon name={mark} size={14} />}</span>
      {children}
    </button>
  );
}
