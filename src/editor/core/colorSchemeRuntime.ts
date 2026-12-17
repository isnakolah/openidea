/**
 * Applies Settings › Editor › Color Scheme (scheme + attribute overrides) as one
 * stylesheet, and Editor › Font as the root's `--openidea-editor-*` font variables
 * and Typography Settings' `--fw-code` / `--fw-code-bold`, so every view of file text
 * follows them. When the IDE theme turns light or dark, a chosen
 * scheme of the other kind is switched back to the theme's own, unless it was chosen
 * in the same change as the theme (one Apply of both).
 */
import { useProject } from "@/platform/project";
import { editorFontVars, editorPrefs, fontWeightVars } from "@/platform/editorSettings";
import { schemeAfterThemeChange, schemeCss, schemeSourceFingerprint } from "@/platform/colorScheme";
import { call, commands, isTauri } from "@/platform/ipc";
import { useSystemFontStore } from "@/platform/systemFonts";
import { useContributedSchemes } from "@/platform/themes";

function fontVars(): Record<string, string> {
  const settings = useProject.getState().settings;
  const prefs = editorPrefs(settings);
  return { ...editorFontVars(settings), ...fontWeightVars(prefs.fontWeight, prefs.boldFontWeight) };
}

/** The stylesheet the last window built, and what it was built from. */
const STORED_SCHEME_KEY = "openidea.schemeCss";
/** Root attributes the stylesheet depends on. */
const SCHEME_ATTRIBUTES = ["data-theme", "data-contrast", "data-color-theme", "data-plugin-theme", "data-red-green"];

/**
 * Everything `schemeCss` reads, as one string: the scheme setting, its overrides and imported
 * schemes, the theme plugins' schemes, the root's theme attributes and this build's tokens. Equal
 * strings give the same stylesheet.
 */
export function schemeInputsKey(root: HTMLElement): string {
  const settings = useProject.getState().settings;
  const prefs = editorPrefs(settings);
  return JSON.stringify([
    schemeSourceFingerprint(),
    settings?.editor?.colorScheme ?? null,
    prefs.colorOverrides ?? null,
    prefs.customSchemes ?? null,
    useContributedSchemes.getState().schemes,
    SCHEME_ATTRIBUTES.map((name) => root.getAttribute(name)),
  ]);
}

/**
 * The scheme stylesheet for `key`: the one built last in this window, or by the last window when
 * built from the same inputs (a new window then skips parsing `tokens.css` and resolving its
 * variables), else `build()`, which is stored for the next window.
 */
export function storedSchemeCss(key: string, build: () => string): string {
  try {
    const stored = JSON.parse(localStorage.getItem(STORED_SCHEME_KEY) ?? "null") as { key?: string; css?: string };
    if (stored?.key === key && typeof stored.css === "string") return stored.css;
  } catch {
    // Unreadable storage: build it.
  }
  const css = build();
  try {
    localStorage.setItem(STORED_SCHEME_KEY, JSON.stringify({ key, css }));
  } catch {
    // Full or unavailable storage: the next window builds it too.
  }
  return css;
}

export function installColorScheme(): () => void {
  if (typeof document === "undefined") return () => {};
  const el = document.createElement("style");
  el.id = "openidea-editor-color-scheme";
  document.head.appendChild(el);
  const root = document.documentElement;
  let builtFor: string | null = null;
  const apply = () => {
    const settings = useProject.getState().settings;
    const prefs = editorPrefs(settings);
    const key = schemeInputsKey(root);
    if (key !== builtFor) {
      builtFor = key;
      const css = storedSchemeCss(key, () =>
        schemeCss(settings?.editor?.colorScheme, prefs.colorOverrides, undefined, prefs.customSchemes),
      );
      if (el.textContent !== css) el.textContent = css;
    }
    for (const [name, value] of Object.entries(fontVars()))
      if (!value) root.style.removeProperty(name);
      else if (root.style.getPropertyValue(name) !== value) root.style.setProperty(name, value);
  };
  let kind = root.dataset.theme;
  // The scheme set by the latest settings change, until the next task: the theme's
  // `data-theme` change from the same change is observed before then.
  let picked: string | undefined;
  let clearPicked: ReturnType<typeof setTimeout> | undefined;
  const followTheme = () => {
    const next = root.dataset.theme;
    if (next === kind) return;
    const previous = kind;
    kind = next;
    const settings = useProject.getState().settings;
    if (!previous || !settings || (next !== "light" && next !== "dark")) return;
    if (picked !== undefined && picked === settings.editor?.colorScheme) return;
    const scheme = schemeAfterThemeChange(settings.editor?.colorScheme, next, editorPrefs(settings).customSchemes);
    if (scheme === null) return;
    if (!isTauri()) {
      useProject.setState({ settings: { ...settings, editor: { ...settings.editor, colorScheme: scheme } } });
      return;
    }
    call(commands.settingsSet("global", "editor.colorScheme", JSON.stringify(scheme))).then(
      (updated) => useProject.setState({ settings: updated }),
      (e) => console.warn("[color scheme] cannot follow the theme", e),
    );
  };
  apply();
  const unsubscribe = useProject.subscribe((s, prev) => {
    if (s.settings === prev.settings) return;
    apply();
    const scheme = s.settings?.editor?.colorScheme;
    if (scheme === prev.settings?.editor?.colorScheme) return;
    picked = scheme;
    clearTimeout(clearPicked);
    clearPicked = setTimeout(() => (picked = undefined));
  });
  // The installed font list arrives after startup and changes how a family resolves (`monoFontFamily`).
  const unsubscribeFonts = useSystemFontStore.subscribe(apply);
  // Theme plugins contribute schemes as they load, unload or update: re-apply while one is chosen.
  const unsubscribeSchemes = useContributedSchemes.subscribe(apply);
  const observer =
    typeof MutationObserver !== "undefined"
      ? new MutationObserver(() => {
          apply();
          followTheme();
        })
      : null;
  observer?.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme", "data-contrast", "data-color-theme", "data-plugin-theme", "data-red-green"],
  });
  return () => {
    unsubscribe();
    unsubscribeFonts();
    unsubscribeSchemes();
    clearTimeout(clearPicked);
    observer?.disconnect();
    el.remove();
    for (const name of Object.keys(fontVars())) root.style.removeProperty(name);
  };
}
