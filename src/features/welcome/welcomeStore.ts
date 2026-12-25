import { create } from "zustand";

/** What Welcome shows beside the list: the highlighted project, how to start one, or a page of its title bar. */
export type WelcomePage = "projects" | "start" | "customize" | "plugins";

export const useWelcome = create<{ page: WelcomePage }>(() => ({ page: "projects" }));

export const showPage = (page: WelcomePage) => useWelcome.setState({ page });

/** Settings page id contributed by the plugins feature (embedded as Welcome › Plugins). */
export const PLUGINS_PAGE = "plugins";
