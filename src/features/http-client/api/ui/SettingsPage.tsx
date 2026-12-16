/** Settings › Tools › API Flows: the project's rule for keeping flows up to date. */
import { useEffect, useId } from "react";
import { tx } from "@/platform/i18n";
import { Button, Input, T } from "@/ui";
import { failed } from "../create";
import { loadApi, saveSetup, useApi } from "../project";
import { agentRule, personRule, type AgentRule, type PersonRule } from "../setup";
import { useStateFor } from "./Parts";
import styles from "./Upkeep.module.css";

function Choices<V extends string>({
  title,
  value,
  options,
  onChange,
}: {
  title: string;
  value: V;
  options: readonly (readonly [V, string])[];
  onChange: (v: V) => void;
}) {
  const name = useId();
  return (
    <fieldset className={styles.choices}>
      <legend>
        <T>{title}</T>
      </legend>
      {options.map(([v, label]) => (
        <label key={v} className={styles.choice}>
          <input type="radio" name={name} checked={v === value} onChange={() => onChange(v)} />
          <T>{label}</T>
        </label>
      ))}
    </fieldset>
  );
}

function Folder({
  label,
  value,
  placeholder,
  onSave,
}: {
  label: string;
  value: string;
  placeholder: string;
  onSave: (v: string) => void;
}) {
  const id = useId();
  const [text, setText] = useStateFor(value, value);
  const save = () => text.trim() !== value && onSave(text.trim());
  return (
    <div className={styles.folder}>
      <label htmlFor={id}>
        <T>{label}</T>
      </label>
      <Input
        id={id}
        mono
        value={text}
        placeholder={placeholder}
        onChange={(e) => setText(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => e.key === "Enter" && save()}
      />
    </div>
  );
}

const AGENTS: readonly (readonly [AgentRule, string])[] = [
  ["test", "Require a flow and a passing test"],
  ["flow", "Require a flow only"],
  ["remind", "Remind only"],
];
const PEOPLE: readonly (readonly [PersonRule, string])[] = [
  ["commit", "Remind me at commit"],
  ["editor", "Mark it in the editor only"],
  ["off", "Do nothing"],
];

export function FlowSettingsPage() {
  const { setup, root, loaded } = useApi();
  useEffect(() => {
    if (!loaded) void loadApi();
  }, [loaded]);
  const save = (change: Parameters<typeof saveSetup>[0]) => void saveSetup(change).catch(failed("API Flows"));
  if (!root)
    return (
      <p className={styles.lead}>
        <T>Open a project to change its rule.</T>
      </p>
    );
  return (
    <div className={styles.page}>
      <p className={styles.lead}>
        <T>Saved with the project in http/api.json, so the team shares it. Changes apply at once.</T>
      </p>
      <Choices
        title="When an agent changes an endpoint"
        value={agentRule(setup)}
        options={AGENTS}
        onChange={(agents) => save({ upkeep: { ...setup?.upkeep, agents } })}
      />
      <Choices
        title="When I change an endpoint"
        value={personRule(setup)}
        options={PEOPLE}
        onChange={(people) => save({ upkeep: { ...setup?.upkeep, people } })}
      />
      <fieldset className={styles.choices}>
        <legend>
          <T>Save flows in</T>
        </legend>
        <Folder
          label="Flows"
          value={setup?.flows ?? ""}
          placeholder="flows"
          onSave={(flows) => save({ flows: flows || undefined })}
        />
        <Folder
          label="Tests"
          value={setup?.tests?.folder ?? ""}
          placeholder={tx("beside the example test")}
          onSave={(folder) => save({ tests: { ...setup?.tests, folder: folder || undefined } })}
        />
        <p className={styles.lead}>
          <T>Folders are relative to http/api.json.</T>
        </p>
      </fieldset>
      {(setup?.withoutFlow?.length ?? 0) > 0 && (
        <fieldset className={styles.choices}>
          <legend>
            <T>Endpoints that need no flow</T>
          </legend>
          {setup!.withoutFlow!.map((r) => (
            <div key={r} className={styles.folder}>
              <code>{r}</code>
              <Button size="small" onClick={() => save({ withoutFlow: setup!.withoutFlow!.filter((x) => x !== r) })}>
                Needs a Flow
              </Button>
            </div>
          ))}
        </fieldset>
      )}
    </div>
  );
}
