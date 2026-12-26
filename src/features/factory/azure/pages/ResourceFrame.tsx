/**
 * What every resource page of the Azure view has: the way back (System › environment › here), the
 * environment switch, a head with the state and a line about it, cards, and the states of a read
 * (reading, failed, nothing there). `useRead` reads once, again on Try Again, and with the view's
 * live reading when asked to.
 */
import clsx from "clsx";
import { useEffect, useEffectEvent, useState, type ReactNode } from "react";
import { useTx } from "@/platform/i18n";
import { isCancelled, isErrorKind } from "@/platform/ipc";
import { Button, Spinner } from "@/ui";
import { readError } from "../api";
import { EnvSwitch, envChoice } from "../parts/EnvSwitch";
import { InLink } from "../parts/InLink";
import { Mark, type AzState } from "../parts/Mark";
import { envLabel, pickEnv, refreshStatus, tabTitle, useAzure } from "../store";
import styles from "./ResourceFrame.module.css";

export interface Read<T> {
  value: T | null;
  error: string | null;
  busy: boolean;
  /** Reads it again now. */
  reload: () => void;
}

/**
 * Reads `read` for `key`, and again whenever `key` changes; with `live`, also each time the view
 * read Azure (every `refreshSeconds` while it is shown, not while paused). `null` reads nothing.
 * The last value stays while it is read again.
 */
export function useRead<T>(read: (() => Promise<T>) | null, key: string, live = false): Read<T> {
  const tick = useAzure((s) => (live ? s.overview.at : null));
  const [again, setAgain] = useState(0);
  // Which reading this render wants; it is busy until a read for it settled.
  const want = `${key}\n${tick ?? ""}\n${again}`;
  const [state, setState] = useState<{ key: string; done: string | null; value: T | null; error: string | null }>({
    key,
    done: null,
    value: null,
    error: null,
  });
  const reads = read !== null;
  const readNow = useEffectEvent(() => read?.());
  useEffect(() => {
    const running = reads ? readNow() : undefined;
    if (!running) return;
    let gone = false;
    const settle = (next: { value?: T; error?: string | null }) =>
      setState((s) => {
        const kept = s.key === key ? s : { key, done: null, value: null, error: null };
        return { ...kept, ...next, key, done: want };
      });
    running.then(
      (value) => {
        if (!gone) settle({ value, error: null });
      },
      (e: unknown) => {
        if (gone) return;
        settle(isCancelled(e) ? {} : { error: readError(e) });
        // Signed out meanwhile: the view asks to sign in again.
        if (isErrorKind(e, "permissionDenied")) void refreshStatus();
      },
    );
    return () => {
      gone = true;
    };
  }, [key, want, reads]);
  const mine = state.key === key;
  return {
    value: mine ? state.value : null,
    error: mine ? state.error : null,
    busy: reads && state.done !== want,
    reload: () => setAgain((n) => n + 1),
  };
}

/** System › Nonprod › here: the way back to the tabs. */
export function Crumbs({ env, here }: { env: string; here: string }) {
  const tx = useTx();
  const label = useAzure((s) => {
    const found = s.config?.environments.find((e) => e.name === env);
    return found ? envLabel(found) : env;
  });
  return (
    <nav aria-label={tx("Breadcrumb")} className={styles.crumbs}>
      <InLink to={{ tab: "system" }}>{tabTitle("system")}</InLink>
      <span aria-hidden="true">›</span>
      <InLink to={{ tab: "environments" }} onOpen={() => pickEnv(env)} opens={tx`Opens ${label} in Environments`}>
        {label}
      </InLink>
      <span aria-hidden="true">›</span>
      <span aria-current="page" className={styles.here}>
        {here}
      </span>
    </nav>
  );
}

/** The crumbs and, at the right, the switch between the environments the overview has. */
export function TopRow({ env, here, onEnv }: { env: string; here: string; onEnv: (env: string) => void }) {
  const envs = useAzure((s) => s.overview.value?.environments ?? null);
  return (
    <div className={styles.topRow}>
      <Crumbs env={env} here={here} />
      <span className={styles.grow} />
      {envs && envs.length > 1 && (
        <EnvSwitch
          envs={envs.map(envChoice)}
          value={env}
          compact
          onChange={(next) => {
            pickEnv(next);
            onEnv(next);
          }}
        />
      )}
    </div>
  );
}

