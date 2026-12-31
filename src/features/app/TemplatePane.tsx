/** The form of one template (`generators/*.toml`), and what it does while the host creates the project. */
import { Channel } from "@tauri-apps/api/core";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  call,
  commands,
  isCancelled,
  isErrorKind,
  isTauri,
  nextRequestId,
  type Field,
  type GeneratorInfo,
  type Requirement,
  type RemoteTarget,
  type ScaffoldEvent,
  type Sdk,
  type SdkKind,
} from "@/platform/ipc";
import { choosePath } from "@/platform/choosePath";
import { dirname, useProject } from "@/platform/project";
import { defaultMavenParent, mavenParentDir, type MavenParentOption } from "@/platform/mavenParent";
import { isModuleLocation } from "@/platform/projectModules";
import { useTx, useTxTemplate } from "@/platform/i18n";
import { openRemoteProject } from "@/workbench/projectWindow";
import { PaneForm, PaneRow, PlaceFields, usePaneFrame, usePaneHost, type PaneFrame } from "@/workbench/newProject/Pane";
import { setPlace, usePlace } from "@/workbench/newProject/place";
import { remoteLocation, routeNewProject, useRemote } from "@/platform/remote";
import { sshSessionName, useLocalSshConfigs } from "@/platform/sshSessions";
import { sshLabel } from "@/platform/remoteSettings";
import { Button, Checkbox, DependencyPicker, Icon, Input, Select, type SelectOption, T, hasIcon } from "@/ui";
import {
  effectiveValues,
  fieldError,
  isVisible,
  projectFolder,
  versionAtLeast,
  type Values,
} from "./newProjectTemplate";
import { isXcodeTemplate } from "./NewProjectList";
import { defaultProjectDirectory, openProjectWithPolicy } from "./windows";
import styles from "./newProject.module.css";

