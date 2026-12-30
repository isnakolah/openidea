import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentConfigOption, AgentProvider } from "@/bindings";
import { useFormFactor } from "@/platform/formFactor";
import { setLocale, useI18n } from "@/platform/i18n";
import { iconMarkup } from "@/ui/icons";
import {
  ComposerConfigPickers,
  ConfigPickers,
  computeOverflowLayout,
  configPickerOptions,
  isLongModelList,
  modeWord,
} from "./ConfigPickers";
import { useAgents } from "./store";

beforeEach(() => {
  useAgents.setState({ pinnedModels: [], limits: new Map() });
});

const config = (values: AgentConfigOption["values"], category = "model"): AgentConfigOption => ({
  id: "model",
  name: "Model",
  category,
  description: null,
  current: null,
  via: "option",
  values,
});
const value = (id: string, name = id, description: string | null = null) => ({ value: id, name, description });

describe("configPickerOptions", () => {
  it("localizes OpenIDEA approvals while preserving agent-supplied labels and details", () => {
    const approval = config(
      [value("bypass", "Bypass approvals", "Automatically approve tool requests in this conversation")],
      "approval",
    );
    const owned = configPickerOptions({ ...approval, id: "openidea.approval" });
    const reported = configPickerOptions({ ...approval, id: "vendor-approval" });
    expect(owned[0]).toMatchObject({ verbatim: false, verbatimDetail: false });
    expect(reported[0]).toMatchObject({ verbatim: true, verbatimDetail: true });
  });

  it("groups nested paths by their first provider and preserves the full value and description", () => {
    expect(configPickerOptions(config([value("9router/cmc/Beam", "Beam display", "Fast")]))).toEqual([
      { value: "9router", label: "9router", verbatim: true, section: true },
      {
        value: "9router/cmc/Beam",
        label: "Beam display",
        verbatim: true,
        detail: "cmc/Beam · Fast",
        verbatimDetail: true,
        keywords: "9router",
      },
    ]);
  });
  it("shows the agent-reported model name without the repeated provider prefix and keeps the id as the detail", () => {
    expect(
      configPickerOptions(
        config([
          { value: "opencode/beam-free", name: "opencode/Beam Free", description: null },
          { value: "opencode/big-pickle", name: "opencode/Big Pickle", description: null },
          { value: "opencode/hy4-flash-free", name: "opencode/hy4 flash Free", description: null },
        ]),
      ),
    ).toEqual([
      { value: "opencode", label: "opencode", verbatim: true, section: true },
      {
        value: "opencode/beam-free",
        label: "Beam Free",
        verbatim: true,
        detail: "beam-free",
        verbatimDetail: true,
        keywords: "opencode",
      },
      {
        value: "opencode/big-pickle",
        label: "Big Pickle",
        verbatim: true,
        detail: "big-pickle",
        verbatimDetail: true,
        keywords: "opencode",
      },
      {
        value: "opencode/hy4-flash-free",
        label: "hy4 flash Free",
        verbatim: true,
        detail: "hy4-flash-free",
        verbatimDetail: true,
        keywords: "opencode",
      },
    ]);
  });
  it("lists models of a generated provider id under their names, without a group (#9097)", () => {
    const id = "qoder-custom-d767cc2f-568a-43d5-9412-99623d969541/deepseek-ai/DeepSeek-V4.1-Flash";
    expect(configPickerOptions(config([value(id, "guiji-DeepSeek-V4.1-Flash"), value("qwen3-coder-plus")]))).toEqual([
      {
        value: id,
        label: "guiji-DeepSeek-V4.1-Flash",
        verbatim: true,
        detail: "deepseek-ai/DeepSeek-V4.1-Flash",
        verbatimDetail: true,
        keywords: "",
      },
      { value: "qwen3-coder-plus", label: "qwen3-coder-plus", verbatim: true, verbatimDetail: true, keywords: "" },
    ]);
  });
  it("falls back to the compact id tail when the agent echoes the id as its name", () => {
    expect(configPickerOptions(config([value("acme/ctx/big")]))).toEqual([
      { value: "acme", label: "acme", verbatim: true, section: true },
      {
        value: "acme/ctx/big",
        label: "big",
        verbatim: true,
        detail: "ctx/big",
        verbatimDetail: true,
        keywords: "acme",
      },
    ]);
  });
  it("keeps plain ids ungrouped even when the display name contains a slash", () => {
    expect(configPickerOptions(config([value("plain", "Local / Beam", "Offline")]))).toEqual([
      { value: "plain", label: "Local / Beam", verbatim: true, detail: "Offline", verbatimDetail: true, keywords: "" },
    ]);
  });
  it("collects several providers in encounter order and preserves order inside each group", () => {
    const options = configPickerOptions(
      config([value("a/One"), value("b/Two"), value("a/Three"), value("plain"), value("__section__:a")]),
    );
    expect(options.map((o) => [o.value, !!o.section])).toEqual([
      ["plain", false],
      ["__section__:a", false],
      ["a", true],
      ["a/One", false],
      ["a/Three", false],
      ["b", true],
      ["b/Two", false],
    ]);
    expect(options[3]?.detail).toBe("One");
  });
  it("leaves non-model option labels and descriptions intact", () => {
    expect(configPickerOptions(config([value("a/One", "Custom", "Description")], "mode"))).toEqual([
      { value: "a/One", label: "Custom", verbatim: true, detail: "Description", verbatimDetail: true },
    ]);
  });
  it("places pinned models in a top Pinned section and prepends usageMultiplier to detail", () => {
    const options = configPickerOptions(
      config([
        { value: "gpt-6-sol", name: "GPT-6 Sol", description: "Medium cost", usageMultiplier: "1x" },
        {
          value: "gemini-4-carbon",
          name: "Gemini 4 Carbon",
          description: "Powerful · Medium cost",
          usageMultiplier: "1x",
        },
      ]),
      ["gemini-4-carbon"],
    );
    expect(options).toEqual([
      { value: "__pinned__", label: "Pinned", section: true },
      {
        value: "gemini-4-carbon",
        label: "Gemini 4 Carbon",
        verbatim: true,
        detail: "1x · Powerful · Medium cost",
        verbatimDetail: true,
        keywords: "",
      },
      { value: "__models__", label: "Models", section: true },
      {
        value: "gpt-6-sol",
        label: "GPT-6 Sol",
        verbatim: true,
        detail: "1x · Medium cost",
        verbatimDetail: true,
        keywords: "",
      },
    ]);
  });
  it("disambiguates colliding model names even when descriptions are suppressed", () => {
    const options = configPickerOptions(
      config([
        { value: "claude-opus-5-5", name: "Opus 5.5", description: "200K context" },
        { value: "claude-opus-5-5-1m", name: "Opus 5.5", description: "1M context" },
        { value: "claude-opus-5-5-fast", name: "Opus 5.5", description: null },
        { value: "claude-fable", name: "Fable", description: "Everyday tasks" },
      ]),
      [],
      false,
    );
    expect(options).toEqual([
      {
        value: "claude-opus-5-5",
        label: "Opus 5.5",
        verbatim: true,
        detail: "200K context",
        verbatimDetail: true,
        keywords: "",
      },
      {
        value: "claude-opus-5-5-1m",
        label: "Opus 5.5",
        verbatim: true,
        detail: "1M context",
        verbatimDetail: true,
        keywords: "",
      },
      {
        value: "claude-opus-5-5-fast",
        label: "Opus 5.5",
        verbatim: true,
        detail: "claude-opus-5-5-fast",
        verbatimDetail: true,
        keywords: "",
      },
      {
        value: "claude-fable",
        label: "Fable",
        verbatim: true,
        detail: undefined,
        verbatimDetail: true,
        keywords: "",
      },
    ]);
  });
  it("treats >8 models or multi-provider catalogs as long model lists", () => {
    expect(isLongModelList(config([value("a"), value("b")]))).toBe(false);
    expect(isLongModelList(config([value("openai/gpt-5")]))).toBe(true);
    expect(isLongModelList(config(Array.from({ length: 9 }, (_, i) => value(`m${i}`))))).toBe(true);
  });
});

