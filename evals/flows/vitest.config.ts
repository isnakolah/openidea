/** `pnpm eval:flows`: the frontend's own modules, a real `openidea-server`, the sample APIs and Claude. */
import { defineConfig } from "vitest/config";
import viteConfig from "../../vite.config.ts";

const base = viteConfig({ command: "serve", mode: "test" });

export default defineConfig({
  ...base,
  test: {
    ...base.test,
    // Not merged: merging would join the two lists, and run every unit test after the samples.
    include: ["evals/flows/**/*.eval.ts"],
    testTimeout: 60 * 60_000,
    hookTimeout: 5 * 60_000,
    fileParallelism: false,
    // A process of its own, which can be ended whatever a feature still has open.
    pool: "forks",
    teardownTimeout: 5_000,
    // Said as it happens: a run takes minutes.
    disableConsoleIntercept: true,
  },
});
