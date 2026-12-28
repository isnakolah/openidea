/** The frames of the page "Parts": which component of `src/ui/index.ts` each draws. `parts.tsx` draws them. */

export interface PartFrame {
  id: string;
  title: string;
  /** Under `src/ui/`. */
  file: string;
  /** Exported components seen in it. */
  shows: string[];
  /** The part opens over the page and is cut to itself. */
  floats?: boolean;
  width?: number;
}

export const partFrames = [
  { id: "button", title: "Button", file: "Button.tsx", shows: ["Button"] },
  { id: "icon-button", title: "Icon button", file: "Button.tsx", shows: ["IconButton"] },
  { id: "bar-button", title: "Bar button", file: "BarButton.tsx", shows: ["BarButton"] },
  { id: "chip", title: "Chip", file: "Chip.tsx", shows: ["Chip"] },
  { id: "input", title: "Text field", file: "Input.tsx", shows: ["Input"] },
  { id: "search-field", title: "Search field", file: "Input.tsx", shows: ["SearchField"] },
  { id: "checkbox", title: "Checkbox, radio and switch", file: "Checkbox.tsx", shows: ["Checkbox", "Radio", "Toggle"] },
  {
    id: "choices",
    title: "Groups of choices",
    file: "ChoiceGroup.tsx",
    shows: ["RadioGroup", "SegmentedControl", "CheckboxGroup"],
  },
  { id: "numbered-choices", title: "Numbered choices", file: "NumberedChoices.tsx", shows: ["NumberedChoices"] },
  { id: "slider", title: "Slider", file: "Slider.tsx", shows: ["Slider"] },
  { id: "select", title: "Select", file: "Select.tsx", shows: ["Select"] },
  { id: "select-list", title: "List of a select", file: "Select.tsx", shows: ["SelectListbox"], floats: true },
  { id: "editable-combo", title: "Editable select", file: "EditableCombo.tsx", shows: ["EditableCombo"] },
  {
    id: "dependency-picker",
    title: "Dependency picker",
    file: "DependencyPicker.tsx",
    shows: ["DependencyPicker"],
    width: 560,
  },
  { id: "tabs", title: "Tabs", file: "Tabs.tsx", shows: ["Tabs"], width: 560 },
  {
    id: "toolbar",
    title: "Toolbar",
    file: "Toolbar.tsx",
    shows: ["Toolbar", "ToolbarGroup", "ToolbarGroupName", "ToolbarGroupDivider"],
  },
  { id: "tree", title: "Tree", file: "Tree.tsx", shows: ["Tree"], width: 320 },
  { id: "list", title: "List", file: "List.tsx", shows: ["List"], width: 320 },
  { id: "status-mark", title: "Status mark", file: "StatusMark.tsx", shows: ["StatusMark"] },
  { id: "badge", title: "Badge", file: "Feedback.tsx", shows: ["Badge"] },
  { id: "progress", title: "Progress bar", file: "Feedback.tsx", shows: ["ProgressBar"], width: 320 },
  { id: "spinner", title: "Spinner", file: "Spinner.tsx", shows: ["Spinner"] },
  { id: "empty-state", title: "Empty state", file: "Feedback.tsx", shows: ["EmptyState"], width: 420 },
  { id: "toast", title: "Notification", file: "Feedback.tsx", shows: ["Toast"], width: 420 },
  { id: "log-pane", title: "Log", file: "LogPane.tsx", shows: ["LogPane"], width: 640 },
  { id: "source-preview", title: "Source preview", file: "SourcePreview.tsx", shows: ["SourcePreview"], width: 560 },
  {
    id: "text",
    title: "Marks in a text",
    file: "Kbd.tsx",
    shows: ["Kbd", "Mnemonic", "HighlightedText", "RepositoryName", "SqlText", "Dots"],
  },
  { id: "icon", title: "Icon", file: "icons.tsx", shows: ["Icon", "SymbolBadge"] },
  { id: "menu", title: "Menu", file: "Menu.tsx", shows: ["Menu", "MenuList"], floats: true },
  { id: "popup", title: "Popup", file: "Popup.tsx", shows: ["Popup", "PickerPopup"], floats: true },
  { id: "dialog", title: "Dialog", file: "Dialog.tsx", shows: ["Dialog", "DialogButtons"], floats: true },
  { id: "message", title: "Message", file: "Dialog.tsx", shows: ["DialogContextLine"], floats: true },
] as const satisfies readonly PartFrame[];

export type PartId = (typeof partFrames)[number]["id"];

/** Exported components without a frame, and why. */
export const notDrawn: Readonly<Record<string, string>> = {
  ContextMenuHost: "Shows the menu that a feature opens; the menu itself is drawn.",
  TooltipHost: "Shows a tooltip after the pointer rests, which a drawing cannot.",
  FloatingToolbar: "Shows only while the pointer is over its text.",
  FontZoomIndicator: "Needs the font zoom of a running editor.",
  SplitGroup: "Lays out other parts and draws only a line.",
  SplitPanel: "Lays out other parts.",
  SplitHandle: "A line of one pixel.",
  Scrollbar: "Only seen while something scrolls.",
  Fold: "A movement.",
  MotionGroup: "A movement.",
  Sweep: "A movement.",
  CountText: "A movement.",
  T: "Only a text.",
  Given: "Only a text.",
  TabStripRegistry: "Shares state, draws nothing.",
  PopupAncestry: "Shares state, draws nothing.",
  SheetNavContext: "Shares state, draws nothing.",
};