interface HeadProps {
  state?: AzState | null;
  title: string;
  /** The resource's own name, in mono. */
  name?: string | null;
  /** One line on what the state means. */
  line?: ReactNode;
  actions?: ReactNode;
  /** Small facts under the line. */
  meta?: ReactNode;
}

export function PageHead({ state, title, name, line, actions, meta }: HeadProps) {
  return (
    <header className={styles.head}>
      <div className={styles.headRow}>
        {state && <Mark state={state} iconOnly size={16} />}
        <h1 className={styles.title}>{title}</h1>
        {name && <span className={styles.mono}>{name}</span>}
        {line && <span className={styles.line}>{line}</span>}
        <span className={styles.grow} />
        {actions && <div className={styles.actions}>{actions}</div>}
      </div>
      {meta && <div className={styles.meta}>{meta}</div>}
    </header>
  );
}

interface CardProps {
  title: string;
  /** Beside the title, muted. */
  sub?: ReactNode;
  /** At the right of the head. */
  actions?: ReactNode;
  children: ReactNode;
  foot?: ReactNode;
  className?: string;
}

/** A section of a page with its own head; it is named by its title. */
export function Card({ title, sub, actions, children, foot, className }: CardProps) {
  return (
    <section className={clsx(styles.card, className)} aria-label={title}>
      <div className={styles.cardHead}>
        <h2 className={styles.cardTitle}>{title}</h2>
        {sub && <span className={styles.sub}>{sub}</span>}
        <span className={styles.grow} />
        {actions}
      </div>
      {children}
      {foot && <div className={styles.cardFoot}>{foot}</div>}
    </section>
  );
}

/** Being read, for the first time. */
export function Reading({ children }: { children: string }) {
  return (
    <div className={styles.state} role="status">
      <Spinner size={14} />
      <span>{children}</span>
    </div>
  );
}

/** It could not be read: why, and Try Again. */
export function Failed({ error, onRetry, busy }: { error: string; onRetry: () => void; busy?: boolean }) {
  return (
    <div className={clsx(styles.state, styles.failed)} role="alert">
      <span className={styles.failedText}>{error}</span>
      <Button size="small" disabled={busy} onClick={onRetry}>
        Try Again
      </Button>
    </div>
  );
}

/** Read, and nothing there. */
export function Nothing({ children }: { children: ReactNode }) {
  return <div className={clsx(styles.state, styles.nothing)}>{children}</div>;
}

/** The three states before a value, or the value. */
export function ReadState<T>({
  read,
  reading,
  children,
}: {
  read: Read<T>;
  reading: string;
  children: (value: T) => ReactNode;
}) {
  if (read.value !== null) return <>{children(read.value)}</>;
  if (read.error) return <Failed error={read.error} onRetry={read.reload} busy={read.busy} />;
  return <Reading>{reading}</Reading>;
}

/** A small word in a box: a source, a kind. */
export function Pill({ children, tone }: { children: ReactNode; tone?: "warning" | "quiet" }) {
  return <span className={clsx(styles.pill, tone && styles[`pill-${tone}`])}>{children}</span>;
}

/** Facts as a two-column list. */
export function Facts({ rows }: { rows: readonly (readonly [string, ReactNode] | null | false)[] }) {
  return (
    <dl className={styles.facts}>
      {rows
        .filter((r): r is readonly [string, ReactNode] => !!r)
        .map(([name, value]) => (
          <div key={name} className={styles.fact}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
    </dl>
  );
}

/** The environment's own label, for a sentence. */
export function useEnvLabel(env: string): string {
  return useAzure((s) => {
    const found = s.config?.environments.find((e) => e.name === env);
    return found ? envLabel(found) : env;
  });
}

/** Whether the environment is prod: a change there says so and asks with No focused. */
export const useIsProd = (env: string): boolean =>
  useAzure((s) => s.config?.environments.find((e) => e.name === env)?.prod ?? false);
