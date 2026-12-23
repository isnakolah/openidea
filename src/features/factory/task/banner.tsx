/** Above a file of a task's own checkout, after Edit There: whose files these are, and the way back. */
import { useDocMeta } from "@/editor/core/model/document";
import { tx } from "@/platform/i18n";
import { useProject } from "@/platform/project";
import { Button } from "@/ui";
import type { EditorBanner } from "@/workbench/contributions";
import { nameOf } from "../shared/names";
import { Note } from "../shared/ui";
import { useFactory } from "../store";
import { goBack, usePlace } from "./open";
import { inFolder } from "./places";

const inside = (path: string, folder: string) => path.startsWith(`${folder.replace(/[\\/]+$/, "")}/`);

export function usePlaceBanner(path: string): EditorBanner | null {
  const detail = useFactory((s) => (s.openTask === null ? undefined : s.details.get(s.openTask)));
  const kept = useFactory((s) => s.factory?.delegation.protected);
  const root = useProject((s) => s.project?.root);
  const unsaved = useDocMeta((s) => !!s[path]?.dirty);
  if (!detail || !root || !inside(path, root)) return null;
  const { state } = detail.card;
  const file = path.slice(root.length + 1).replaceAll("\\", "/");
  const keeps = kept?.find((g) => inFolder(file, g));
  if (keeps) return { text: tx`You kept ${keeps} for yourself. Agents can read this file, not change it.` };
  if (detail.workspace.path?.replace(/[\\/]+$/, "") !== root) return null;
  const place = tx`These are the files of ${nameOf(detail.card)}.`;
  const more =
    state === "testing"
      ? unsaved
        ? tx("Your edit is kept, but is not part of what is being tried out now.")
        : tx("What you change here is not part of what is being tried out now.")
      : "";
  return { text: more ? `${place} ${more}` : place };
}

export function PlaceBanner({ banner }: { path: string; banner: EditorBanner }) {
  const away = usePlace((s) => s.from !== null);
  return (
    <Note
      tone="info"
      action={
        away && (
          <Button size="small" onClick={() => void goBack()}>
            Back to Your Files
          </Button>
        )
      }
    >
      {banner.text}
    </Note>
  );
}
