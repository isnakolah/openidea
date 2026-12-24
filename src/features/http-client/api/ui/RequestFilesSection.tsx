/** "Request Files" in the Endpoints window: the `.http` files that aren't flows. */
import { useEffect, useMemo, useState } from "react";
import { T, Icon, IconButton, showContextMenu, Tree } from "@/ui";
import { useProject } from "@/platform/project";
import { failed } from "../create";
import { openFlow } from "../open";
import { useApi } from "../project";
import { newRequestFile, useRequestFiles, watchRequestFiles } from "../requestFiles";
import styles from "./Panel.module.css";

interface Row {
  path: string;
  name: string;
  folder: string;
}

export function RequestFilesSection({ query, always }: { query: string; always: boolean }) {
  const root = useProject((s) => s.project?.root ?? null);
  const paths = useRequestFiles((s) => s.paths);
  const flows = useApi((s) => s.flows);
  const [open, setOpen] = useState(true);
  useEffect(() => watchRequestFiles(), [root]);
  const all = useMemo<Row[]>(() => {
    const own = new Set(flows.map((f) => f.path));
    return paths
      .filter((p) => !own.has(p))
      .map((path) => {
        const rel = root && path.startsWith(`${root}/`) ? path.slice(root.length + 1) : path;
        const at = rel.lastIndexOf("/");
        return { path, name: rel.slice(at + 1), folder: at < 0 ? "" : rel.slice(0, at) };
      });
  }, [paths, flows, root]);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const rows = all.filter((r) => words.every((w) => `${r.folder}/${r.name}`.toLowerCase().includes(w)));
  if (!all.length && !always) return null;
  return (
    <section className={styles.section} aria-labelledby="request-files">
      <div className={styles.head}>
        <button type="button" className={styles.toggle} aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon name={open ? "chevron-down" : "chevron-right"} size={16} className={styles.mark} />
          <span id="request-files" className={styles.title}>
            <T>Request Files</T>
          </span>
          <span className={styles.note}>{all.length}</span>
        </button>
        <IconButton
          icon="plus"
          size="small"
          title="New Request File"
          onClick={() => void newRequestFile().catch(failed("New Request File"))}
        />
      </div>
      {open && rows.length > 0 && (
        <div className={styles.list} style={{ height: Math.min(rows.length, 6) * 24 + 8 }}>
          <Tree<Row>
            roots={rows}
            getKey={(r) => r.path}
            getLabel={(r) => r.name}
            getChildren={() => undefined}
            isExpandable={() => false}
            multiSelect={false}
            rowHeight={24}
            aria-label="Request Files"
            renderNode={(r) => (
              <span className={styles.row} title={r.path}>
                <Icon name="file-http" size={16} className={styles.mark} />
                <span className={styles.name}>{r.name}</span>
                <span className={styles.right}>{r.folder}</span>
              </span>
            )}
            onActivate={(r) => openFlow(r.path)}
            onContextMenu={(r, _s, e) =>
              r &&
              showContextMenu(e, [
                { id: "open", label: "Open", icon: "file-http", run: () => openFlow(r.path) },
                { id: "source", label: "Open Source", run: () => openFlow(r.path, { view: "source" }) },
              ])
            }
          />
        </div>
      )}
    </section>
  );
}
