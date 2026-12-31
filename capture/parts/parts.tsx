/** `?part=<id>` draws one part of the design system in its variants, with nothing around it. */
import type { CSSProperties, ReactNode } from "react";
import { createRoot } from "react-dom/client";
import "@/styles/global.css";
import {
  Badge,
  BarButton,
  Button,
  Checkbox,
  CheckboxGroup,
  Chip,
  DependencyPicker,
  Dialog,
  Dots,
  EditableCombo,
  EmptyState,
  HighlightedText,
  Icon,
  IconButton,
  Input,
  Kbd,
  List,
  Menu,
  Mnemonic,
  NumberedChoices,
  Popup,
  ProgressBar,
  Radio,
  RadioGroup,
  RepositoryName,
  SearchField,
  SegmentedControl,
  Select,
  Slider,
  SourcePreview,
  Spinner,
  SqlText,
  StatusMark,
  SymbolBadge,
  Tabs,
  Toast,
  Toggle,
  Toolbar,
  ToolbarGroup,
  ToolbarGroupDivider,
  ToolbarGroupName,
  Tree,
  type StatusKind,
} from "@/ui";
import { LogPane } from "@/ui/LogPane";
import { partFrames, type PartFrame, type PartId } from "./list";

const nothing = () => {};
const column: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  alignItems: "flex-start",
  gap: "var(--space-3)",
};
const row: CSSProperties = { display: "flex", flexWrap: "wrap", alignItems: "center", gap: "var(--space-2)" };

const Row = ({ children }: { children: ReactNode }) => <div style={row}>{children}</div>;
const Column = ({ children }: { children: ReactNode }) => <div style={column}>{children}</div>;

interface FileNode {
  key: string;
  label: string;
  icon: string;
  children?: FileNode[];
}
const FILES: FileNode[] = [
  {
    key: "src",
    label: "src",
    icon: "folder",
    children: [
      { key: "orders", label: "orders.ts", icon: "file" },
      { key: "totals", label: "totals.ts", icon: "file" },
    ],
  },
  { key: "readme", label: "README.md", icon: "file" },
];

const PERIODS = [
  { value: "day", label: "Day" },
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
] as const;

const SOURCE = `export function total(order: Order) {
  return order.lines.reduce((sum, line) => sum + line.price, 0);
}
`;

const STATUSES: StatusKind[] = [
  "todo",
  "progress",
  "testing",
  "review",
  "needsYou",
  "stuck",
  "setAside",
  "failed",
  "done",
  "waiting",
  "neutral",
];

