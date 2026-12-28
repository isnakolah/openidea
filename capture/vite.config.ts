/** The app as the capture opens it: the project's own config, with class names the book can keep. */
import { fileURLToPath } from "node:url";
import { defineConfig, mergeConfig, type UserConfig } from "vite";
import project from "../vite.config.ts";
import { scopedName, sheetFiles, sheetNames, sourceOf } from "./sheets.ts";

const root = fileURLToPath(new URL("..", import.meta.url));

export default defineConfig(async (env) => {
  const names = sheetNames(sheetFiles(root));
  const config = mergeConfig((await project({ ...env, mode: "development" })) as UserConfig, {
    root,
    mode: "development",
    // Its own cache, so a capture never makes the running app load everything again.
    cacheDir: "node_modules/.vite-capture",
    css: {
      modules: {
        generateScopedName(local: string, file: string) {
          const sheet = names.get(sourceOf(file, root));
          if (!sheet) throw new Error(`${sourceOf(file, root)} has no name in the book`);
          return scopedName(sheet, local);
        },
      },
    },
    server: { port: 1470, strictPort: false, host: "127.0.0.1", hmr: false },
    optimizeDeps: { entries: ["index.html", "capture/parts/index.html"] },
  } satisfies UserConfig);
  // Files may change while a capture runs; it must not reload a page for that.
  config.server = { ...config.server, watch: null };
  return config;
});
