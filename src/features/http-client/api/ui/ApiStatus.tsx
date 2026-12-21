/**
 * Status bar: the project's API says nothing while its flows pass. It speaks when flows fail, in
 * the danger colour, or when proposed flows wait for review; a click shows its endpoints and flows.
 */
import { executeAction } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { BarButton, Icon } from "@/ui";
import { useEndpoints } from "../../endpointsWindow/store";
import { useApi } from "../project";
import { useProposals, toReview } from "../proposals";
import { lastResult, useRuns } from "../runs";
import styles from "./ApiStatus.module.css";

export function ApiStatus() {
  const endpoints = useEndpoints((s) => s.endpoints.length);
  const flows = useApi((s) => s.flows);
  const results = useRuns((s) => s.flows);
  const review = useProposals((s) => toReview(s.list).length);
  if (!endpoints && !flows.length) return null;
  const failing = flows.filter((f) => lastResult(results, f)?.passed === false).length;
  if (!failing && !review) return null;
  const label = failing
    ? failing === 1
      ? tx("1 flow fails")
      : tx`${failing} flows fail`
    : review === 1
      ? tx("1 flow to review")
      : tx`${review} flows to review`;
  const tooltip = failing
    ? tx`API testing: ${failing} of ${flows.length} flows fail`
    : tx`API testing: ${review} to review`;
  return (
    <BarButton
      className={failing ? styles.failing : undefined}
      tooltip={tooltip}
      onClick={() => void executeAction("http.status")}
    >
      <Icon name={failing ? "error" : "api-flow"} size={14} />
      {label}
    </BarButton>
  );
}
