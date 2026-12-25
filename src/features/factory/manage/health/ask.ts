/**
 * Asking the Lead about something in Health. There is one box to write in: the one under the page, or the
 * Lead's own while its window is open. What was begun in the first goes on in the second.
 */
import { useSyncExternalStore } from "react";
import type { Health } from "@/platform/ipc";
import {
  AGENTS_WINDOW,
  conversationRow,
  pickedAgent,
  usePickedAgent,
  useTalkView,
  writeInTalk,
} from "@/workbench/contributions";
import { isToolWindowVisible, useToolWindowLayout } from "@/workbench/toolwindows/store";
import { talkId, useBox } from "../../place/context";
import { LEAD_ROW } from "../../place/leadRow";
import { wordsOf } from "../healthWords";
import { textOf } from "./ruleWords";
import { HEALTH_BOX, healthNow, useHealthPage } from "./state";

const isLead = (picked: string | null) => picked !== null && conversationRow(picked) === LEAD_ROW;
const windowShown = () => isToolWindowVisible(AGENTS_WINDOW);

/** The Lead's conversation is on the screen, with its message box. */
const leadShown = () => windowShown() && isLead(pickedAgent());

export function useLeadShown(): boolean {
  const shown = useSyncExternalStore(useToolWindowLayout.subscribe, windowShown);
  const picked = usePickedAgent();
  const drawn = useTalkView((s) => s.view !== null);
  return shown && drawn && isLead(picked);
}

/** The words of what is asked about, for the Lead to read; its name when they are gone. */
export function quoted(health: Health | null, { id, name }: { id: string; name: string }): string {
  const rule = health?.rules.find((r) => r.id === id);
  if (rule) return textOf(rule);
  const proposal = health?.proposals?.find((p) => p.id === id);
  if (proposal) return proposal.text;
  const suggestion = [...(health?.suggestions ?? []), ...(health?.putOff ?? [])].find((s) => s.id === id);
  return suggestion ? wordsOf(suggestion) : name;
}

/** What stands in the box under Health goes on in the Lead's box, with the caret after it. */
export function goOnWithLead(): void {
  const { about, draft } = useHealthPage.getState();
  if (!about && !draft) return;
  if (about) {
    const quote = { label: about.name, text: quoted(healthNow(), about), task: null };
    useBox.setState({ quote, of: about.id, asked: null, task: null, dropped: null });
  }
  useHealthPage.setState({ about: null, draft: "" });
  writeInTalk(talkId(), draft);
}

/** Puts it in the box and focuses that, once a menu it was chosen in has closed. */
export function askAbout(id: string, name: string): void {
  useHealthPage.setState({ about: { id, name } });
  setTimeout(() => {
    if (leadShown() && useTalkView.getState().view) goOnWithLead();
    else document.getElementById(HEALTH_BOX)?.focus();
  });
}