export const parts: Record<PartId, () => ReactNode> = {
  button: () => (
    <Column>
      {(["primary", "secondary", "ghost"] as const).map((variant) => (
        <Row key={variant}>
          <Button variant={variant}>Save</Button>
          <Button variant={variant} icon="plus">
            New Task
          </Button>
          <Button variant={variant} size="small">
            Small
          </Button>
          <Button variant={variant} disabled>
            Disabled
          </Button>
        </Row>
      ))}
    </Column>
  ),
  "icon-button": () => (
    <Column>
      <Row>
        <IconButton icon="plus" title="Add" size="small" />
        <IconButton icon="plus" title="Add" />
        <IconButton icon="plus" title="Add" size="large" />
      </Row>
      <Row>
        <IconButton icon="search" title="Search" pressed />
        <IconButton icon="trash" title="Delete" tone="danger" />
        <IconButton icon="plus" title="Add" tone="accent" />
        <IconButton icon="plus" title="Add" disabled />
      </Row>
    </Column>
  ),
  "bar-button": () => (
    <Row>
      <BarButton>UTF-8</BarButton>
      <BarButton mono>12:4</BarButton>
      <BarButton emphasis>main</BarButton>
      <BarButton variant="title">Orders</BarButton>
    </Row>
  ),
  chip: () => (
    <Row>
      <Chip>orders.ts</Chip>
      <Chip icon="file">totals.ts</Chip>
      <Chip selected onClick={nothing}>
        Chosen
      </Chip>
    </Row>
  ),
  input: () => (
    <Column>
      <Input aria-label="Name" defaultValue="Orders" />
      <Input aria-label="Name" placeholder="Name of the order" />
      <Input aria-label="Path" mono defaultValue="src/orders.ts" />
      <Input aria-label="Name" invalid defaultValue="Orders/" />
      <Input aria-label="Name" disabled defaultValue="Orders" />
    </Column>
  ),
  "search-field": () => (
    <Column>
      <SearchField aria-label="Search" placeholder="Search" value="" onChange={nothing} />
      <SearchField aria-label="Search" value="order" onChange={nothing} clearable />
      <SearchField
        aria-label="Search"
        value="total(.*)"
        onChange={nothing}
        toggles={[
          { id: "case", icon: "case", title: "Match Case", pressed: false, onToggle: nothing },
          { id: "regex", icon: "regex", title: "Regex", pressed: true, onToggle: nothing },
        ]}
      />
      <SearchField aria-label="Search" value="total(" onChange={nothing} invalid />
    </Column>
  ),
  checkbox: () => (
    <Column>
      <Checkbox checked={false} onChange={nothing} label="Off" />
      <Checkbox checked onChange={nothing} label="On" />
      <Checkbox checked={false} indeterminate onChange={nothing} label="Some of them" />
      <Checkbox checked disabled onChange={nothing} label="On and disabled" />
      <Radio name="kind" checked onChange={nothing} label="Chosen" />
      <Radio name="kind" checked={false} onChange={nothing} label="Not chosen" />
      <Toggle checked onChange={nothing} label="On" />
      <Toggle checked={false} onChange={nothing} label="Off" />
    </Column>
  ),
  choices: () => (
    <Column>
      <RadioGroup aria-label="Period" options={PERIODS} value="week" onChange={nothing} />
      <SegmentedControl aria-label="Period" options={PERIODS} value="week" onChange={nothing} />
      <CheckboxGroup aria-label="Periods" options={PERIODS} values={["day", "month"]} onChange={nothing} inline />
    </Column>
  ),
  "numbered-choices": () => (
    <NumberedChoices
      label="What to do with cancelled orders"
      choices={[
        { label: "Keep them", detail: "They stay in the list, struck through.", badge: "Recommended" },
        { label: "Leave them out" },
        "Something else",
      ]}
      selected={0}
      onChoose={nothing}
    />
  ),
  slider: () => (
    <Column>
      <Slider aria-label="Size" value={40} min={0} max={100} unit="%" onChange={nothing} />
      <Slider aria-label="Size" value={40} min={0} max={100} disabled onChange={nothing} />
    </Column>
  ),
  select: () => (
    <Column>
      {(["framed", "ghost", "chip"] as const).map((variant) => (
        <Select key={variant} aria-label="Period" variant={variant} options={PERIODS} value="week" onChange={nothing} />
      ))}
      <Select aria-label="Period" options={PERIODS} value={null} placeholder="Choose" onChange={nothing} />
      <Select aria-label="Period" options={PERIODS} value="week" disabled onChange={nothing} />
    </Column>
  ),
  "select-list": () => <Select aria-label="Period" options={PERIODS} value="week" onChange={nothing} />,
  "editable-combo": () => (
    <EditableCombo
      aria-label="Branch"
      value="feature/totals"
      options={[{ value: "main", label: "main" }]}
      onChange={nothing}
    />
  ),
  "dependency-picker": () => (
    <DependencyPicker
      groups={[
        {
          name: "Web",
          items: [
            { id: "web", name: "Web", description: "Serves pages and an API." },
            { id: "client", name: "HTTP Client", description: "Calls other services." },
          ],
        },
        { name: "Data", items: [{ id: "sql", name: "SQL", description: "Reads and writes a database." }] },
      ]}
      chosen={["web"]}
      onChange={nothing}
    />
  ),
  tabs: () => (
    <Column>
      {(["editor", "compact"] as const).map((variant) => (
        <div key={variant} style={{ width: "100%" }}>
          <Tabs
            aria-label="Open files"
            variant={variant}
            activeId="orders"
            onSelect={nothing}
            onClose={nothing}
            items={[
              { id: "orders", label: "orders.ts", icon: "file", closable: true },
              { id: "totals", label: "totals.ts", icon: "file", closable: true, modified: true },
              { id: "readme", label: "README.md", icon: "file", closable: true },
            ]}
          />
        </div>
      ))}
    </Column>
  ),
  toolbar: () => (
    <Toolbar aria-label="Orders">
      <IconButton icon="plus" title="Add" />
      <IconButton icon="search" title="Search" />
      <ToolbarGroup aria-label="Run">
        <ToolbarGroupName>Orders API</ToolbarGroupName>
        <ToolbarGroupDivider />
        <IconButton icon="run" title="Run" />
      </ToolbarGroup>
    </Toolbar>
  ),
  tree: () => (
    <div style={{ height: 140 }}>
      <Tree
        aria-label="Files"
        roots={FILES}
        getKey={(node) => node.key}
        getLabel={(node) => node.label}
        getIcon={(node) => node.icon}
        getChildren={(node) => node.children}
        isExpandable={(node) => !!node.children}
        defaultExpanded={["src"]}
        defaultSelected={["orders"]}
      />
    </div>
  ),
  list: () => (
    <div style={{ height: 120 }}>
      <List
        aria-label="Orders"
        items={["ORD-121", "ORD-122", "ORD-123"]}
        getKey={(item) => item}
        renderItem={(item) => item}
        defaultActiveIndex={1}
      />
    </div>
  ),
  "status-mark": () => (
    <Column>
      {STATUSES.map((kind) => (
        <StatusMark key={kind} kind={kind} label={kind} />
      ))}
    </Column>
  ),
  badge: () => (
    <Row>
      {(["neutral", "accent", "danger", "warning", "success", "claude"] as const).map((tone) => (
        <Badge key={tone} tone={tone}>
          {tone}
        </Badge>
      ))}
      <Badge tone="accent" dot>
        3
      </Badge>
    </Row>
  ),
  progress: () => (
    <div style={{ display: "grid", gap: "var(--space-3)" }}>
      <ProgressBar aria-label="Indexing" value={0.4} />
      <ProgressBar aria-label="Indexing" value={null} />
    </div>
  ),
  spinner: () => (
    <Row>
      <Spinner />
      <Spinner variant="spokes" />
    </Row>
  ),
  "empty-state": () => (
    <EmptyState title="No orders yet" icon="search" actions={<Button variant="primary">New Order</Button>}>
      An order appears here once a customer has placed one.
    </EmptyState>
  ),
  toast: () => (
    <div style={{ display: "grid", gap: "var(--space-3)" }}>
      {(["info", "success", "warning", "error"] as const).map((level) => (
        <Toast
          key={level}
          level={level}
          title="The totals were counted again"
          body="42 orders of this week."
          actions={[{ label: "Show", run: nothing }]}
          onClose={nothing}
        />
      ))}
    </div>
  ),
  "log-pane": () => (
    <div style={{ display: "flex", height: 160 }}>
      <LogPane
        sourceKey="orders"
        ariaLabel="Log of Orders"
        live
        start={(line) => {
          line({ stderr: false, text: "Orders listens on http://localhost:8080" });
          line({ stderr: false, text: "GET /orders 200 in 12 ms" });
          line({ stderr: true, text: "WARN The rate of EUR is a day old" });
          return nothing;
        }}
      />
    </div>
  ),
  "source-preview": () => (
    <div style={{ display: "flex", height: 120 }}>
      <SourcePreview path="/sample/totals.ts" line={1} load={() => Promise.resolve(SOURCE)} />
    </div>
  ),
  text: () => (
    <Column>
      <Row>
        <Kbd binding="Mod+Shift+F" />
        <Kbd>Enter</Kbd>
      </Row>
      <span>
        <Mnemonic text="Open File" char="F" />
      </span>
      <HighlightedText text="orders.ts" indices={[0, 1, 2]} />
      <RepositoryName name="acme-api" />
      <code>
        <SqlText sql="SELECT id, total FROM orders WHERE total > 100" />
      </code>
      <span>
        Counting
        <Dots />
      </span>
    </Column>
  ),
  icon: () => (
    <Row>
      {(["plus", "search", "run", "folder", "file", "warning", "error"] as const).map((name) => (
        <Icon key={name} name={name} />
      ))}
      <Icon name="plus" size={20} />
      {["class", "function", "variable"].map((kind) => (
        <SymbolBadge key={kind} kind={kind} />
      ))}
    </Row>
  ),
  menu: () => (
    <Menu
      open
      onClose={nothing}
      anchor={{ x: 40, y: 40 }}
      aria-label="Order"
      items={[
        { kind: "header", label: "Order" },
        { label: "Open", run: nothing },
        { label: "Copy Number", icon: "copy", run: nothing },
        { kind: "separator" },
        { label: "Delete", disabled: true, run: nothing },
      ]}
    />
  ),
  popup: () => (
    <Popup open onClose={nothing} anchor={{ x: 40, y: 40 }} aria-label="About the order">
      <div style={{ padding: "var(--space-3)" }}>ORD-123 was placed by Ida Holm.</div>
    </Popup>
  ),
  dialog: () => (
    <Dialog
      open
      onClose={nothing}
      title="Rename Order"
      width={420}
      buttons={[
        { label: "Cancel", role: "cancel" },
        { label: "Rename", role: "default", onClick: nothing },
      ]}
    >
      <Input aria-label="Name" defaultValue="ORD-123" />
    </Dialog>
  ),
  message: () => (
    <Dialog
      open
      onClose={nothing}
      variant="message"
      title="Delete ORD-123?"
      buttons={[
        { label: "Cancel", role: "cancel" },
        { label: "Delete", role: "default", onClick: nothing },
      ]}
    >
      The order and its lines are gone for good.
    </Dialog>
  ),
};

/** Around a part: as wide as it says, else as wide as it is. */
export function Part({ id }: { id: PartId }) {
  const frame: PartFrame = partFrames.find((one) => one.id === id)!;
  const style: CSSProperties = {
    width: frame.width ?? "max-content",
    padding: "var(--space-3)",
    background: "var(--bg-island)",
  };
  return (
    <div id="part" style={style}>
      {parts[id]()}
    </div>
  );
}

const asked = new URLSearchParams(location.search).get("part");
const root = document.getElementById("root");
if (root && asked && asked in parts) createRoot(root).render(<Part id={asked as PartId} />);
