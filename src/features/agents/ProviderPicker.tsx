/** The agent chooser at the start of the New Task and Sessions composers. */
import type { AgentProvider } from "@/bindings";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import { Icon, Select, tooltipAttrs } from "@/ui";
import { providerIcon } from "./model";
import { ADD_AGENT, providerOptions } from "./providerOptions";
import styles from "./ProviderPicker.module.css";

/**
 * Whether there is nothing to choose: the selected agent is the only installed one. The composer
 * then shows its icon alone, without a menu.
 */
export function onlyProvider(providers: readonly AgentProvider[], selected: string | undefined): boolean {
  const installed = providers.filter((p) => p.installed);
  return installed.length === 1 && installed[0]?.id === selected;
}

export function ProviderPicker({
  providers,
  provider,
  title,
  className,
  onChange,
}: {
  providers: readonly AgentProvider[];
  provider: AgentProvider | undefined;
  /** The agent's name and version, shown in the tooltip. */
  title: string;
  className?: string;
  onChange: (id: string) => void;
}) {
  const tx = useTx();
  if (provider && onlyProvider(providers, provider.id)) {
    return (
      <span className={styles.only} {...tooltipAttrs(title, undefined, true)}>
        <Icon name={providerIcon(provider.id, provider.base)} size={14} label={title} />
      </span>
    );
  }
  return (
    <span className={className} {...tooltipAttrs(title, undefined, true)}>
      <Select
        variant="ghost"
        aria-label="Agent"
        value={provider?.id ?? null}
        options={providerOptions(providers, tx, providerIcon)}
        renderValue={(o) => (o?.icon ? <Icon name={o.icon} size={14} /> : tx("Agent"))}
        onChange={(id) => (id === ADD_AGENT ? void executeAction("agents.addAgent") : onChange(id))}
      />
    </span>
  );
}
