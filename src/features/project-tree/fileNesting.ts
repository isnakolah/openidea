/**
 * Configurable file nesting in the default Project view (IDEA's "File Nesting…").
 * Within one directory a file nests under another when stripping a rule's
 * suffixes leaves the same name (`handler.go` ← `handler_test.go`). A `*` in
 * the child's suffix stands for any part between dots, as Rider and Visual
 * Studio nest .NET files: `.cs` ← `.*.cs` puts `Todo.AuditTrail.cs` under
 * `Todo.cs`, `.json` ← `.*.json` `appsettings.Development.json` under
 * `appsettings.json`. On by default; the switch and rules persist in localStorage.
 */
import { create } from "zustand";
import type { ProjectNode, TreeModel } from "./model";

export interface FileNestingRule {
  /** Suffix of the parent file's name (`handler.go`). */
  parent: string;
  /** Suffix of the nested child's name (`handler_test.go`). */
  child: string;
}

export interface FileNestingConfig {
  enabled: boolean;
  rules: readonly FileNestingRule[];
}

/** The rules before the .NET ones: a saved copy of exactly these takes the new defaults. */
const FIRST_DEFAULT_RULES: readonly FileNestingRule[] = [
  { parent: ".go", child: "_test.go" },
  { parent: ".tsx", child: ".test.tsx" },
  { parent: ".css", child: ".css.map" },
];

export const DEFAULT_FILE_NESTING_RULES: readonly FileNestingRule[] = [
  ...FIRST_DEFAULT_RULES,
  // .NET, as Rider nests them: code-behind and generated code under the file they belong to,
  // a class's partial files under its file, and per-environment settings under the base ones.
  { parent: ".razor", child: ".razor.cs" },
  { parent: ".razor", child: ".razor.css" },
  { parent: ".razor", child: ".razor.js" },
  { parent: ".cshtml", child: ".cshtml.cs" },
  { parent: ".cshtml", child: ".cshtml.css" },
  { parent: ".xaml", child: ".xaml.cs" },
  { parent: ".axaml", child: ".axaml.cs" },
  { parent: ".resx", child: ".Designer.cs" },
  { parent: ".cs", child: ".*.cs" },
  { parent: ".json", child: ".*.json" },
];

export const DEFAULT_FILE_NESTING: FileNestingConfig = { enabled: true, rules: DEFAULT_FILE_NESTING_RULES };

const sameRules = (a: readonly FileNestingRule[], b: readonly FileNestingRule[]) =>
  a.length === b.length && a.every((r, i) => r.parent === b[i]!.parent && r.child === b[i]!.child);

const STORAGE_KEY = "openidea.projectTree.fileNesting";

function readConfig(): FileNestingConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_FILE_NESTING;
    const parsed = JSON.parse(raw) as Partial<FileNestingConfig>;
    const rules = validRules(parsed.rules ?? []);
    // Rules never edited since the .NET ones were added get them too.
    return {
      enabled: parsed.enabled === true,
      rules: sameRules(rules, FIRST_DEFAULT_RULES) ? [...DEFAULT_FILE_NESTING_RULES] : rules,
    };
  } catch {
    return DEFAULT_FILE_NESTING;
  }
}

