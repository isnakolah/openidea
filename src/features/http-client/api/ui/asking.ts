/** What Claude is asked about at each place, and the things people ask for there. */
import { tx } from "@/platform/i18n";
import type { EndpointEntry } from "@/workbench/contributions";
import { endpointContext, flowContext, projectContext, requestContext, resultContext, staleContext } from "../claude";
import { goneSteps, routeName } from "../cover";
import { readBody, setBodyText } from "../form";
import { entries, type ApiFile } from "../project";
import { useRuns, type Run } from "../runs";
import { changeStep, useDrafts } from "../send";
import type { Asking, ClaudeAction } from "./Parts";

/** Where answers about flows, groups and the whole API are shown. */
export const FLOWS_PLACE = "flows";

export const STALE_STEP: readonly ClaudeAction[] = [
  { label: "What Changed?", to: "here", prompt: "What changed in the routes this flow uses, and in which commit?" },
  { label: "Update the Flow", to: "chat", prompt: "Update this flow for the routes that changed, then run it." },
];
export const FAILED_STEP: readonly ClaudeAction[] = [
  { label: "Explain Why It Failed", to: "here", prompt: "Why did this step fail?" },
  {
    label: "Fix the Code",
    to: "chat",
    prompt: "This step of the flow fails because the API is wrong. Fix the code, then run the flow again.",
  },
  {
    label: "Change the Check",
    to: "chat",
    prompt:
      "This step's check is out of date. Change the check to what the API should answer, then run the flow again.",
  },
];
export const ANY_STEP: readonly ClaudeAction[] = [
  { label: "Explain This Step", to: "here", prompt: "What does this step do, and why is it in the flow?" },
  {
    label: "Add Missing Checks",
    to: "chat",
    prompt: "Add the checks this step is missing, then run the flow again.",
  },
];

const isList = (text: string) => {
  try {
    return Array.isArray(JSON.parse(text));
  } catch {
    return false;
  }
};

/** The JSON body in an answer: fenced, between words or alone; null when there is none. */
export function jsonIn(answer: string): string | null {
  const open = answer.search(/[{[]/);
  const between = open < 0 ? "" : answer.slice(open, Math.max(answer.lastIndexOf("}"), answer.lastIndexOf("]")) + 1);
  const whole = [/```\w*\n([\s\S]*?)```/.exec(answer)?.[1], answer, between]
    .map((t) => t?.trim() ?? "")
    .find((t) => t && (readBody(t) ?? isList(t)));
  return whole ?? null;
}

/** Claude writes the body; it goes into the form, where it can still be changed. */
const fillIn = (route: string): ClaudeAction => ({
  label: "Fill It In",
  to: "here",
  prompt:
    "Write a realistic body for this request, valid for its fields. Keep every {{name}} that is there. " +
    "Reply with the JSON alone: no words and no code fence.",
  take: (answer) => {
    const body = jsonIn(answer);
    if (body === null) return null;
    changeStep(route, (s) => setBodyText(s, body));
    return tx("Filled in. Look it over before you send it.");
  },
});

/** An endpoint and its request, as the panel has it; the answer is shown in its panel. */
export function askEndpoint(entry: EndpointEntry, last: { run: Run; step: number } | null = null): Asking {
  const route = routeName(entry);
  const draft = useDrafts.getState().byRoute[route];
  const body = /^(?:POST|PUT|PATCH)$/.test(entry.method);
  return {
    place: `endpoint:${route}`,
    about: tx("this endpoint"),
    hint: tx("With the form, what it needs first, its handler, what the document says and the last answer."),
    context: () => (draft ? requestContext(draft, last) : endpointContext(entry)),
    actions: [
      { label: "What Does It Do?", to: "here", prompt: "What does this endpoint do, and who may call it?" },
      { label: "What Should I Send Here?", to: "here", prompt: "What should I send here, field by field?" },
      ...(draft && body ? [fillIn(route)] : []),
      {
        label: "Cover It With a Flow",
        to: "chat",
        prompt: `Build a flow that covers \`${route}\`. Use propose_flow.`,
      },
      {
        label: "Cover Its Errors",
        to: "chat",
        prompt: `Build a flow for the errors \`${route}\` can answer, or add them to the flow that covers it. Use propose_flow.`,
      },
    ],
  };
}

/** The same in its row's menu, which has "Ask Claude to Cover It" already. */
export function askEndpointRow(entry: EndpointEntry): Asking {
  const asking = askEndpoint(entry);
  return { ...asking, actions: asking.actions!.filter((a) => a.label !== "Cover It With a Flow") };
}

/** A controller, a feature folder, or every endpoint. */
export const askGroup = (name?: string, list?: readonly EndpointEntry[]): Asking => ({
  place: FLOWS_PLACE,
  about: name ?? tx("your API"),
  hint: tx("With the routes, the sign-in, the flows there are and an existing test."),
  context: () => projectContext(name, list),
  actions: [
    { label: "What Should I Test First?", to: "here", prompt: "What should I test first here, and why?" },
    {
      label: "Find What Isn't Tested",
      to: "here",
      prompt: "What important behaviour of these endpoints do the flows leave untested?",
    },
  ],
});

/** A flow in the list: its last failure when it has one, the routes that are gone, else its text. */
export function askFlow(file: ApiFile): Asking {
  const gone = goneSteps(file.flow, entries());
  const { runs } = useRuns.getState();
  const last = runs.find((r) => r.done && r.info.file === file.path && r.info.only === null);
  const failed = last ? last.results.findIndex((r) => r?.state === "failed") : -1;
  const ask = { place: FLOWS_PLACE, about: `“${file.title}”` };
  if (gone.length)
    return {
      ...ask,
      hint: tx("With the old and the new route, and the commit that changed it."),
      context: () => staleContext(file, gone),
      actions: STALE_STEP,
    };
  if (last && failed >= 0)
    return {
      ...ask,
      hint: tx("With the step that failed, the one before it, their SQL and log, and the handlers"),
      context: () => resultContext(last, failed),
      actions: FAILED_STEP,
    };
  return {
    ...ask,
    hint: tx("With the flow and the handler"),
    context: () => flowContext(file),
    actions: [
      { label: "What Does It Test?", to: "here", prompt: "What does this flow test, and what does it leave out?" },
      {
        label: "Cover More Errors",
        to: "chat",
        prompt: "Add the error cases this flow leaves out, where they fit, then run it. Use propose_flow.",
      },
    ],
  };
}
