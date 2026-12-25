/** Customize, Plugins and Settings at the end of the welcome window's title bar. */
import { useRef, useState } from "react";
import { IconButton, Menu, type MenuItem } from "@/ui";
import { useSettingsPages } from "@/workbench/contributions";
import { useSession } from "./session";
import { PLUGINS_PAGE, showPage, useWelcome, type WelcomePage } from "./welcomeStore";

export const GEAR_MENU: MenuItem[] = [
  { kind: "action", action: "file.settings" },
  { kind: "action", action: "settings.keymap" },
  { kind: "action", action: "plugins.installFromDisk" },
  { kind: "separator" },
  { kind: "action", action: "help.keymapReference" },
  { kind: "action", action: "help.showLog" },
  { kind: "action", action: "app.checkForUpdates" },
  { kind: "separator" },
  { kind: "action", action: "app.about" },
];

export function WelcomeTools() {
  const page = useWelcome((s) => s.page);
  const plugins = useSettingsPages((s) => s.pages.has(PLUGINS_PAGE));
  const reopening = useSession((s) => s.reopening);
  const [open, setOpen] = useState(false);
  const gear = useRef<HTMLButtonElement>(null);
  const toggle = (id: WelcomePage) => () => showPage(page === id ? "projects" : id);
  if (reopening) return null;
  return (
    <>
      <IconButton icon="sun" title="Customize" pressed={page === "customize"} onClick={toggle("customize")} />
      {plugins && <IconButton icon="plugin" title="Plugins" pressed={page === "plugins"} onClick={toggle("plugins")} />}
      <IconButton
        ref={gear}
        icon="settings"
        title="Settings"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      />
      <Menu
        open={open}
        onClose={() => setOpen(false)}
        anchor={gear}
        items={GEAR_MENU}
        placement="bottom-end"
        aria-label="Settings"
      />
    </>
  );
}
