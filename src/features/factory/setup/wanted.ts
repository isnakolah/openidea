/** The setup whose tab the person has open; every window of this app reads it. */
const WANTED = "factory.setup.tab";

export const wantedTab = (): string | null => {
  try {
    return localStorage.getItem(WANTED);
  } catch {
    return null;
  }
};

export function wantTab(id: string) {
  try {
    localStorage.setItem(WANTED, id);
  } catch {
    // Storage unavailable: the tab stays in its own window only.
  }
}

export function dropTab() {
  try {
    localStorage.removeItem(WANTED);
  } catch {
    // As above.
  }
}