it("localizes the OpenIDEA approval summary and help when tucked into a Mode popup", async () => {
  await setLocale("zh");
  try {
    const mode = {
      ...config([value("ask", "Agent Ask"), value("code", "Agent Code")], "mode"),
      id: "mode",
      name: "Mode",
      current: "ask",
    };
    const approval = {
      ...config([value("ask", "Ask for approval"), value("bypass", "Bypass approvals")], "approval"),
      id: "openidea.approval",
      name: "Approvals",
      description: "Tool approvals for this conversation",
      current: "ask",
    };
    render(<ConfigPickers config={[mode, approval]} onChange={vi.fn()} />);
    const button = screen.getByRole("button", { name: "模式" });
    expect.soft(button).toHaveAttribute("title", "模式: Agent Ask · 审批: 每次询问");
    fireEvent.click(button);
    expect(screen.getByRole("switch", { name: "跳过审批" })).toBeVisible();
    expect.soft(screen.getByText("跳过审批")).toHaveAttribute("title", "此对话的工具审批");
  } finally {
    await setLocale("en");
  }
});

it("tucks Cursor approvals into the mode popup as a switch and sends the choice", () => {
  const option = (id: string, category: string, values: string[]): AgentConfigOption => ({
    id,
    category,
    name: category === "approval" ? "Approvals" : "Mode",
    description: null,
    via: "option",
    current: values[0]!,
    values: values.map((value) => ({
      value,
      name: value === "bypass" ? "Bypass approvals" : value,
      description: null,
    })),
  });
  const onChange = vi.fn();
  const cfg = [
    option("mode", "mode", ["Agent", "Plan", "Ask"]),
    option("openidea.cursor.approval", "approval", ["ask", "bypass"]),
  ];
  const { rerender } = render(<ConfigPickers config={cfg} onChange={onChange} />);
  expect(screen.getByRole("button", { name: "Mode" })).toHaveTextContent("Agent");
  expect(screen.queryByRole("button", { name: "Approvals" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Mode" }));
  fireEvent.click(screen.getByRole("switch", { name: "Bypass approvals" }));
  expect(onChange).toHaveBeenCalledWith("openidea.cursor.approval", "bypass");

  expect(screen.getByRole("button", { name: "Mode" }).className).not.toMatch(/bypass/);

  rerender(<ConfigPickers config={cfg} values={{ "openidea.cursor.approval": "bypass" }} onChange={onChange} />);
  expect(screen.getByRole("button", { name: "Mode" })).toHaveTextContent("AgentBypass");
  // Approving everything never looks like an ordinary picker: the warning tone, even in the narrow settings button.
  expect(screen.getByRole("button", { name: "Mode" }).className).toMatch(/bypass/);
  expect(screen.getByRole("button", { name: "Agent settings" }).className).toMatch(/bypass/);
});

it("tints a bypass permission mode with the warning tone", () => {
  const mode = (current: string): AgentConfigOption => ({
    id: "mode",
    name: "Mode",
    category: "mode",
    description: null,
    current,
    via: "option",
    values: [value("default", "Default"), value("bypassPermissions", "Bypass permissions")],
  });
  const { rerender } = render(<ConfigPickers config={[mode("default")]} onChange={() => {}} />);
  expect(screen.getByRole("button", { name: "Mode" }).className).not.toMatch(/bypass/);
  rerender(<ConfigPickers config={[mode("bypassPermissions")]} onChange={() => {}} />);
  expect(screen.getByRole("button", { name: "Mode" }).className).toMatch(/bypass/);
  expect(screen.getByRole("button", { name: "Agent settings" }).className).toMatch(/bypass/);
});

it("shows Allow All as a switch and sends on/off values", () => {
  const onChange = vi.fn();
  render(
    <ConfigPickers
      config={[
        {
          id: "allow_all",
          name: "Allow All",
          category: "permissions",
          description: null,
          current: "off",
          via: "option",
          values: [value("on", "On"), value("off", "Off")],
        },
      ]}
      onChange={onChange}
    />,
  );
  fireEvent.click(screen.getByRole("switch", { name: "Allow All" }));
  expect(onChange).toHaveBeenCalledExactlyOnceWith("allow_all", "on");
});

it("shows Allow All inside the mode popup when both options exist", () => {
  const onChange = vi.fn();
  render(
    <ConfigPickers
      config={[
        {
          id: "mode",
          name: "Mode",
          category: "mode",
          description: null,
          current: "agent",
          via: "option",
          values: [value("agent", "Agent"), value("plan", "Plan"), value("autopilot", "Autopilot")],
        },
        {
          id: "allow_all",
          name: "Allow All",
          category: "permissions",
          description: null,
          current: "off",
          via: "option",
          values: [value("on", "On"), value("off", "Off")],
        },
      ]}
      onChange={onChange}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Mode" }));
  fireEvent.click(screen.getByRole("option", { name: "Plan" }));
  expect(onChange).toHaveBeenNthCalledWith(1, "mode", "plan");
  fireEvent.click(screen.getByRole("button", { name: "Mode" }));
  fireEvent.click(screen.getByRole("switch", { name: "Allow All" }));
  expect(onChange).toHaveBeenNthCalledWith(2, "allow_all", "on");
});

it("shows Codex's collaboration mode next to its approval mode and sends Plan", () => {
  const onChange = vi.fn();
  render(
    <ConfigPickers
      config={[
        {
          id: "mode",
          name: "Mode",
          category: "mode",
          description: null,
          current: "workspace-write",
          via: "option",
          values: [value("read-only", "Read-only"), value("workspace-write", "Workspace access")],
        },
        {
          id: "collaboration_mode",
          name: "Collaboration mode",
          category: "collaboration_mode",
          description: null,
          current: "default",
          via: "option",
          values: [value("default", "Default"), value("plan", "Plan")],
        },
      ]}
      onChange={onChange}
    />,
  );
  expect(screen.getByRole("button", { name: "Collaboration mode" })).toHaveTextContent("Default");
  fireEvent.click(screen.getByRole("button", { name: "Collaboration mode" }));
  fireEvent.click(screen.getByRole("option", { name: "Plan" }));
  expect(onChange).toHaveBeenCalledExactlyOnceWith("collaboration_mode", "plan");
});

describe("mode icons of Ask", () => {
  const mode = (ids: string[]): AgentConfigOption => ({
    id: "mode",
    name: "Mode",
    category: "mode",
    description: null,
    current: "ask",
    via: "option",
    values: ids.map((id) => value(id, id === "ask" ? "Ask" : "Read-only")),
  });
  const glyph = (name: string) => {
    const host = document.createElement("span");
    host.innerHTML = iconMarkup(name)!;
    return host.querySelector("svg")!.innerHTML;
  };
  // The current option also draws a check mark, so an option holds more than one glyph.
  const optionGlyphs = (name: string) =>
    [...screen.getByRole("option", { name }).querySelectorAll("svg")].map((svg) => svg.innerHTML);
  const withProviders = (run: () => void) => {
    const previous = useAgents.getState().providers;
    useAgents.setState({
      providers: [{ id: "codex" }, { id: "codex-work", base: "codex" }, { id: "cursor" }] as AgentProvider[],
    });
    try {
      run();
    } finally {
      useAgents.setState({ providers: previous });
    }
  };

  it.each([
    ["codex", ["read-only", "ask"], "lock"],
    ["codex-work", ["read-only", "ask"], "lock"],
    ["codex", ["ask"], "lock"],
    ["cursor", ["ask"], "eye"],
  ])("shows %s with modes %j an Ask %s", (provider, ids, icon) => {
    withProviders(() => {
      render(<ConfigPickers provider={provider} config={[mode(ids)]} onChange={vi.fn()} />);
      fireEvent.click(screen.getByRole("button", { name: "Mode" }));
      expect(optionGlyphs("Ask")).toContain(glyph(icon));
      if (ids.includes("read-only")) expect(optionGlyphs("Read-only")).toContain(glyph("eye"));
    });
  });

  it("puts the lock on the settings button when Codex's Ask does not fit the toolbar", () => {
    // A toolbar narrower than the mode chip tucks the mode into the settings menu.
    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
      this: HTMLElement,
    ) {
      return { width: this.hasAttribute("data-composer-toolbar") ? 50 : 100 } as DOMRect;
    });
    try {
      withProviders(() => {
        render(
          <div data-composer-toolbar="">
            <ConfigPickers provider="codex" config={[mode(["read-only", "ask"])]} onChange={vi.fn()} />
          </div>,
        );
        const trigger = screen.getByRole("button", { name: "Agent settings" });
        expect(trigger.querySelector("svg")!.innerHTML).toBe(glyph("lock"));
      });
    } finally {
      rect.mockRestore();
    }
  });
});

it("sends the complete nested model id through ConfigPickers", () => {
  const onChange = vi.fn();
  render(<ConfigPickers config={[config([value("9router/cmc/Beam")])]} onChange={onChange} />);
  fireEvent.click(screen.getByRole("button", { name: "Model" }));
  fireEvent.click(screen.getByRole("option", { name: "Beamcmc/Beam" }));
  expect(onChange).toHaveBeenCalledExactlyOnceWith("model", "9router/cmc/Beam");
});

it("names the model the default entry runs, without the Default wrapper", () => {
  const chip = (values: AgentConfigOption["values"]) => {
    const { unmount } = render(
      <ConfigPickers config={[{ ...config(values), current: "default" }]} onChange={vi.fn()} />,
    );
    const text = screen.getByRole("button", { name: "Model" }).textContent;
    unmount();
    return text;
  };
  expect(chip([value("default", "Default (claude-opus-5-5)"), value("opus", "Opus")])).toBe("claude-opus-5-5");
  expect(chip([value("default", "Default (claude-haiku-4-5)"), value("claude-haiku-4-5", "Haiku 4.5")])).toBe(
    "Haiku 4.5",
  );
  expect(chip([value("default", "Default (recommended)")])).toBe("Default (recommended)");
  // The model's effort follows its name on the same button.
  render(
    <ConfigPickers
      config={[
        { ...config([value("default", "Default (claude-opus-5-5)")]), current: "default" },
        { ...config([value("medium", "Medium")], "thought_level"), id: "effort", name: "Effort", current: "medium" },
      ]}
      onChange={vi.fn()}
    />,
  );
  expect(screen.getByRole("button", { name: "Model" })).toHaveTextContent(/^claude-opus-5-5Medium$/);
});

it("lists ACP models by their reported names and sends the complete id", () => {
  const onChange = vi.fn();
  render(
    <ConfigPickers
      config={[
        config([
          { value: "opencode/beam-free", name: "opencode/Beam Free", description: null },
          { value: "opencode/big-pickle", name: "opencode/Big Pickle", description: null },
        ]),
      ]}
      onChange={onChange}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Model" }));
  expect(screen.getByRole("option", { name: /Beam Free/ })).toHaveTextContent("beam-free");
  fireEvent.click(screen.getByRole("option", { name: /Beam Free/ }));
  expect(onChange).toHaveBeenCalledExactlyOnceWith("model", "opencode/beam-free");
});

it("chooses a setting in one click from the compact button, then gives focus back", () => {
  const approval: AgentConfigOption = {
    id: "approvals",
    name: "Approvals",
    category: "approval",
    description: null,
    current: "ask",
    via: "option",
    values: [value("ask", "Ask first"), value("bypass", "Bypass approvals")],
  };
  const onChange = vi.fn();
  render(<ConfigPickers config={[approval]} values={{ approvals: "bypass" }} onChange={onChange} />);
  const trigger = screen.getByRole("button", { name: "Agent settings" });
  trigger.focus();
  fireEvent.click(trigger);
  // The choices are listed at once: no settings row, no second picker to open.
  const popup = screen.getByRole("dialog", { name: "Agent settings" });
  expect(within(popup).queryByRole("button", { name: "Approvals" })).not.toBeInTheDocument();
  fireEvent.click(within(popup).getByRole("option", { name: /Ask first/ }));
  expect(onChange).toHaveBeenCalledExactlyOnceWith("approvals", "ask");
  expect(screen.queryByRole("dialog", { name: "Agent settings" })).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();

  fireEvent.click(trigger);
  expect(screen.getByRole("dialog", { name: "Agent settings" })).toBeInTheDocument();
  fireEvent.keyDown(document, { key: "Escape" });
  expect(screen.queryByRole("dialog", { name: "Agent settings" })).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
});

it.each([
  ["mode", "Mode", "full-access", "Full Access", "ask"],
  ["permissions", "Allow All", "on", "On", "off"],
  ["approval", "Approvals", "bypass", "Bypass approvals", "ask"],
])("keeps %s in the phone's model sheet with a single toolbar button", (category, name, on, label, off) => {
  const previous = useFormFactor.getState();
  useFormFactor.setState({ formFactor: "phone", touch: true });
  try {
    const onChange = vi.fn();
    const model = { ...config([value("gpt", "GPT")]), current: "gpt" };
    const permission = { ...config([value(off), value(on, label)], category), id: category, name, current: off };
    const view = render(
      <ComposerConfigPickers
        agentName="Codex"
        agentPicker={() => null}
        config={[model, permission]}
        values={{ [category]: on }}
        onChange={onChange}
      />,
    );
    const trigger = screen.getByRole("button");
    expect(trigger).toHaveAccessibleName("Agent settings: GPT");
    expect(trigger).toHaveAccessibleDescription();
    trigger.focus();
    fireEvent.click(trigger);
    const sheet = screen.getByRole("dialog", { name: "Agent settings" });
    const picker = within(sheet).getByRole("button", { name });
    expect(picker).toHaveTextContent(label);
    fireEvent.click(picker);
    fireEvent.click(screen.getByRole("option", { name: off }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith(category, off);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(trigger).toHaveFocus();
    view.unmount();
  } finally {
    useFormFactor.setState(previous);
  }
});

describe("model settings", () => {
  const copilotConfig = (effortLevels: string[] | null = ["low", "medium", "high", "xhigh"]): AgentConfigOption[] => [
    {
      id: "model",
      name: "Model",
      category: "model",
      description: null,
      current: "claude-sonnet-5.5",
      via: "option",
      values: [value("claude-sonnet-5.5", "Claude Sonnet 5.5", "1x"), value("gpt-6-sol", "GPT-6 Sol", "1x")],
    },
    ...(effortLevels
      ? [
          {
            id: "reasoning_effort",
            name: "Reasoning Effort",
            category: "thought_level",
            description: null,
            current: "medium",
            via: "option" as const,
            values: effortLevels.map((lvl) => value(lvl, lvl === "xhigh" ? "XHigh" : lvl)),
          },
        ]
      : []),
    {
      id: "mode",
      name: "Mode",
      category: "mode",
      description: null,
      current: "https://agentclientprotocol.com/protocol/session-modes#agent",
      via: "option",
      values: [
        value("https://agentclientprotocol.com/protocol/session-modes#agent", "Agent"),
        value("https://agentclientprotocol.com/protocol/session-modes#plan", "Plan"),
      ],
    },
    {
      id: "allow_all",
      name: "Allow All",
      category: "permissions",
      description: null,
      current: "on",
      via: "option",
      values: [value("on", "On"), value("off", "Off")],
    },
  ];

  it("keeps effort as a standalone setting when no model is available", () => {
    render(
      <ConfigPickers
        config={[
          {
            id: "reasoning_effort",
            name: "Reasoning Effort",
            category: "thought_level",
            description: null,
            current: "medium",
            via: "option",
            values: [value("low"), value("medium")],
          },
        ]}
        onChange={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: "Reasoning Effort" })).toHaveTextContent("medium");
    expect(screen.queryByRole("button", { name: "Agent settings" })).not.toBeInTheDocument();
  });

  it("keeps effort with model settings and the mode with Allow All", () => {
    const onChange = vi.fn();
    render(<ConfigPickers config={copilotConfig()} onChange={onChange} />);
    const model = screen.getByRole("button", { name: "Model" });
    expect(model).toHaveTextContent("Claude Sonnet 5.5");
    expect(model).toHaveTextContent("medium");
    expect(screen.getByRole("button", { name: "Mode" })).toHaveTextContent("AgentAllow All");
    fireEvent.click(model);
    const dialog = screen.getByRole("dialog", { name: "Model" });
    const effort = within(dialog).getByRole("radiogroup", { name: "Effort Level" });
    expect(within(effort).getByRole("radio", { name: "medium" })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(within(effort).getByRole("radio", { name: "XHigh" }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith("reasoning_effort", "xhigh");
    // The models and their settings share the popup, which stays for the next choice.
    expect(screen.getByRole("dialog", { name: "Model" })).toBeInTheDocument();
  });

  it("shows few levels as segments, and more than fit on a line as a list", () => {
    const onChange = vi.fn();
    const withLevels = (names: string[], current: string) =>
      copilotConfig().map((o) =>
        o.category === "thought_level"
          ? { ...o, values: names.map((name) => value(name.toLowerCase().replaceAll(" ", "-"), name)), current }
          : o,
      );
    const { unmount } = render(
      <ConfigPickers config={withLevels(["Low", "Medium", "High", "Extra high", "Max"], "max")} onChange={onChange} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Model" }));
    const segments = screen.getByRole("radiogroup", { name: "Effort Level" });
    expect(within(segments).getByRole("radio", { name: "Max" })).toHaveAttribute("aria-checked", "true");
    // The one chosen already: no redundant change.
    fireEvent.click(within(segments).getByRole("radio", { name: "Max" }));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(within(segments).getByRole("radio", { name: "Extra high" }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith("reasoning_effort", "extra-high");
    unmount();

    const long = ["Minimal reasoning", "Balanced reasoning", "Extended reasoning"];
    render(<ConfigPickers config={withLevels(long, "balanced-reasoning")} onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Model" }));
    const list = screen.getByRole("listbox", { name: "Effort Level" });
    expect(within(list).getByRole("option", { name: "Balanced reasoning" })).toHaveAttribute("aria-selected", "true");
  });

  it("keeps agent effort labels as written in every UI language", () => {
    const previous = useI18n.getState().texts;
    useI18n.setState({ texts: { ...previous, Low: "低", High: "高", Max: "最大值", "Effort Level": "推理强度" } });
    try {
      const config = copilotConfig().map((o) =>
        o.category === "thought_level"
          ? {
              ...o,
              values: ["Low", "Medium", "High", "Extra high", "Max", "Ultra"].map((name) =>
                value(name.toLowerCase().replace(" ", "-"), name),
              ),
              current: "high",
            }
          : o,
      );
      render(<ConfigPickers config={config} onChange={vi.fn()} />);
      fireEvent.click(screen.getByRole("button", { name: "Model" }));
      const levels = within(screen.getByRole("dialog")).getByRole("radiogroup", { name: "推理强度" });
      expect(within(levels).getByRole("radio", { name: "High" })).toHaveAttribute("aria-checked", "true");
      for (const name of ["Low", "Medium", "Extra high", "Max", "Ultra"])
        expect(within(levels).getByRole("radio", { name })).toBeInTheDocument();
      expect(within(levels).queryByText(/低|高|最大值/)).not.toBeInTheDocument();
    } finally {
      useI18n.setState({ texts: previous });
    }
  });

  it.each([
    ["Run a dynamic workflow on every task, at any effort level", "超级模式", true],
    ["Dynamic workflows on every task, at any effort level", "Ultracode", false],
  ] as const)("keeps the native Claude switch distinct from ACP for %s", (description, label, native) => {
    const previous = useI18n.getState().texts;
    useI18n.setState({ texts: { ...previous, Ultracode: "超级模式", [description]: "动态工作流" } });
    try {
      const config = [
        ...copilotConfig().filter((o) => o.category !== "thought_level"),
        {
          id: "ultracode",
          name: "Ultracode",
          category: "model_config",
          description,
          current: "false",
          via: "option" as const,
          boolean: true,
          values: [value("false", "Off"), value("true", "On")],
        },
      ];
      const onChange = vi.fn();
      render(<ConfigPickers config={config} onChange={onChange} />);
      fireEvent.click(screen.getByRole("button", { name: "Model" }));
      const dialog = within(screen.getByRole("dialog"));
      const toggle = dialog.getByRole("switch", { name: label });
      expect(toggle).toHaveAttribute("aria-checked", "false");
      if (native) expect(dialog.getByText("动态工作流")).toBeVisible();
      else {
        expect(dialog.getByText(label)).toHaveAttribute("title", description);
        expect(dialog.queryByText("动态工作流")).toBeNull();
      }
      fireEvent.click(toggle);
      expect(onChange).toHaveBeenCalledExactlyOnceWith("ultracode", "true");
    } finally {
      useI18n.setState({ texts: previous });
    }
  });

  it("tucks Fast into the model popup", () => {
    const config = [
      ...copilotConfig().filter((o) => o.category !== "thought_level"),
      {
        id: "fast",
        name: "Fast",
        category: "model_config",
        description: null,
        current: "false",
        via: "option" as const,
        values: [value("false", "Off"), value("true", "On")],
      },
    ];
    render(<ConfigPickers config={config} onChange={vi.fn()} />);
    expect(screen.queryByRole("switch", { name: "Fast" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Model" }));
    const dialog = screen.getByRole("dialog", { name: "Model" });
    expect(within(dialog).getByRole("switch", { name: "Fast" })).toHaveAttribute("aria-checked", "false");
  });

  it.each([null, "custom"])("shows a boolean session option with category %s as a toggle", (category) => {
    const option: AgentConfigOption = {
      id: "show_thinking",
      name: "Show thinking",
      category,
      description: null,
      current: "false",
      via: "option",
      boolean: true,
      values: [value("false", "Off"), value("true", "On")],
    };
    const cfg = [...copilotConfig(null), option];
    const onChange = vi.fn();
    const { rerender } = render(<ConfigPickers config={cfg} onChange={onChange} />);
    const toggle = screen.getByRole("switch", { name: option.name });
    expect(toggle).toHaveAttribute("aria-checked", "false");
    fireEvent.click(toggle);
    expect(onChange).toHaveBeenLastCalledWith(option.id, "true");

    rerender(<ConfigPickers config={cfg} values={{ [option.id]: "true" }} onChange={onChange} />);
    expect(toggle).toHaveAttribute("aria-checked", "true");
    fireEvent.click(toggle);
    expect(onChange).toHaveBeenLastCalledWith(option.id, "false");
  });

  it("lists the models, then every setting of the chosen one", () => {
    const onChange = vi.fn();
    const cfg = copilotConfig().map((o) =>
      o.id === "model"
        ? {
            ...o,
            values: o.values.map((v) =>
              v.value === "claude-sonnet-5.5" ? { ...v, costCategory: "medium", description: "Balanced" } : v,
            ),
          }
        : o,
    );
    cfg.push({
      id: "contextTier",
      name: "Context Size",
      category: "model_config",
      description: null,
      current: "long_context",
      defaultValue: "default",
      via: "option",
      values: [value("default", "200K"), value("long_context", "1M")],
    });
    render(<ConfigPickers config={cfg} onChange={onChange} />);
    const model = screen.getByRole("button", { name: "Model" });
    expect(model).toHaveTextContent("Claude Sonnet 5.5");
    expect(model).toHaveTextContent("medium · 1M");

    fireEvent.click(model);
    const models = screen.getByRole("dialog", { name: "Model" });
    expect(within(models).queryByText("Balanced")).not.toBeInTheDocument();
    expect(within(models).getByText("Medium cost")).toBeVisible();
    expect(within(models).queryByRole("button", { name: /^Configure/ })).not.toBeInTheDocument();
    // Short model lists omit search and pin clutter.
    expect(within(models).queryByPlaceholderText("Search…")).not.toBeInTheDocument();
    expect(within(models).queryByRole("button", { name: "Pin model" })).not.toBeInTheDocument();
    fireEvent.click(within(models).getByRole("option", { name: /GPT-6 Sol/ }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith("model", "gpt-6-sol");
    expect(screen.queryByRole("dialog", { name: "Model" })).not.toBeInTheDocument();

    onChange.mockClear();
    fireEvent.click(model);
    const dialog = screen.getByRole("dialog", { name: "Model" });
    const effort = within(dialog).getByRole("radiogroup", { name: "Effort Level" });
    expect(within(effort).getByRole("radio", { name: "medium" })).toHaveAttribute("aria-checked", "true");
    const context = within(dialog).getByRole("radiogroup", { name: "Context Size" });
    expect(within(context).getByRole("radio", { name: "1M" })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(within(context).getByRole("radio", { name: "200K" }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith("contextTier", "default");
    expect(screen.getByRole("dialog", { name: "Model" })).toBeInTheDocument();
  });

  it("shows search and pin on long model lists and filters with the keyboard", () => {
    const onChange = vi.fn();
    const longCfg = copilotConfig().map((o) =>
      o.category === "model"
        ? {
            ...o,
            values: [...o.values, ...Array.from({ length: 8 }, (_, i) => value(`extra-${i}`, `Extra Model ${i}`))],
          }
        : o,
    );
    render(<ConfigPickers config={longCfg} onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Model" }));
    const models = screen.getByRole("dialog", { name: "Model" });
    fireEvent.click(within(models).getAllByRole("button", { name: "Pin model" })[0]!);
    const listbox = within(models).getByRole("listbox", { name: "Model" });
    expect(within(listbox).getByText("Pinned")).toBeVisible();
    expect(within(listbox).getByText("Models")).toBeVisible();
    const search = screen.getByPlaceholderText("Search…");
    expect(search).toHaveFocus();
    fireEvent.change(search, { target: { value: "sol" } });
    expect(screen.getAllByRole("option")).toHaveLength(1);
    fireEvent.keyDown(search, { key: "ArrowDown" });
    fireEvent.keyDown(search, { key: "Enter" });
    expect(onChange).toHaveBeenLastCalledWith("model", "gpt-6-sol");
  });

  it("omits reported usage limits from the model popup", () => {
    useAgents.setState({
      limits: new Map([
        [
          "claude",
          [
            { window: "5h", usedPercent: 42, resetsMs: null },
            { window: "7d", usedPercent: 85, resetsMs: null },
          ],
        ],
      ]),
    });
    render(
      <ComposerConfigPickers
        agentName="Claude Code"
        agentPicker={() => null}
        config={copilotConfig()}
        provider="claude"
        onChange={vi.fn()}
        modelRefresh={{ refreshing: false, retryAtMs: null, error: null, onRefresh: vi.fn() }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Model" }));
    const popup = within(screen.getByRole("dialog", { name: "Model" }));
    expect(popup.queryByLabelText("Usage limits")).not.toBeInTheDocument();
    expect(popup.getByRole("button", { name: "Refresh models" })).toBeEnabled();
  });

  it("treats Cursor context option id as Context Size in chip summary and popup", () => {
    const onChange = vi.fn();
    const cfg = copilotConfig();
    cfg.push({
      id: "context",
      name: "Context",
      category: "model_config",
      description: null,
      current: "1m",
      defaultValue: "300k",
      via: "option",
      values: [value("300k", "300K"), value("1m", "1M")],
    });
    render(<ConfigPickers config={cfg} onChange={onChange} />);
    const model = screen.getByRole("button", { name: "Model" });
    expect(model).toHaveTextContent("medium · 1M");
    fireEvent.click(model);
    const context = within(screen.getByRole("dialog", { name: "Model" })).getByRole("radiogroup", {
      name: "Context Size",
    });
    fireEvent.click(within(context).getByRole("radio", { name: "300K" }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith("context", "300k");
  });

  it("keeps a plain model picker when the agent has no effort option", () => {
    render(<ConfigPickers config={copilotConfig(null)} onChange={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Model" })).toHaveAttribute("aria-haspopup", "listbox");
  });

  it("omits off switches from multi-setting summaries and shows them concisely when on", () => {
    const cfg = copilotConfig();
    cfg.push(
      {
        id: "context",
        name: "Context",
        category: "model_config",
        description: null,
        current: "500k",
        via: "option",
        values: [value("500k", "500K")],
      },
      {
        id: "fast",
        name: "Fast",
        category: "model_config",
        description: null,
        current: "false",
        via: "option",
        values: [value("false", "Off"), value("true", "Fast")],
      },
    );
    const { rerender } = render(<ConfigPickers config={cfg} onChange={vi.fn()} />);
    const settings = screen.getByRole("button", { name: "Model" });
    expect(settings).toHaveTextContent("medium · 500K");
    expect(settings).toHaveAttribute("title", expect.stringContaining("Fast: Off"));

    rerender(<ConfigPickers config={cfg} values={{ fast: "true" }} onChange={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Model" })).toHaveTextContent("medium · 500K · Fast");
  });
});

describe("computeOverflowLayout", () => {
  const base = {
    gap: 2,
    fixedWidths: [38, 220], // agent icon + model/settings
    secondaryWidths: [120, 90], // mode (with detail) + collaboration mode
    detailWidth: 45,
    detailIndex: 0,
    menuWidth: 24,
  };

  it("keeps everything visible when the toolbar fits", () => {
    // 38 + 220 + 120 + 90 + 3*2 = 474
    expect(computeOverflowLayout({ ...base, available: 500 })).toEqual({
      compactDetail: false,
      collapsedCount: 0,
    });
  });

  it("hides chip detail before collapsing any secondary picker", () => {
    // 474 - 45 = 429
    expect(computeOverflowLayout({ ...base, available: 440 })).toEqual({
      compactDetail: true,
      collapsedCount: 0,
    });
  });

  it("collapses trailing secondary pickers one by one as space shrinks", () => {
    // Keep mode (full 120) + menu (24): 38 + 220 + 120 + 24 + 3*2 = 408
    expect(computeOverflowLayout({ ...base, available: 410 })).toEqual({
      compactDetail: false,
      collapsedCount: 1,
    });
    // Keep mode (compact 75) + menu (24): 38 + 220 + 75 + 24 + 3*2 = 363
    expect(computeOverflowLayout({ ...base, available: 370 })).toEqual({
      compactDetail: true,
      collapsedCount: 1,
    });
    // Collapse all secondary pickers into the menu:
    expect(computeOverflowLayout({ ...base, available: 320 })).toEqual({
      compactDetail: false,
      collapsedCount: 2,
    });
  });

  it("does nothing when unmeasured (available <= 0) or when there are no secondary items", () => {
    expect(computeOverflowLayout({ ...base, available: 0 })).toEqual({
      compactDetail: false,
      collapsedCount: 0,
    });
    expect(computeOverflowLayout({ ...base, available: 100, secondaryWidths: [] })).toEqual({
      compactDetail: false,
      collapsedCount: 0,
    });
  });
});

describe("modeWord", () => {
  const claude: AgentConfigOption = {
    id: "mode",
    name: "Mode",
    category: "mode",
    current: "default",
    values: ["default", "acceptEdits", "plan", "auto", "bypassPermissions"].map((v) => ({
      value: v,
      name: v,
      description: null,
    })),
  } as unknown as AgentConfigOption;

  it("names Claude's modes in one word", () => {
    expect(claude.values.map((v) => modeWord(claude, v)?.word)).toEqual(["Ask", "Edit", "Plan", "Auto", "Bypass"]);
  });

  it("keeps another agent's own names, its default included", () => {
    const other = {
      ...claude,
      values: [
        { value: "default", name: "Default", description: null },
        { value: "yolo", name: "YOLO", description: null },
      ],
    } as unknown as AgentConfigOption;
    expect(other.values.map((v) => modeWord(other, v))).toEqual([
      { word: "Default", known: false },
      { word: "YOLO", known: false },
    ]);
  });
});
