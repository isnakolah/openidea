import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

export const profileFiles = [
  "Inter-Regular.ttf",
  "Inter-Bold.ttf",
  "Inter-LICENSE.txt",
  "FluentCaption.ttf",
  "wine-LICENSE",
  "wine-COPYING.LIB",
  "profile.reg",
];

// Verify the loader, translation, display, setup and debugging components on every run.
export const runtimeFiles = [
  "bin/wine",
  "bin/wineserver",
  "share/wine/wine.inf",
  "lib/external/libfreetype.6.dylib",
  "lib/wine/aarch64-unix/libwow64fex.so",
  "lib/wine/aarch64-windows/winecfg.exe",
  "lib/wine/aarch64-windows/cmd.exe",
  "lib/wine/aarch64-unix/libarm64ecfex.so",
  "lib/wine/aarch64-unix/ntdll.so",
  "lib/wine/aarch64-unix/win32u.so",
  "lib/wine/aarch64-unix/winemac.so",
  "lib/wine/aarch64-windows/win32u.dll",
  "lib/wine/aarch64-windows/wineboot.exe",
  "lib/wine/aarch64-windows/reg.exe",
  "lib/wine/aarch64-windows/winedbg.exe",
];

export function hashFile(path: string) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

// Only patch the known Wine Aero resource. Preserve its offsets, header and other resources.
export function fluentTheme(runtime: string, profile: string) {
  const source = join(runtime, "lib/wine/aarch64-windows/aero.msstyles");
  if (hashFile(source) !== "e5787b3106a48be42ac0b11f3a4fca39024141609695d3b7e612286ebe917eab") {
    throw new Error("Unsupported Wine Aero theme. Use the tested Wine ARM64 12.0-rc3 distribution.");
  }
  const theme = readFileSync(source);
  const start = theme.indexOf(Buffer.from("[Globals]", "utf16le"));
  const end = theme.indexOf(Buffer.from([0, 0, 0]), start) + 1;
  const ini = readFileSync(join(profile, "FluentLight.ini"), "utf8").replace(/\r?\n/g, "\r\n");
  const data = Buffer.from(ini, "utf16le");
  if (start < 0 || end - start < data.length) throw new Error("Invalid Wine theme resource size.");
  theme.fill(0, start, end);
  data.copy(theme, start);
  return theme;
}
