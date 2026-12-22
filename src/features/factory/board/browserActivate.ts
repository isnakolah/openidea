import { createElement } from "react";
import { registerActions } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { openInDefaultBrowser } from "@/platform/openUrl";
import { lazyComponent } from "@/ui";
import { useBrowserPages } from "@/workbench/contributions";
import { useFactory } from "../store";
import { atWork, driverOf, isHeld, SIZES, useBrowserView, type Shown } from "./browserModel";
import { history, hold, look, openInBrowser, start, watch } from "./browserRun";
import { registerWorkView } from "./workViews";

const BrowserView = lazyComponent(() => import("./BrowserView").then((m) => m.BrowserView));

/** `{ task }` with a number, or `null` for the merged result. */
function shownIn(arg: unknown): Shown | null {
  const task = (arg as { task?: number | null } | null | undefined)?.task;
  return task === null ? "merged" : (task ?? null);
}

const pageOnScreen = () => look()?.page ?? null;

export function activateBrowserView(): () => void {
  const category = "Software Factory";
  const when = "factoryOpen";
  const disposers = [
    registerWorkView({
      id: "browser",
      dot: (factory) => {
        const { service } = useBrowserPages.getState();
        const drives = atWork(factory).some((c) => {
          const member = driverOf(factory, c.id, service);
          return member !== null && !isHeld(factory, member);
        });
        return drives ? tx("The product is being tried now") : null;
      },
      render: () => createElement(BrowserView),
    }),
    registerActions([
      {
        id: "factory.browser.open",
        title: "Watch the Product Run",
        description: "The result of a task or of everything merged, in the Browser view of Work",
        category,
        icon: "web",
        keywords: ["browser", "tester", "try", "preview", "result"],
        when,
        run: ({ arg }) => watch(shownIn(arg)),
      },
      {
        id: "factory.browser.start",
        title: "Start the Result",
        description: "Runs the result of a task, or the merged one, and shows it in Work",
        category,
        icon: "run",
        when,
        enabled: ({ arg }) => shownIn(arg) !== null || !!look()?.startable.length,
        run: async ({ arg }) => {
          const shown = shownIn(arg) ?? look()?.startable[0] ?? null;
          if (shown === null) return;
          await watch(null);
          await start(shown);
        },
      },
      {
        id: "factory.browser.takeOver",
        title: "Take Over the Product",
        description: "The member that drives the running product stops at its next step, and the page is yours",
        category,
        when,
        enabled: () => {
          const now = look();
          return !!now?.driver && !now.held;
        },
        run: () => hold(true),
      },
      {
        id: "factory.browser.handBack",
        title: "Hand Back the Product",
        description: "The member that was driving goes on from the step it was at",
        category,
        when,
        enabled: () => !!look()?.held,
        run: () => hold(false),
      },
      {
        id: "factory.browser.back",
        title: "Back",
        category,
        icon: "arrow-left",
        hidden: true,
        when,
        run: () => history("back"),
      },
      {
        id: "factory.browser.forward",
        title: "Forward",
        category,
        icon: "arrow-right",
        hidden: true,
        when,
        run: () => history("forward"),
      },
      {
        id: "factory.browser.reload",
        title: "Reload",
        category,
        icon: "refresh",
        hidden: true,
        keymap: true,
        when,
        keyWhen: "factoryBrowserFocus",
        run: () => history("reload"),
      },
      {
        id: "factory.browser.size",
        title: "Change the Device",
        category,
        hidden: true,
        when,
        run: ({ arg }) => {
          const size = SIZES.find((s) => s.id === (arg as { size?: string } | null)?.size);
          if (size) useBrowserView.setState({ size: size.id });
        },
      },
      {
        id: "factory.browser.openInBrowser",
        title: "Open in the Browser Tab",
        category,
        hidden: true,
        when,
        run: () => openInBrowser(),
      },
      {
        id: "factory.browser.openOutside",
        title: "Open in Default Browser",
        category,
        hidden: true,
        when,
        run: async () => {
          const url = look()?.url;
          if (url) await openInDefaultBrowser(url);
        },
      },
      {
        id: "factory.browser.inspect",
        title: "Open Web Inspector",
        category,
        icon: "web-inspector",
        hidden: true,
        when,
        run: () => {
          const page = pageOnScreen();
          if (page) useBrowserPages.getState().service?.inspect(page);
        },
      },
    ]),
    // Another project has other tasks.
    useFactory.subscribe((s, before) => {
      if (s.factory?.projectId !== before.factory?.projectId)
        useBrowserView.setState({ chosen: null, starting: null, opened: null });
    }),
  ];
  return () => disposers.reverse().forEach((d) => d());
}