/** Why `name` cannot be a project folder name, or null. */
export function projectNameError(name: string): string | null {
  const n = name.trim();
  if (!n) return "Enter a project name";
  if (/[/\\:*?"<>|]/.test(n) || n === "." || n === ".." || n.startsWith("."))
    return "The name contains characters a folder name cannot have";
  return null;
}

export function joinPath(dir: string, name: string): string {
  const sep = dir.includes("\\") && !dir.includes("/") ? "\\" : "/";
  return dir.endsWith("/") || dir.endsWith("\\") ? `${dir}${name.trim()}` : `${dir}${sep}${name.trim()}`;
}

/** A location on a machine: `distro` is its WSL distribution (`null`: this machine). */
interface ProjectHost {
  distro: string | null;
  path: string;
}

/** Whether `location` is on a network share, which may be a WSL distribution's. */
const isShare = (location: string) => /^[\\/]{2}/.test(location);

/**
 * The machine and folder of `location`, so that a project on a `\\wsl.localhost` share is created
 * by its distribution. `null` until that is known; `distro` is the last known one meanwhile.
 */
function useProjectHost(location: string, enabled: boolean): { host: ProjectHost | null; distro: string | null } {
  const [resolved, setResolved] = useState<(ProjectHost & { location: string }) | null>(null);
  const share = enabled && isShare(location);
  useEffect(() => {
    if (!share) return;
    let live = true;
    // Debounced: each distribution named while typing would be connected to.
    const timer = setTimeout(() => {
      const found = (host: ProjectHost) => live && setResolved({ location, ...host });
      commands
        .wslResolve(location)
        .then((wsl) =>
          found(
            wsl?.target.kind === "wsl"
              ? { distro: wsl.target.distro, path: wsl.path }
              : { distro: null, path: location },
          ),
        )
        .catch(() => found({ distro: null, path: location }));
    }, 300);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [location, share]);
  if (!share) return { host: { distro: null, path: location }, distro: null };
  return { host: resolved?.location === location ? resolved : null, distro: resolved?.distro ?? null };
}

function errorText(e: unknown) {
  // A command without a result type rejects with the plain error object.
  return typeof e === "object" && e !== null && "message" in e ? String(e.message) : String(e);
}

const LOCATION_KEY = "openidea.newProject.location";
const DEFAULT_NAME = "untitled";

function lastLocation(key: string): string {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

function saveLocation(key: string, dir: string) {
  try {
    localStorage.setItem(key, dir);
  } catch {
    // Not kept: the next project starts from the default location.
  }
}

function locationKey(target = useRemote.getState().session?.target): string {
  return target ? `${LOCATION_KEY}.${remoteLocation(target, "/")}` : LOCATION_KEY;
}

/** Default Project Directory, else where the last project was created, else the parent of the open project. */
function initialLocation(): string {
  const remote = useRemote.getState().session;
  if (remote) return lastLocation(locationKey()) || dirname(remote.root);
  const preset = defaultProjectDirectory() || lastLocation(LOCATION_KEY);
  if (preset) return preset;
  const root = useProject.getState().project?.root;
  return root ? root.slice(0, Math.max(root.lastIndexOf("/"), 1)) : "";
}

/** Tabs of the Xcode Project chooser, in order. */
const APPLE_PLATFORMS: readonly { id: string; label: string }[] = [
  { id: "multiplatform", label: "Multiplatform" },
  { id: "ios", label: "iOS" },
  { id: "macos", label: "macOS" },
];
const REMEMBERED_KEY = "openidea.newProject.remembered";

/** Values of `remember` fields from the last project that had them, by field id. */
function rememberedValues(): Values {
  try {
    const v = JSON.parse(localStorage.getItem(REMEMBERED_KEY) ?? "{}") as unknown;
    return v && typeof v === "object" ? (v as Values) : {};
  } catch {
    return {};
  }
}

function saveRemembered(fields: readonly Field[], values: Values) {
  const kept = { ...rememberedValues() };
  for (const f of fields) if (f.remember && f.id in values) kept[f.id] = values[f.id] ?? "";
  try {
    localStorage.setItem(REMEMBERED_KEY, JSON.stringify(kept));
  } catch {
    // Not kept: the next project starts from the defaults.
  }
}

/** Why `name` does not match the generator's `namePattern`, or null. */
function namePatternError(pattern: string | null | undefined, name: string): string | null {
  if (!pattern) return null;
  try {
    return new RegExp(pattern, "u").test(name.trim())
      ? null
      : "Use letters, digits, spaces, hyphens and underscores, starting with a letter, digit or underscore";
  } catch {
    return null;
  }
}

const NO_VALUES: Values = {};
const NO_FIELDS: Field[] = [];
const NO_MAVEN_PARENTS: readonly MavenParentOption[] = [];
const NO_GENERATORS: readonly GeneratorInfo[] = [];

interface Job {
  steps: string[];
  lines: string[];
  error: string | null;
  cancel: () => void;
}

export interface TemplatePaneProps {
  catalog: readonly GeneratorInfo[];
  /** The template's id. */
  selected: string;
  onSelect: (id: string) => void;
  standalone?: boolean;
  /** Opens the created project; defaults to opening it from this window. */
  onCreated?: (dir: string, values?: Values) => Promise<void>;
  /** New Module reuses the generators, keeping the result in the open project. */
  moduleRoot?: string;
  /** Only this generator, with these values fixed and hidden; the result joins the open project. */
  preset?: GeneratorPreset;
  location?: string;
  /** Maven POMs that can own a generated module. Only used by New Module. */
  mavenParents?: readonly MavenParentOption[];
}

/** The wizard with one generator: no generator list, and the fields of `values` fixed and hidden. */
export interface GeneratorPreset {
  title: string;
  generator: string;
  values: Values;
}

export function TemplatePane({
  catalog: localCatalog,
  selected,
  onSelect,
  standalone = false,
  onCreated,
  moduleRoot,
  preset,
  location: presetLocation,
  mavenParents = NO_MAVEN_PARENTS,
}: TemplatePaneProps) {
  /** The result joins the open project: no repository of its own, and its place isn't kept. */
  const joins = !!moduleRoot || !!preset;
  const { close } = usePaneHost();
  const tx = useTx();
  const txTemplate = useTxTemplate();
  /** The Xcode Project chooser: its tab, and whether the template's options are shown. */
  const [platform, setPlatform] = useState("ios");
  /** The Xcode template whose options are shown; the chooser is shown for any other. */
  const [optionsOf, setOptionsOf] = useState<string | null>(null);
  const [templateFilter, setTemplateFilter] = useState("");
  const shared = usePlace();
  const [own, setOwn] = useState<{ name: string | null; location: string | null }>({ name: null, location: null });
  // A module has a place of its own; a project keeps its place from one kind to the next.
  const place = joins ? own : shared;
  const changePlace = (to: Partial<typeof own>) => (joins ? setOwn((p) => ({ ...p, ...to })) : setPlace(to));
  /** Until the person names it: the first free `untitled…` in the location. */
  const [free, setFree] = useState(DEFAULT_NAME);
  const name = place.name ?? free;
  const nameEdited = place.name !== null;
  const configs = useLocalSshConfigs(standalone);
  /** The SSH configuration the project is created on (`""`: this computer or the location's WSL distribution). */
  const [ssh, setSsh] = useState("");
  /** The location typed or chosen per SSH configuration; this computer's is the shared place. */
  const [sshLocations, setSshLocations] = useState<Record<string, string>>({});
  const [start, setStart] = useState(() => presetLocation ?? initialLocation());
  const location = ssh
    ? (sshLocations[ssh] ?? (lastLocation(locationKey({ kind: "ssh", config: ssh })) || "~"))
    : (place.location ?? start);
  const setLocation = (dir: string) =>
    ssh ? setSshLocations((all) => ({ ...all, [ssh]: dir })) : changePlace({ location: dir });
  /** The project path last checked, and why it cannot be created there. */
  const [checked, setChecked] = useState<{ path: string; error: string | null } | null>(null);
  /** The chosen parent POM (`""` = none); `null` until one is chosen. */
  const [chosenParent, setChosenParent] = useState<string | null>(null);
  const [git, setGit] = useState(!joins);
  /** Values the user set, per generator; the rest are rendered defaults. */
  const [edited, setEdited] = useState<Record<string, Values>>({});
  const [dynamic, setDynamic] = useState<{ id: string; key: string; fields: Field[] } | null>(null);
  const [dynamicError, setDynamicError] = useState<string | null>(null);
  // Tagged with their generator, so another generator's warnings don't linger until its own check returns.
  const [requirements, setRequirements] = useState<{
    generator: string;
    valuesKey: string;
    list: Requirement[];
    error?: string;
  } | null>(null);
  /** Installed SDKs by kind, once detected. */
  const [sdks, setSdks] = useState<Partial<Record<string, Sdk[]>>>({});
  const detecting = useRef(new Set<string>());
  const [job, setJob] = useState<Job | null>(null);
  useEffect(() => {
    if (presetLocation || initialLocation()) return;
    // Otherwise the user's home.
    void import("@tauri-apps/api/path")
      .then((p) => p.homeDir())
      .then(setStart)
      .catch(() => {});
  }, [presetLocation]);

  const { host, distro } = useProjectHost(location.trim(), standalone && !ssh);
  const target = useMemo<RemoteTarget | null>(
    () => (ssh ? { kind: "ssh", config: ssh } : distro !== null ? { kind: "wsl", distro } : null),
    [ssh, distro],
  );
  /** The machine the form runs on, as a key: `null` for this one. */
  const machine = target ? remoteLocation(target, "/") : null;
  const [retry, setRetry] = useState(0);
  const hostLocation = host?.path ?? "";

  // Before the effects that call the backend: they run where the project will be.
  useEffect(() => {
    if (standalone) routeNewProject(target);
  }, [standalone, target]);

  /** The templates of the SSH host or WSL distribution the project goes to; this machine's are `localCatalog`. */
  const [awayCatalog, setAwayCatalog] = useState<{
    machine: string;
    list: readonly GeneratorInfo[] | null;
    error: string | null;
  } | null>(null);
  useEffect(() => {
    let live = true;
    // What was detected or chosen on another machine doesn't apply to this one.
    setRequirements(null);
    setChecked(null);
    setDynamicError(null);
    setSdks({});
    setEdited({});
    setDynamic(null);
    detecting.current = new Set();
    if (machine === null) return;
    setAwayCatalog({ machine, list: null, error: null });
    commands
      .scaffoldCatalog()
      .then((list) => {
        if (!live) return;
        setAwayCatalog({ machine, list, error: null });
        if (!preset && !list.some((g) => g.id === selected)) onSelect("empty");
      })
      .catch((e: unknown) => live && setAwayCatalog({ machine, list: null, error: errorText(e) }));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reloaded per machine only
  }, [machine, retry]);
  const away = machine !== null ? (awayCatalog?.machine === machine ? awayCatalog : null) : null;
  const catalog = machine === null ? localCatalog : (away?.list ?? NO_GENERATORS);
  const catalogError = away?.error ?? null;

  const generator = catalog.find((g) => g.id === selected) ?? null;
  const editedValues = edited[selected] ?? NO_VALUES;
  const ownValues = useMemo(
    () => (preset ? { ...editedValues, ...preset.values } : editedValues),
    [editedValues, preset],
  );
  // A project service's metadata depends only on its server (and, for .NET, the pinned SDK).
  const dynamicKey = `${selected}\0${ownValues.server ?? ""}\0${ownValues.sdk ?? ""}`;
  const dynamicFields = dynamic && dynamic.key === dynamicKey ? dynamic.fields : NO_FIELDS;
  // A service's field with the id of a fixed one (.NET's installed templates) takes its place.
  const fields = useMemo(() => {
    const own = generator?.fields ?? [];
    const replaced = own.map((f) => dynamicFields.find((d) => d.id === f.id) ?? f);
    return [...replaced, ...dynamicFields.filter((d) => !own.some((f) => f.id === d.id))];
  }, [generator, dynamicFields]);
  const xcode = isXcodeTemplate(generator);
  const values = useMemo(() => {
    const remembered = rememberedValues();
    const seeded: Values = {};
    for (const f of fields) if (f.remember && f.id in remembered) seeded[f.id] = remembered[f.id] ?? "";
    const out = effectiveValues(fields, name, { ...seeded, ...ownValues });
    if (xcode) out.platform = platform;
    return out;
  }, [fields, name, ownValues, xcode, platform]);
  const valuesKey = JSON.stringify(values);
  const mavenParentVisible =
    !!moduleRoot &&
    (generator?.id === "java" || generator?.id === "kotlin") &&
    values.build === "maven" &&
    mavenParents.length > 0;
  const mavenParent = mavenParentVisible
    ? (chosenParent ?? defaultMavenParent(mavenParents, presetLocation ?? moduleRoot))
    : "";

  useEffect(() => {
    if (!generator?.dynamic) return;
    setDynamicError(null);
    const request = nextRequestId();
    let live = true;
    const timer = setTimeout(() => {
      call(
        commands.scaffoldOptions(generator.id, { server: ownValues.server ?? "", sdk: ownValues.sdk ?? "" }, request),
      )
        .then((f) => live && setDynamic({ id: generator.id, key: dynamicKey, fields: f }))
        .catch((e: unknown) => live && !isCancelled(e) && setDynamicError(errorText(e)));
    }, 400);
    return () => {
      live = false;
      clearTimeout(timer);
      void commands.cancelRequest(request).catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refetch per generator, server and SDK only
  }, [dynamicKey, generator?.dynamic]);

  // Cancel the old host's options before clearing its route.
  useEffect(() => {
    if (standalone) return () => routeNewProject(null);
  }, [standalone]);

  useEffect(() => {
    if (!generator) return;
    let live = true;
    const timer = setTimeout(() => {
      call(commands.scaffoldRequirements(generator.id, JSON.parse(valuesKey) as Values))
        .then((list) => live && setRequirements({ generator: generator.id, valuesKey, list }))
        .catch(
          (e: unknown) =>
            live && setRequirements({ generator: generator.id, valuesKey, list: [], error: errorText(e) }),
        );
    }, 300);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [generator, valuesKey]);

  const sdkKinds = [...new Set(fields.flatMap((f) => (f.kind.type === "sdk" ? [f.kind.sdk] : [])))].join(",");
  useEffect(() => {
    for (const kind of sdkKinds.split(",")) {
      if (!kind || sdks[kind] || detecting.current.has(kind)) continue;
      detecting.current.add(kind);
      const machine = detecting.current;
      const found = (list: Sdk[]) => machine === detecting.current && setSdks((all) => ({ ...all, [kind]: list }));
      call(commands.sdkDetect(kind as SdkKind))
        .then(found)
        .catch(() => found([]));
    }
  }, [sdkKinds, sdks]);

  const setValue = (id: string, value: string) =>
    setEdited((all) => ({ ...all, [selected]: { ...(all[selected] ?? {}), [id]: value } }));

  const syntaxError = projectNameError(name);
  const folder = projectFolder(generator?.directory, fields, name, ownValues);
  const remote = useRemote((s) => s.session);
  const invalidLocation = ssh
    ? !!hostLocation && !/^(?:~(?:\/|$)|\/|[a-zA-Z]:[\\/])/.test(hostLocation)
    : !!remote && remote.os !== "windows" && !location.trim().startsWith("/");
  const path = hostLocation && !syntaxError && !invalidLocation ? joinPath(hostLocation, folder) : "";
  const moduleLocationError = moduleRoot && path && !isModuleLocation(moduleRoot, path);
  const nameError =
    syntaxError ??
    (invalidLocation ? "Enter an absolute location" : null) ??
    (moduleLocationError ? "Create the module inside the opened project" : null) ??
    namePatternError(generator?.namePattern, name) ??
    (checked?.path === path ? checked.error : null);

  const configuring = job === null;
  const ready = !ssh || (!!away?.list && configuring);
  useEffect(() => {
    const dir = hostLocation;
    if (!ready || nameEdited || !dir || invalidLocation) return;
    let live = true;
    const timer = setTimeout(() => {
      call(commands.scaffoldFreeName(dir, DEFAULT_NAME))
        .then((found) => live && setFree(found))
        .catch(() => {});
    }, 200);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [hostLocation, target, ready, nameEdited, invalidLocation]);

  useEffect(() => {
    if (!path || !ready) return;
    let live = true;
    const dir = hostLocation;
    const timer = setTimeout(() => {
      // SSH needs a new directory. The local and WSL wizards also accept an empty one.
      const check = ssh
        ? call(commands.scaffoldFreeName(dir, folder)).then((free) => free !== folder)
        : call(commands.scaffoldTargetTaken(dir, folder));
      check
        .then(
          (taken) =>
            live &&
            setChecked({
              path,
              error: !taken
                ? null
                : ssh
                  ? "A file or folder with this name already exists"
                  : "A folder with this name already exists and is not empty",
            }),
        )
        .catch((e: unknown) => live && ssh && setChecked({ path, error: errorText(e) }));
    }, 150);
    return () => {
      live = false;
      clearTimeout(timer);
    };
    // `path` already reflects `location` and `name`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, target, ready]);
  const visibleFields = fields.filter((f) => isVisible(f, values) && !(preset && f.id in preset.values));
  const invalidField = visibleFields.find((f) => fieldError(f, values[f.id] ?? ""));
  const missing =
    requirements && requirements.generator === generator?.id ? requirements.list.filter((r) => !r.satisfied) : [];
  // A service with nothing to add (`dotnet` missing) leaves the fixed fields, which is a loaded answer.
  const loadingDynamic = !!generator?.dynamic && dynamic?.key !== dynamicKey && !dynamicError;
  const sshError =
    ssh && (!configs.some((c) => c.id === ssh) ? tx("SSH configuration not found") : requirements?.error);
  const pending =
    !!ssh &&
    (checked?.path !== path ||
      requirements?.generator !== generator?.id ||
      requirements?.valuesKey !== valuesKey ||
      !!sshError);
  const invalid =
    pending || !generator || !!nameError || !hostLocation || !!invalidField || missing.length > 0 || loadingDynamic;

  const browse = async () => {
    const dir = await choosePath({
      directory: true,
      title: "Project Location",
      defaultPath: invalidLocation ? undefined : location || undefined,
      ...(ssh ? { ssh } : {}),
    });
    if (dir) setLocation(dir);
  };

  const create = async () => {
    if (invalid || job || !generator) return;
    const key = locationKey(target?.kind === "ssh" ? target : undefined);
    const request = nextRequestId();
    const channel = new Channel<ScaffoldEvent>();
    const next: Job = {
      steps: [],
      lines: [],
      error: null,
      cancel: () => void commands.cancelRequest(request).catch(() => {}),
    };
    if (ssh) setChecked(null);
    setJob(next);
    channel.onmessage = (e) =>
      setJob((j) =>
        j && e.type === "step" ? { ...j, steps: [...j.steps, e.text] } : j ? { ...j, lines: [...j.lines, e.text] } : j,
      );
    const submitted: Values = {};
    for (const f of fields) if (isVisible(f, values)) submitted[f.id] = values[f.id] ?? "";
    if (mavenParentVisible && mavenParent) submitted.mavenParent = mavenParent;
    if (xcode) submitted.platform = platform;
    try {
      const created = await call(
        commands.scaffoldCreate(
          {
            generator: generator.id,
            location: hostLocation,
            name: name.trim(),
            git: git && generator.git,
            values: submitted,
          },
          request,
          channel,
        ),
      );
      // The project window opens the share's folder through the distribution.
      const dir =
        target?.kind === "ssh"
          ? remoteLocation(target, created)
          : distro === null
            ? created
            : `//wsl.localhost/${distro}${created}`;
      if (!joins) saveLocation(key, location.trim());
      saveRemembered(fields, submitted);
      if (onCreated) {
        if (moduleRoot) await onCreated(dir, submitted);
        else await onCreated(dir);
        return;
      }
      close();
      if (remote) await openRemoteProject(remote.target, dir);
      else await openProjectWithPolicy(dir);
    } catch (e) {
      if (isCancelled(e)) setJob(null);
      else {
        const error =
          ssh && isErrorKind(e, "unavailable")
            ? `${txTemplate(errorText(e))}\n${tx`Check ${path} on the SSH host before trying again.`}`
            : errorText(e);
        setJob((j) => (j ? { ...j, error } : j));
      }
    }
  };

  // Coming back to the Xcode templates starts at the chooser again.
  if (optionsOf !== null && generator && !xcode) setOptionsOf(null);
  const choosingTemplate = xcode && optionsOf !== selected;
  const failed = job !== null && job.error !== null;
  const cancel = { label: "Cancel", role: "cancel" } as const;
  const frame: PaneFrame = job
    ? failed
      ? {
          buttons: [
            { label: "Back", role: "default", onClick: () => setJob(null) },
            { label: "Close", role: "cancel" },
          ],
        }
      : { buttons: [{ ...cancel, onClick: job.cancel }], onCancel: job.cancel, busy: true }
    : {
        unsaved: nameEdited || Object.keys(editedValues).length > 0,
        buttons: choosingTemplate
          ? [{ label: "Continue", role: "default", onClick: () => setOptionsOf(selected) }, cancel]
          : [
              { id: "create", label: "Create", role: "default", disabled: invalid, onClick: () => void create() },
              ...(xcode ? [{ label: "Back", role: "extra" as const, onClick: () => setOptionsOf(null) }] : []),
              cancel,
            ],
      };
  usePaneFrame(frame);

  if (job) return <ProgressView job={job} standalone={standalone} />;
  if (choosingTemplate)
    return (
      <TemplateChooser
        templates={catalog.filter(isXcodeTemplate)}
        platform={platform}
        onPlatform={(p) => {
          setPlatform(p);
          if (!generator?.platforms.includes(p)) {
            const first = catalog.find((g) => g.platforms.includes(p));
            if (first) onSelect(first.id);
          }
        }}
        filter={templateFilter}
        onFilter={setTemplateFilter}
        selected={selected}
        onSelect={onSelect}
        onOpen={(id) => {
          setOptionsOf(id);
          onSelect(id);
        }}
      />
    );
  const about = generator?.description ? tx(generator.description) : undefined;
  return (
    <PaneForm
      title={preset?.title ?? generator?.name ?? (moduleRoot ? "New Module" : "New Project")}
      about={xcode ? `${tx(APPLE_PLATFORMS.find((p) => p.id === platform)?.label ?? "")} · ${about ?? ""}` : about}
    >
      {/* MERGE-DESIGN(M11-W1): upstream's SSH host choice for a new project, placed above Name. */}
      {standalone && !joins && (configs.length > 0 || ssh) && (
        <PaneRow label="Create in:" htmlFor="np-host">
          <Select
            id="np-host"
            className={styles.fieldSelect}
            value={ssh}
            options={[
              { value: "", verbatim: true, label: distro ? tx`WSL: ${distro}` : tx("This computer") },
              ...configs.map((c) => ({
                value: c.id,
                label: sshSessionName(c),
                detail: tx`SSH: ${sshLabel(c)}`,
                verbatim: true,
                verbatimDetail: true,
              })),
            ]}
            onChange={setSsh}
            aria-label={tx("Create in:")}
          />
        </PaneRow>
      )}
      <PlaceFields
        nameLabel={xcode ? "Product Name:" : "Name:"}
        autoFocus
        name={name}
        typed={nameEdited}
        onName={(to) => changePlace({ name: to })}
        location={location}
        onLocation={setLocation}
        onBrowse={isTauri() ? () => void browse() : undefined}
        error={
          nameError
            ? { text: txTemplate(nameError), field: invalidLocation && !syntaxError ? "location" : "name" }
            : null
        }
        hint={
          path && txTemplate(moduleRoot ? `Module will be created in: ${path}` : `Project will be created in: ${path}`)
        }
      />
      {catalogError && (
        <PaneRow>
          <div className={styles.error}>{txTemplate(catalogError)}</div>
          <Button onClick={() => setRetry((n) => n + 1)}>
            <T>Retry</T>
          </Button>
        </PaneRow>
      )}
      {machine !== null && !away?.list && !catalogError && (
        <PaneRow>
          <span className={styles.hint}>
            <T>Connecting to the host…</T>
          </span>
        </PaneRow>
      )}
      {mavenParentVisible && (
        <PaneRow label="Parent:" htmlFor="np-maven-parent">
          <Select
            id="np-maven-parent"
            className={`${styles.fieldSelect} ${styles.parentSelect}`}
            value={mavenParent}
            options={[
              { value: "", label: tx("None") },
              ...mavenParents.map((parent) => ({ value: parent.value, label: parent.label })),
            ]}
            onChange={(value) => {
              setChosenParent(value);
              const parent = mavenParents.find((candidate) => candidate.value === value);
              changePlace({ location: parent ? mavenParentDir(parent) : (presetLocation ?? moduleRoot) });
            }}
            aria-label={tx("Parent:")}
          />
        </PaneRow>
      )}
      {generator?.git && !joins && (
        <PaneRow>
          <Checkbox checked={git} onChange={setGit} label="Create Git repository" />
        </PaneRow>
      )}
      {visibleFields.map((f) => (
        <FieldRow
          key={f.id}
          field={f}
          value={values[f.id] ?? ""}
          onChange={(v) => setValue(f.id, v)}
          sdks={f.kind.type === "sdk" ? (sdks[f.kind.sdk] ?? null) : null}
        />
      ))}
      {loadingDynamic && (
        <PaneRow>
          <span className={styles.hint}>
            <T>Loading options…</T>
          </span>
        </PaneRow>
      )}
      {dynamicError && (
        <PaneRow>
          <div className={styles.error}>{txTemplate(dynamicError)}</div>
        </PaneRow>
      )}
      {sshError && (
        <PaneRow>
          <div className={styles.error}>{txTemplate(sshError)}</div>
        </PaneRow>
      )}
      {missing.map((r) => (
        <div key={r.program} className={styles.missing}>
          <Icon name="warning" />
          <span>
            {r.found
              ? tx`${r.program} ${r.found} is installed, but this project needs ${r.min ?? ""} or later.`
              : tx`${r.program} is not installed.`}{" "}
            {r.hint && tx(r.hint)}
          </span>
        </div>
      ))}
    </PaneForm>
  );
}

/**
 * Xcode's "Choose a template" step: platform tabs and a filter above the templates of the
 * chosen platform, as a grid of tiles under their section headings.
 */
function TemplateChooser({
  templates,
  platform,
  onPlatform,
  filter,
  onFilter,
  selected,
  onSelect,
  onOpen,
}: {
  templates: readonly GeneratorInfo[];
  platform: string;
  onPlatform: (platform: string) => void;
  filter: string;
  onFilter: (filter: string) => void;
  selected: string;
  onSelect: (id: string) => void;
  onOpen: (id: string) => void;
}) {
  const tx = useTx();
  const q = filter.trim().toLowerCase();
  const shown = templates.filter(
    (t) =>
      t.platforms.includes(platform) &&
      (!q || t.name.toLowerCase().includes(q) || (tx(t.name) ?? "").toLowerCase().includes(q)),
  );
  const sections = new Map<string, GeneratorInfo[]>();
  for (const t of shown) sections.set(t.section, [...(sections.get(t.section) ?? []), t]);
  return (
    <div className={styles.chooser}>
      <div className={styles.chooserBar}>
        <div className={styles.segmented} role="tablist" aria-label={tx("Platform")}>
          {APPLE_PLATFORMS.filter((p) => templates.some((t) => t.platforms.includes(p.id))).map((p) => (
            <button
              key={p.id}
              type="button"
              role="tab"
              aria-selected={p.id === platform}
              aria-pressed={p.id === platform}
              onClick={() => onPlatform(p.id)}
            >
              {tx(p.label)}
            </button>
          ))}
        </div>
        <Input
          className={styles.chooserFilter}
          value={filter}
          placeholder="Filter"
          aria-label={tx("Filter templates")}
          onChange={(e) => onFilter(e.target.value)}
        />
      </div>
      <div className={styles.templates}>
        {[...sections].map(([section, items]) => (
          <section key={section} aria-label={tx(section)}>
            <div className={styles.sectionLabel}>{tx(section)}</div>
            <div className={styles.tiles} role="listbox" aria-label={tx(section)}>
              {items.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="option"
                  aria-selected={t.id === selected}
                  className={styles.tile}
                  title={tx(t.description)}
                  onClick={() => onSelect(t.id)}
                  onDoubleClick={() => onOpen(t.id)}
                >
                  <Icon name={hasIcon(t.icon) ? t.icon : "folder"} size={32} />
                  <span>{tx(t.name)}</span>
                </button>
              ))}
            </div>
          </section>
        ))}
        {!shown.length && (
          <div className={styles.hint}>
            <T>No templates match the filter</T>
          </div>
        )}
      </div>
    </div>
  );
}

function FieldRow({
  field,
  value,
  onChange,
  sdks,
}: {
  field: Field;
  value: string;
  onChange: (value: string) => void;
  sdks: Sdk[] | null;
}) {
  const tx = useTx();
  const id = `np-field-${field.id}`;
  const hint = field.hint ? <div className={styles.fieldHint}>{tx(field.hint)}</div> : null;
  const kind = field.kind;
  if (kind.type === "checkbox")
    return (
      <PaneRow>
        <div className={styles.fieldControl}>
          <Checkbox checked={value === "true"} onChange={(c) => onChange(c ? "true" : "false")} label={field.label} />
          {hint}
        </div>
      </PaneRow>
    );
  let control;
  if (kind.type === "choice" && kind.segmented && kind.options.length <= 4)
    control = (
      <div className={styles.segmented} role="group" aria-label={tx(field.label)} id={id}>
        {kind.options.map((o) => (
          <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
            {tx(o.label)}
          </button>
        ))}
      </div>
    );
  else if (kind.type === "choice")
    control = (
      <Select
        id={id}
        className={styles.fieldSelect}
        value={value}
        options={kind.options.map((o) => ({ value: o.value, label: o.label }))}
        onChange={onChange}
        searchable={kind.options.length > 12}
        aria-label={tx(field.label)}
      />
    );
  else if (kind.type === "sdk") {
    const options: SelectOption[] = [
      { value: "", label: sdks === null ? "Detecting…" : "Automatic" },
      ...(sdks ?? [])
        .filter((s) => !kind.min || versionAtLeast(s.version ?? "", kind.min))
        .map((s) => ({
          value: kind.version ? (s.version ?? "") : (s.home ?? s.path),
          label: s.name,
          detail: s.version ?? undefined,
          verbatim: true,
        })),
    ].filter((o, i) => i === 0 || o.value);
    if (value && !options.some((o) => o.value === value)) options.push({ value, label: value, verbatim: true });
    control = (
      <Select
        id={id}
        className={styles.fieldSelect}
        value={value}
        options={options}
        onChange={onChange}
        aria-label={tx(field.label)}
      />
    );
  } else if (kind.type === "dependencies")
    control = (
      <DependencyPicker
        id={id}
        groups={kind.groups}
        chosen={value.split(",").filter(Boolean)}
        onChange={(ids) => onChange(ids.join(","))}
      />
    );
  else
    control = (
      <Input
        id={id}
        value={value}
        readOnly={kind.readonly}
        className={kind.readonly ? styles.readonly : undefined}
        placeholder={kind.placeholder ? tx(kind.placeholder) : undefined}
        invalid={!!fieldError(field, value)}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  return (
    <PaneRow label={field.label} htmlFor={id}>
      <div className={styles.fieldControl}>
        {control}
        {hint}
      </div>
    </PaneRow>
  );
}

function ProgressView({ job, standalone }: { job: Job; standalone: boolean }) {
  const txTemplate = useTxTemplate();
  const tx = useTx();
  const log = useRef<HTMLPreElement>(null);
  useEffect(() => {
    const el = log.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [job.lines.length]);
  const failed = job.error !== null;
  useEffect(() => {
    if (!standalone || failed || !isTauri()) return;
    // Closing the window stops the generator instead of leaving it running unseen.
    let disposed = false;
    let off: (() => void) | undefined;
    void getCurrentWebviewWindow()
      .onCloseRequested(() => job.cancel())
      .then((u) => (disposed ? u() : (off = u)));
    return () => {
      disposed = true;
      off?.();
    };
  }, [standalone, failed, job]);
  return (
    <div className={styles.progress}>
      <ol className={styles.steps}>
        {job.steps.map((s, i) => (
          // oxlint-disable-next-line react/no-array-index-key -- step labels can repeat; position is the identity
          <li key={i} aria-current={i === job.steps.length - 1 && !failed ? "step" : undefined}>
            {tx(s)}
          </li>
        ))}
      </ol>
      <pre ref={log} className={styles.log} aria-label={tx("Output")} tabIndex={0}>
        {job.lines.join("\n")}
      </pre>
      {failed && <div className={styles.error}>{txTemplate(job.error ?? "")}</div>}
    </div>
  );
}
