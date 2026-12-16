/** The Endpoints window when no route was found: three ways to get them listed. */
import { tx } from "@/platform/i18n";
import { open as pick } from "@/platform/dialog";
import { executeAction } from "@/platform/actions";
import { maybeAgentsService } from "@/workbench/contributions";
import { Button, Icon, T } from "@/ui";
import { projectContext, tellChat } from "../claude";
import { failed } from "../create";
import { readText } from "../files";
import { readOpenApi } from "../openapi";
import { loadApi, saveSetup, setupPath, useApi } from "../project";
import { relativeFrom } from "../setup";
import styles from "./Panel.module.css";

/** Takes the API's document from a file; its routes become the endpoints when the code has none. */
export async function chooseDocument(routes: boolean): Promise<void> {
  const { dir, root } = useApi.getState();
  const path = await pick({
    title: tx("Choose an OpenAPI Document"),
    defaultPath: root ?? undefined,
    filters: [{ name: "OpenAPI", extensions: ["json", "yaml", "yml"] }],
  });
  if (typeof path !== "string") return;
  const text = await readText(path);
  if (!text || !(await readOpenApi(text))) throw new Error(tx("That file isn't an OpenAPI document."));
  await saveSetup({ openapi: relativeFrom(dir, path), ...(routes ? { endpoints: "openapi" as const } : {}) });
  await loadApi();
}

const LIST_THEM = () =>
  [
    "List this project's HTTP endpoints for the IDE, which doesn't read its framework.",
    `Find every route in the code and write them to ${setupPath()} under "endpoints", keeping the file's other keys:`,
    '{"endpoints": [{"route": "GET /orders/{id}", "handler": "src/orders.py:31"}]}',
    "Write path parameters as {name}. Take handler paths from the project's root. Leave out nothing and invent nothing.",
  ].join("\n");

export function NoEndpoints() {
  return (
    <div className={styles.empty} data-no-endpoints>
      <Icon name="toolwindow-endpoints" size={20} className={styles.emptyIcon} />
      <b className={styles.title}>
        <T>No endpoints found</T>
      </b>
      <span className={styles.offerText}>
        <T>The IDE doesn't know how this project defines its routes.</T>
      </span>
      <div className={styles.emptyButtons}>
        {maybeAgentsService() && (
          <Button
            icon="agent-claude"
            onClick={() => void tellChat(projectContext(), LIST_THEM()).catch(failed("List endpoints"))}
          >
            Ask Claude to List Them
          </Button>
        )}
        <Button onClick={() => void chooseDocument(true).catch(failed("OpenAPI document"))}>
          Use an OpenAPI Document
        </Button>
        <Button onClick={() => void executeAction("http.newRequest")}>Type a Request</Button>
      </div>
    </div>
  );
}
