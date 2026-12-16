/** Sign-In Profiles: who requests are sent as, and how each one signs in. */
import { useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { tx } from "@/platform/i18n";
import type { HttpProfileState } from "@/platform/ipc";
import { Dialog, Button, EmptyState, Icon, IconButton, Input, Select, Spinner, T } from "@/ui";
import { confirm } from "@/workbench/messages";
import { routeName } from "../cover";
import { useApiDialog } from "../open";
import { operationOf } from "../openapi";
import { entries, useApi, webConfig } from "../project";
import {
  newProfile,
  readForms,
  saveForms,
  signInFields,
  testSignIn,
  tokenPath,
  validFor,
  type ProfileForm,
} from "../profiles";
import { isSecretColumn } from "../rows";
import { answers, startApi } from "../send";
import styles from "./Tabs.module.css";

const NONE = "";

function unusedName(forms: readonly ProfileForm[], base: string): string {
  let name = base;
  for (let n = 2; forms.some((f) => f.name === name); n++) name = `${base} ${n}`;
  return name;
}

function Body({ first, onClose }: { first: string | null; onClose: () => void }) {
  const [forms, setForms] = useState<ProfileForm[] | null>(null);
  const [at, setAt] = useState(0);
  const [busy, setBusy] = useState<"test" | "save" | null>(null);
  const [test, setTest] = useState<{ ok: boolean; text: string; stopped?: boolean } | null>(null);
  const [shown, setShown] = useState(false);
  const states = useApi((s) => s.profiles);
  const doc = useApi((s) => s.openapi);
  const all = useMemo(() => entries(), []);
  useEffect(() => {
    void readForms()
      .then((list) => {
        setForms(list.length ? list : [newProfile(tx("Member"))]);
        setAt(
          Math.max(
            0,
            list.findIndex((f) => f.name === first),
          ),
        );
      })
      .catch((e: unknown) => {
        setForms([]);
        setTest({ ok: false, text: e instanceof Error ? e.message : String(e) });
      });
  }, [first]);
  const form = forms?.[at] ?? null;
  const change = (by: Partial<ProfileForm>) => {
    setTest(null);
    setForms((list) => list!.map((f, i) => (i === at ? { ...f, ...by } : f)));
  };
  const add = (f: ProfileForm) => {
    setForms((list) => [...list!, f]);
    setAt(forms!.length);
    setTest(null);
  };
  const names = forms?.map((f) => f.name.trim()) ?? [];
  const problem = names.some((n) => !n)
    ? tx("Every profile needs a name.")
    : new Set(names).size < names.length
      ? tx("Two profiles have the same name.")
      : names.includes("none")
        ? tx("“none” means signed out. Choose another name.")
        : null;
  const save = async () => {
    if (!forms || problem) return false;
    setBusy("save");
    try {
      await saveForms(forms);
      setForms((list) => list!.map((f) => ({ ...f, was: f.name.trim() })));
      return true;
    } catch (e) {
      setTest({ ok: false, text: e instanceof Error ? e.message : String(e) });
      return false;
    } finally {
      setBusy(null);
    }
  };
  // Signing in reads the saved files, so a test saves first.
  const runTest = async (start = false) => {
    if (!form || !(await save())) return;
    setBusy("test");
    setTest(null);
    try {
      const { address } = useApi.getState();
      if (start) await startApi();
      else if (webConfig() && address && !(await answers(address))) {
        setTest({ ok: false, text: tx`${webConfig()!.name} isn't running.`, stopped: true });
        return;
      }
      const state = await testSignIn(form.name.trim());
      setTest({ ok: true, text: validFor(state) });
    } catch (e) {
      setTest({ ok: false, text: e instanceof Error ? e.message : String((e as { message?: string }).message ?? e) });
    } finally {
      setBusy(null);
    }
  };
  const posts = all.filter((e) => e.method === "POST" || operationOf(doc, e.method, e.url)?.raw.requestBody);
  const options = posts.map((e) => ({ value: routeName(e), label: routeName(e), verbatim: true }));
  const stateOf = (f: ProfileForm): HttpProfileState | undefined => states.find((s) => s.name === f.was);
  return (
    <Dialog
      open
      onClose={onClose}
      title={tx("Sign-In Profiles")}
      width={640}
      minHeight={460}
      buttons={[
        { label: "Cancel", role: "cancel" },
        {
          label: "OK",
          role: "default",
          disabled: !!problem || !!busy || !forms,
          title: problem ?? undefined,
          onClick: () => void save().then((ok) => ok && onClose()),
        },
      ]}
      footerStart={problem && <span className={styles.bad}>{problem}</span>}
    >
      <div className={styles.profiles}>
        <div className={styles.profileList}>
          <div className={styles.profileRows} role="listbox" aria-label={tx("Sign-In Profiles")}>
            {forms?.map((f, i) => {
              const state = stateOf(f);
              return (
                <button
                  key={f.was ?? `new${i}`}
                  type="button"
                  role="option"
                  aria-selected={i === at}
                  className={clsx(styles.step, i === at && styles.stepOn)}
                  onClick={() => {
                    setAt(i);
                    setTest(null);
                    setShown(false);
                  }}
                >
                  <Icon name="api-person" size={16} className={styles.mark} />
                  <span className={styles.lineText} title={f.name}>
                    {f.name || tx("Unnamed")}
                  </span>
                  <span className={clsx(styles.partFrom, state?.error && styles.bad)}>
                    {state?.error ? tx("refused") : state?.signedIn ? tx("active") : tx("not used yet")}
                  </span>
                </button>
              );
            })}
          </div>
          <div className={styles.profileTools}>
            <IconButton
              icon="plus"
              size="small"
              title="Add Profile"
              disabled={!forms}
              onClick={() => add(newProfile(unusedName(forms!, tx("New profile"))))}
            />
            <IconButton
              icon="minus"
              size="small"
              title="Remove Profile"
              disabled={!form}
              onClick={() =>
                void (async () => {
                  if (
                    form!.was &&
                    !(await confirm({
                      title: "Remove Profile",
                      message: tx`Remove “${form!.name}”? Requests sent as it will be sent as the default profile.`,
                      ok: "Remove",
                    }))
                  )
                    return;
                  setForms((list) => list!.filter((_, i) => i !== at));
                  setAt(Math.max(0, at - 1));
                })()
              }
            />
            <IconButton
              icon="copy"
              size="small"
              title="Duplicate Profile"
              disabled={!form}
              onClick={() =>
                add({
                  ...form!,
                  was: null,
                  name: unusedName(forms!, tx`${form!.name} copy`),
                  fields: Object.fromEntries(Object.keys(form!.fields).map((k) => [k, ""])),
                })
              }
            />
          </div>
        </div>
        {!forms ? (
          <div className={styles.profileForm}>
            <Spinner size={14} />
          </div>
        ) : !form ? (
          <EmptyState icon="api-person" title={test?.text ?? "No profiles"} />
        ) : (
          <div className={styles.profileForm}>
            <label htmlFor="api-profile-name">
              <T>Name</T>
            </label>
            <Input id="api-profile-name" value={form.name} onChange={(e) => change({ name: e.target.value })} />
            <span className={styles.profileGroup}>
              <T>Sign in</T>
            </span>
            <span>
              <T>Request</T>
            </span>
            <Select
              aria-label="Sign-in request"
              value={form.signIn ?? NONE}
              options={[...options, { value: NONE, label: "None, send a fixed value" }]}
              onChange={(v) => {
                const e = all.find((x) => routeName(x) === v);
                const fields = e ? Object.fromEntries(signInFields(e, doc).map((f) => [f, form.fields[f] ?? ""])) : {};
                change({
                  signIn: v || null,
                  fields,
                  ...(e ? { token: tokenPath(doc, e, /^(?:access_?)?token$|^jwt$/i) ?? form.token } : {}),
                });
              }}
            />
            {Object.entries(form.fields).map(([field, value]) => {
              const secret = isSecretColumn(field);
              return (
                <div key={field} style={{ display: "contents" }}>
                  <label htmlFor={`api-profile-${field}`} className={styles.mono}>
                    {field}
                  </label>
                  <span className={styles.secret}>
                    <Input
                      id={`api-profile-${field}`}
                      mono
                      type={secret && !shown ? "password" : "text"}
                      autoComplete="off"
                      value={value}
                      onChange={(e) => change({ fields: { ...form.fields, [field]: e.target.value } })}
                    />
                    {secret && (
                      <IconButton
                        icon={shown ? "eye" : "lock"}
                        size="small"
                        title={shown ? "Hide" : "Show"}
                        onClick={() => setShown(!shown)}
                      />
                    )}
                  </span>
                </div>
              );
            })}
            <span className={styles.profileGroup}>
              <T>Token</T>
            </span>
            {form.signIn ? (
              <>
                <label htmlFor="api-profile-token">
                  <T>Read from</T>
                </label>
                <Input
                  id="api-profile-token"
                  mono
                  value={form.token}
                  onChange={(e) => change({ token: e.target.value })}
                />
              </>
            ) : (
              <>
                <label htmlFor="api-profile-value">
                  <T>Value</T>
                </label>
                <Input
                  id="api-profile-value"
                  mono
                  type="password"
                  autoComplete="off"
                  value={form.value}
                  onChange={(e) => change({ value: e.target.value })}
                />
              </>
            )}
            <label htmlFor="api-profile-send">
              <T>Send as</T>
            </label>
            <Input
              id="api-profile-send"
              mono
              value={form.sendAs}
              onChange={(e) => change({ sendAs: e.target.value })}
            />
            {form.signIn && (
              <>
                <span>
                  <T>Refresh with</T>
                </span>
                <Select
                  aria-label="Refresh request"
                  value={form.refresh ?? NONE}
                  options={[...options, { value: NONE, label: "None, sign in again" }]}
                  onChange={(v) => change({ refresh: v || null })}
                />
                <div className={styles.profileTest}>
                  <Button icon="run" disabled={!!busy || !!problem} onClick={() => void runTest()}>
                    Test Sign-In
                  </Button>
                  {busy === "test" && <Spinner size={14} />}
                  {test && (
                    <>
                      <Icon name={test.ok ? "check" : "error"} size={16} className={test.ok ? styles.ok : styles.bad} />
                      <span role="status">{test.text}</span>
                      {test.stopped && (
                        <Button size="small" onClick={() => void runTest(true)}>
                          Start and Test
                        </Button>
                      )}
                    </>
                  )}
                </div>
              </>
            )}
            <p className={styles.profileNote}>
              <T>
                Passwords are saved in http-client.private.env.json, which Git ignores. The rest is shared with the
                project.
              </T>
            </p>
          </div>
        )}
      </div>
    </Dialog>
  );
}

export function ProfilesDialog() {
  const open = useApiDialog((s) => s.profiles);
  if (open === false) return null;
  return (
    <Body first={typeof open === "string" ? open : null} onClose={() => useApiDialog.setState({ profiles: false })} />
  );
}
