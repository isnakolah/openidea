/** "Where should the factory live?": this computer or a server, for a project that is set up. */
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { create } from "zustand";
import { tx, useTx } from "@/platform/i18n";
import type { FactoryHost } from "@/platform/ipc";
import { Dialog, Icon, Radio, Select, Spinner, T } from "@/ui";
import { factoryClient } from "../client";
import { when } from "../shared/format";
import { worded } from "../shared/hostWords";
import { Tag } from "../shared/ui";
import { LinkButton } from "./parts";
import { startSetup, useSetup } from "./store";
import styles from "./setup.module.css";

export const useHostChoice = create<{ open: boolean }>(() => ({ open: false }));
const close = () => useHostChoice.setState({ open: false });

export function HostChoiceOverlay() {
  const open = useHostChoice((s) => s.open);
  const setup = useSetup((s) => s.setup);
  return open && setup ? <HostChoice current={setup.host} /> : null;
}

function Fact({ icon, children }: { icon: string; children: ReactNode }) {
  return (
    <div className={styles.line}>
      <Icon name={icon} size={14} />
      <span>{children}</span>
    </div>
  );
}

function HostChoice({ current }: { current: FactoryHost }) {
  const tx = useTx();
  const { setup, busy, error } = useSetup();
  const [hosts, setHosts] = useState<FactoryHost[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [kind, setKind] = useState(current.kind);
  const [name, setName] = useState(current.kind === "server" ? current.name : "");
  const look = useCallback(() => {
    factoryClient()
      .hosts()
      .then(setHosts, (e: unknown) => {
        setHosts([]);
        setProblem(worded(e instanceof Error ? e.message : String(e)));
      });
  }, []);
  useEffect(look, [look]);
  const check = () => {
    setHosts(null);
    setProblem(null);
    look();
  };

  const servers = (hosts ?? []).filter((h) => h.kind === "server");
  const server = servers.find((h) => h.name === name) ?? servers[0];
  const here = hosts?.find((h) => h.kind === "thisComputer") ?? (current.kind === "thisComputer" ? current : null);
  const chosen = kind === "server" ? server : here;
  const same = chosen?.kind === current.kind && chosen.name === current.name;
  const choose = async () => {
    if (!setup || !chosen) return;
    if (same) return close();
    const moved = await startSetup({
      idea: setup.idea,
      kind: setup.kind.id,
      sources: setup.sources.filter((s) => s.state !== "skipped" && s.state !== "notSignedIn").map((s) => s.id),
      host: chosen.kind === "server" ? chosen.name : null,
    });
    if (moved) close();
  };
  const failed = error ?? problem;
  return (
    <Dialog
      open
      title="Where should the factory live?"
      width={760}
      onClose={close}
      buttons={[
        { label: "Cancel", role: "cancel" },
        {
          label: chosen?.kind === "server" ? tx`Use ${chosen.name}` : tx("Use this computer"),
          role: "default",
          autoFocus: true,
          disabled: busy || !chosen || (kind === "server" && !chosen.connected),
          onClick: () => void choose(),
        },
      ]}
      footerStart={
        failed ? (
          <span className={styles.error} role="alert">
            {failed}
          </span>
        ) : undefined
      }
    >
      <div className={styles.where}>
        <p className={styles.lead}>
          <T>The factory has one home. You choose it once for this project.</T>
        </p>
        <div className={styles.homes} role="radiogroup" aria-label={tx("Where should the factory live?")}>
          <section className={styles.home} data-on={kind === "server" || undefined}>
            <header>
              <Radio
                name="factory-home"
                checked={kind === "server"}
                disabled={hosts !== null && !servers.some((h) => h.connected)}
                onChange={() => setKind("server")}
                label="A server"
              />
              <span className={styles.grow} />
              {servers.some((h) => h.enforcesLimits) && <Tag tone="accent">{tx("Suggested")}</Tag>}
            </header>
            <Fact icon="clock">
              <T>Keeps working when the IDE is closed and this computer sleeps.</T>
            </Fact>
            <Fact icon="lock">
              {server?.enforcesLimits ? (
                <T>Linux enforces the processor and memory limits. A worker cannot go past them.</T>
              ) : (
                <T>Use is measured, and new starts wait at a limit. A worker that runs can go past it.</T>
              )}
            </Fact>
            <Fact icon="remote">
              <T>This computer and a command line both connect to it over SSH.</T>
            </Fact>
            <footer>
              {hosts === null ? (
                <span className={styles.status}>
                  <Spinner size={14} />
                  <T>Checking the servers</T>
                </span>
              ) : server ? (
                <>
                  <span className={styles.muted}>
                    <T>Server</T>
                  </span>
                  <Select
                    aria-label="Server"
                    value={server.name}
                    options={servers.map((h) => ({ value: h.name, label: h.name, detail: "SSH", icon: "remote" }))}
                    onChange={(v) => {
                      setName(v);
                      setKind("server");
                    }}
                  />
                  <HostStatus host={server} />
                </>
              ) : (
                <span className={styles.muted}>
                  <T>No SSH hosts are set up. Add one in Settings, Tools, SSH Configurations.</T>
                </span>
              )}
              <span>
                <LinkButton onClick={check}>{tx("Check Again")}</LinkButton>
              </span>
            </footer>
          </section>
          <section className={styles.home} data-on={kind === "thisComputer" || undefined}>
            <header>
              <Radio
                name="factory-home"
                checked={kind === "thisComputer"}
                onChange={() => setKind("thisComputer")}
                label="This computer"
              />
            </header>
            <Fact icon="clock">
              <T>Works only while this computer is awake. You can still close the IDE.</T>
            </Fact>
            <Fact icon="counters">
              {here?.enforcesLimits ? (
                <T>The processor and memory limits are enforced here.</T>
              ) : (
                <T>
                  At a limit, new starts wait in line. A worker that already runs is not stopped, so it can go past it.
                </T>
              )}
            </Fact>
            {here?.note && <Fact icon="info">{worded(here.note)}</Fact>}
            <Fact icon={current.uncontained ? "warning" : "lock"}>
              {current.uncontained ? (
                worded(current.uncontained)
              ) : (
                <T>Members write only in their own workspace. The system holds them to it.</T>
              )}
            </Fact>
          </section>
        </div>
        <div className={styles.box}>
          <Fact icon="archive">
            <b className={styles.strong}>
              <T>Kept in the home:</T>
            </b>{" "}
            <T>
              the task record, conversations, proof and skills. The IDE and the command line keep a copy for reading,
              marked with its time.
            </T>
          </Fact>
          {kind === "server" && server && (
            <Fact icon="info">
              {tx`The factory works on its own clone on ${server.name}. Your files on this computer stay where they are.`}
            </Fact>
          )}
        </div>
      </div>
    </Dialog>
  );
}

function HostStatus({ host }: { host: FactoryHost }) {
  return (
    <div className={styles.line} role="status">
      <Icon
        name={host.connected ? "check" : "warning"}
        size={14}
        className={host.connected ? styles.ok : styles.warn}
      />
      <span>
        {host.connected ? tx("Connected.") : tx("Not connected.")} {host.note && worded(host.note)}
        <br />
        <span className={styles.tiny}>{tx`Checked ${when(host.asOfMs)}`}</span>
      </span>
    </div>
  );
}