/** Rules that can ever match: both suffixes non-empty and different, no duplicates. */
export function validRules(rules: readonly FileNestingRule[]): FileNestingRule[] {
  const seen = new Set<string>();
  const out: FileNestingRule[] = [];
  for (const rule of rules) {
    const parent = typeof rule?.parent === "string" ? rule.parent : "";
    const child = typeof rule?.child === "string" ? rule.child : "";
    if (!parent || !child || parent === child) continue;
    const key = `${parent}\u0000${child}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ parent, child });
  }
  return out;
}

export const useFileNesting = create<{ config: FileNestingConfig }>(() => ({ config: readConfig() }));

export function setFileNestingConfig(config: FileNestingConfig) {
  const normalized: FileNestingConfig = { enabled: config.enabled, rules: validRules(config.rules) };
  useFileNesting.setState({ config: normalized });
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    /* storage unavailable or full: the choice just isn't remembered */
  }
}

/** The stem of `name` once its non-empty `suffix` falls off; null when the suffix doesn't apply. */
const stemOf = (name: string, suffix: string): string | null => {
  if (!suffix || name.length <= suffix.length || !name.endsWith(suffix)) return null;
  return name.slice(0, name.length - suffix.length);
};

/**
 * The stems `name` leaves under a child suffix, longest first. A `*` in the suffix stands for one
 * or more characters starting after a dot: `.*.cs` leaves `Todo` of `Todo.AuditTrail.cs`, and
 * `A.B` then `A` of `A.B.C.cs`, so a file nests under its closest parent.
 */
export function childStems(name: string, suffix: string): string[] {
  const star = suffix.indexOf("*");
  if (star < 0) {
    const stem = stemOf(name, suffix);
    return stem === null ? [] : [stem];
  }
  const [before, after] = [suffix.slice(0, star), suffix.slice(star + 1)];
  const rest = stemOf(name, after);
  if (rest === null) return [];
  const stems: string[] = [];
  for (let i = rest.length - 1; i > 0; i--) {
    if (rest.startsWith(before, i) && i + before.length < rest.length) stems.push(rest.slice(0, i));
  }
  return stems;
}

const nestable = (node: ProjectNode) => !node.dir && !node.placeholder && !node.group && !node.member;

export interface NestedSiblings {
  /** The directory's rows with nested children taken out (original order kept). */
  nodes: ProjectNode[];
  /** Children nested under a parent file, by its key. */
  nested: ReadonlyMap<string, ProjectNode[]>;
}

/**
 * Applies the rules to one directory's rows: each file nests under the first
 * eligible parent of the first rule whose suffixes leave matching stems. A file
 * nested under a parent never becomes a parent itself, so nesting stays one
 * level deep and every file appears once. Null when nothing nests.
 */
export function nestSiblings(nodes: readonly ProjectNode[], rules: readonly FileNestingRule[]): NestedSiblings | null {
  const files = nodes.filter(nestable);
  if (!files.length || !rules.length) return null;
  const parentOf = new Map<ProjectNode, ProjectNode>();
  const childrenOf = new Map<ProjectNode, ProjectNode[]>();
  for (const rule of rules) {
    for (const child of files) {
      if (parentOf.has(child)) continue;
      for (const stem of childStems(child.label, rule.child)) {
        const parent = files.find(
          (p) => p !== child && !parentOf.has(p) && p.key !== child.key && stemOf(p.label, rule.parent) === stem,
        );
        if (!parent) continue;
        parentOf.set(child, parent);
        const kids = childrenOf.get(parent);
        childrenOf.set(parent, kids ? [...kids, child] : [child]);
        break;
      }
    }
  }
  if (!childrenOf.size) return null;
  const nested = new Map<string, ProjectNode[]>();
  const top: ProjectNode[] = [];
  for (const node of nodes) {
    if (parentOf.has(node)) continue;
    const kids = childrenOf.get(node);
    if (kids) nested.set(node.key, kids);
    top.push(node);
  }
  return { nodes: top, nested };
}

/** Nests files under their parents in every directory of the model. */
export function withFileNesting(model: TreeModel, rules: readonly FileNestingRule[]): TreeModel {
  if (!rules.length) return model;
  let children: Map<string, ProjectNode[]> | null = null;
  for (const [key, nodes] of model.children) {
    const nested = nestSiblings(nodes, rules);
    if (!nested) continue;
    children ??= new Map(model.children);
    children.set(key, nested.nodes);
    for (const [parent, kids] of nested.nested) children.set(parent, kids);
  }
  return children ? { ...model, children } : model;
}
