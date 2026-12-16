/** What decides how Claude builds flows: a score holds as long as these files stay the same. */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "../..");
const api = "src/features/http-client/api";
const SOURCES = [
  `${api}/brief.ts`,
  `${api}/claude.ts`,
  `${api}/create.ts`,
  `${api}/good.ts`,
  `${api}/plans.ts`,
  `${api}/proposals.ts`,
  `${api}/tools.ts`,
  "crates/ide-host/src/mcp/api.rs",
];

export function sourcesHash(): string {
  const hash = createHash("sha256");
  for (const file of SOURCES) hash.update(file).update(readFileSync(join(root, file)));
  return hash.digest("hex").slice(0, 16);
}
