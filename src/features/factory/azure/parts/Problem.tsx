/**
 * A read that failed, said plainly with the way out: Connect VPN when the resource answers only
 * from the company network, Activate in PIM… when the sign-in lacks a role, Sign In to Azure…
 * when the sign-in ended. Azure's own words stay one click away.
 */
import { useEffect, useState } from "react";
import { useTx } from "@/platform/i18n";
import type { AzVpn } from "@/platform/ipc";
import { Button, Icon } from "@/ui";
import { azure, readError } from "../api";
import { openPimGroups } from "../ops/pimGroupsFocus";
import { azLogin } from "../plans";
import { useAzure } from "../store";
import { askFirst } from "./Confirm";
import styles from "./parts.module.css";
import { problemKind, resourceOf } from "./problemKind";

/** How often the VPN is looked at while it connects. */
const VPN_POLL_MS = 3_000;

export function Problem({ error, onRetry, busy }: { error: string; onRetry: () => void; busy?: boolean }) {
  const tx = useTx();
  const tenant = useAzure((s) => s.config?.tenant ?? null);
  // The environment of the page the problem is on, whose PIM groups to show.
  const env = useAzure((s) => ("env" in s.route ? s.route.env : null));
  const kind = problemKind(error);
  const resource = resourceOf(error);
  const [open, setOpen] = useState(false);
  const title =
    kind === "network"
      ? tx("Only reachable from the company network")
      : kind === "role"
        ? tx("Your sign-in has no role for this")
        : kind === "signIn"
          ? tx("The Azure sign-in has ended")
          : kind === "busy"
            ? tx("Azure asks to wait a moment")
            : tx("Could not be read");
  const line =
    kind === "network"
      ? resource
        ? tx`${resource} refuses calls from this address. Connect the VPN, then try again.`
        : tx("This resource refuses calls from this address. Connect the VPN, then try again.")
      : kind === "role"
        ? tx("A PIM group usually grants the role. Activate it, then sign in to Azure again.")
        : kind === "signIn"
          ? tx("Sign in again with the Azure CLI; the view reads again by itself.")
          : kind === "busy"
            ? tx("Too many requests at once. Try again in a few seconds.")
            : error;
  return (
    <div className={styles.problem} role="alert">
      <Icon name={kind === "role" ? "lock" : "warning"} size={14} className={styles.problemIcon} />
      <div className={styles.problemBody}>
        <b className={styles.problemTitle}>{title}</b>
        <span className={styles.problemLine}>{line}</span>
        {kind !== "other" && open && <code className={styles.problemDetail}>{error}</code>}
      </div>
      <div className={styles.problemActions}>
        {kind === "network" && <VpnButton onConnected={onRetry} />}
        {kind === "role" && (
          <Button size="small" icon="unlock" onClick={() => openPimGroups(env)}>
            Activate in PIM…
          </Button>
        )}
        {kind === "signIn" && (
          <Button size="small" onClick={() => void askFirst(azLogin(tenant))}>
            Sign In to Azure…
          </Button>
        )}
        <Button size="small" disabled={busy} onClick={onRetry}>
          Try Again
        </Button>
        {kind !== "other" && (
          <Button size="small" variant="ghost" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? "Hide Details" : "Details"}
          </Button>
        )}
      </div>
    </div>
  );
}

/** Connect VPN for the system's first VPN connection, or that it is connected. */
function VpnButton({ onConnected }: { onConnected: () => void }) {
  const tx = useTx();
  const [vpn, setVpn] = useState<AzVpn | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const look = () =>
      azure.vpns().then(
        (all) => {
          if (!live) return;
          const first = all.find((v) => v.connected) ?? all[0] ?? null;
          setVpn(first);
          if (waiting && first?.connected) {
            setWaiting(false);
            onConnected();
          }
        },
        () => live && setVpn(null),
      );
    void look();
    const timer = waiting ? setInterval(() => void look(), VPN_POLL_MS) : undefined;
    return () => {
      live = false;
      if (timer) clearInterval(timer);
    };
  }, [waiting, onConnected]);
  if (!vpn) return null;
  if (vpn.connected)
    return (
      <span className={styles.problemNote} title={vpn.name}>
        {tx("VPN connected")}
      </span>
    );
  const connect = () => {
    setFailed(null);
    setWaiting(true);
    azure.vpnConnect(vpn.id).catch((e: unknown) => {
      setWaiting(false);
      setFailed(readError(e));
    });
  };
  return (
    <>
      <Button size="small" disabled={waiting} onClick={connect} title={vpn.name}>
        {waiting ? "Connecting…" : "Connect VPN"}
      </Button>
      {failed && <span className={styles.problemNote}>{failed}</span>}
    </>
  );
}
