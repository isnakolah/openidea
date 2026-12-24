import { useState } from "react";
import { BarButton, Icon, IconButton, ToolbarGroup } from "@/ui";
import { MotionGroup, mo, Sweep } from "@/ui/motion";
import { executeAction } from "@/platform/actions";
import { useContextKeys } from "@/platform/context";
import { useTx } from "@/platform/i18n";
import { shortcutLabel } from "@/platform/keymap";
import { useWorkPlace, useWorkPlaces } from "@/workbench/contributions";
import { BuildMenu } from "./BuildMenu";
import { buildSentence, buildSign, refreshMarks, useBuildMark, useBuildable } from "./places";
import { BUILD_RUNNING } from "./store";
import styles from "./Build.module.css";

const SIGNS = { passed: "done-small", failed: "failed-small" } as const;

/**
 * Build in the main toolbar: the hammer builds the place Run works in, with the sign of its last
 * build, and the arrow opens what is known about that. In the project itself the hammer targets
 * the selected run configuration when it has a module or a CMake target of its own.
 */
export function BuildTitleItem() {
  const tx = useTx();
  const place = useWorkPlace();
  const factory = useWorkPlaces((s) => s.factory);
  const mark = useBuildMark(place?.root ?? null);
  const shown = useBuildable(place);
  const cmake = useContextKeys((c) => (typeof c["run.cmakeBuild"] === "string" ? c["run.cmakeBuild"] : null));
  const target = useContextKeys((c) => (typeof c["run.buildTarget"] === "string" ? c["run.buildTarget"] : null));
  const configured = useContextKeys((c) =>
    typeof c["run.buildTargetName"] === "string" ? c["run.buildTargetName"] : null,
  );
  const own = useContextKeys((c) => !!c[BUILD_RUNNING]);
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  if (!place || !shown) return null;

  const { root, ref, isProject } = place;
  const targetName = isProject ? configured : null;
  const label = factory ? tx`Build in ${ref}` : tx("Build");
  const title = targetName ? tx`Build '${targetName}'` : factory ? label : tx("Build Project");
  const shortcut = isProject && target ? undefined : shortcutLabel("build.buildProject");
  const building = !!mark?.running;
  const running = own || building;
  const sign = running ? "none" : buildSign(mark);
  const share = mark?.running ? mark.share : null;

  const build = () => {
    if (running) return;
    if (!isProject) void executeAction("build.buildProject", { place: root });
    else if (cmake) void executeAction("build.buildProject", { cmake });
    else if (target) void executeAction("build.buildModule", { target });
    else void executeAction("build.buildProject");
  };

  return (
    <ToolbarGroup aria-label={label}>
      <div className={styles.build}>
        <IconButton
          icon="build-project"
          size="large"
          iconSize={16}
          className={styles.hammer}
          title={title}
          shortcut={shortcut}
          // Not `disabled`: the hammer keeps the focus while it builds.
          aria-disabled={running || undefined}
          onClick={build}
        />
        <MotionGroup key={root} when={sign} className={styles.sign}>
          <span aria-hidden="true" data-sign={sign} {...mo("build-sign", undefined, { value: sign })}>
            {sign !== "none" && <Icon name={SIGNS[sign]} size={10} className={styles[`sign-${sign}`]} />}
          </span>
        </MotionGroup>
      </div>
      <BarButton
        ref={setAnchor}
        variant="title"
        className={styles.arrow}
        tooltip={buildSentence(mark)}
        aria-label={buildSentence(mark)}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          if (!open) void refreshMarks();
          setOpen(!open);
        }}
      >
        <Icon name="chevron-down" size={12} />
      </BarButton>
      {running && (
        <span className={styles.progress} aria-hidden="true">
          {share === null ? (
            <Sweep className={styles.unknown} />
          ) : (
            <span className={styles.known} style={{ transform: `scaleX(${share})` }} />
          )}
        </span>
      )}
      <BuildMenu open={open} anchor={anchor} place={place} mark={mark} label={label} onClose={() => setOpen(false)} />
    </ToolbarGroup>
  );
}
