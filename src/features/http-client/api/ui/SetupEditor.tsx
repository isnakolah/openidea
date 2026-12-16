/** API Setup: what was found about the project's API, where, and the one press that changes each part. */
import { useEffect } from "react";
import { tx } from "@/platform/i18n";
import { editorService } from "@/workbench/contributions";
import { Button, Icon, IconButton, Select, T } from "@/ui";
import { failed } from "../create";
import { chooseApi, setupPath, useApi, webConfig } from "../project";
import { apiName, parts } from "../ready";
import { addAnother, change, lookAgain, nameOfApi, useKnown } from "../setupParts";
import { Banner } from "./Parts";
import styles from "./Tabs.module.css";

export function SetupEditor() {
  const known = useKnown();
  const { apis, dir, address, setupBroken } = useApi();
  useEffect(() => void lookAgain(), []);
  const list = parts(known);
  const ready = list.filter((p) => p.state === "ok").length;
  return (
    <div className={styles.tab} data-api-setup>
      <div className={styles.head}>
        <Icon name="toolwindow-endpoints" size={16} className={styles.mark} />
        {apis.length > 1 ? (
          <Select
            aria-label="API"
            value={dir}
            options={apis.map((d) => ({ value: d, label: nameOfApi(d), verbatim: true }))}
            onChange={(d) => void chooseApi(d).then(lookAgain)}
          />
        ) : (
          <span className={styles.title}>{apiName(webConfig(), address)}</span>
        )}
        <span className={styles.note} role="status">
          {tx`${ready} of ${list.length} ready`}
        </span>
        <IconButton icon="refresh" size="small" title="Look Again" onClick={() => void lookAgain()} />
        <Button icon="plus" onClick={() => void addAnother().catch(failed("Add Another API"))}>
          Add Another API
        </Button>
      </div>
      <div className={styles.scroll}>
        {setupBroken && (
          <div className={styles.banner}>
            <Banner
              tone="bad"
              icon="error"
              actions={
                <Button size="small" onClick={() => void editorService().openFile(setupPath(), { focus: true })}>
                  Open File
                </Button>
              }
            >
              <T>http/api.json isn’t valid JSON, so nothing in it is used.</T>
            </Banner>
          </div>
        )}
        <table className={styles.parts}>
          <colgroup>
            <col style={{ width: "19%" }} />
            <col style={{ width: "36%" }} />
            <col style={{ width: "27%" }} />
            <col />
          </colgroup>
          <thead>
            <tr>
              <th />
              <th>
                <T>Found</T>
              </th>
              <th>
                <T>From</T>
              </th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list.map((p) => (
              <tr key={p.id} data-part={p.id} data-state={p.state}>
                <th scope="row">
                  <span className={styles.partName}>
                    <Icon
                      name={p.state === "ok" ? "check" : p.state === "warn" ? "warning" : "api-uncovered"}
                      size={16}
                      label={
                        p.state === "ok" ? tx("Ready") : p.state === "warn" ? tx("One step away") : tx("Not set up")
                      }
                      className={p.state === "ok" ? styles.ok : p.state === "warn" ? styles.warn : styles.mark}
                    />
                    <T>{p.title}</T>
                  </span>
                </th>
                <td title={p.found}>{p.found}</td>
                <td className={styles.partFrom} title={p.from}>
                  {p.from}
                </td>
                <td className={styles.partAction}>
                  <Button
                    size="small"
                    aria-label={`${tx(p.action)}: ${tx(p.title)}`}
                    onClick={() => void change(p).catch(failed(p.title))}
                  >
                    {p.action}
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className={styles.foot}>
          <T>
            Saved in http/api.json with the project, so your team and Claude use the same setup. Nothing here is needed
            to send a request.
          </T>
        </p>
      </div>
    </div>
  );
}
