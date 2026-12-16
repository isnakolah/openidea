/** Status bar: the project's API at a glance; a click shows its endpoints and flows. */
import { executeAction } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { BarButton, Icon, T } from "@/ui";
import { useEndpoints } from "../../endpointsWindow/store";
import { useApi } from "../project";
import { useProposals, toReview } from "../proposals";
import { lastResult, useRuns } from "../runs";

export function ApiStatus() {
  const endpoints = useEndpoints((s) => s.endpoints.length);
  const flows = useApi((s) => s.flows);
  const results = useRuns((s) => s.flows);
  const review = useProposals((s) => toReview(s.list).length);
  if (!endpoints && !flows.length) return null;
  const failing = flows.filter((f) => lastResult(results, f)?.passed === false).length;
  const passing = flows.filter((f) => lastResult(results, f)?.passed).length;
  const tooltip = review
    ? tx`API testing: ${review} to review`
    : flows.length
      ? failing
        ? tx`API testing: ${failing} of ${flows.length} flows fail`
        : tx`API testing: ${passing} of ${flows.length} flows pass`
      : tx`API testing: ${endpoints} endpoints, no flows yet`;
  return (
    <BarButton tooltip={tooltip} onClick={() => void executeAction("http.status")}>
      <Icon name={failing ? "warning" : "api-flow"} size={14} />
      <T>API testing</T>
    </BarButton>
  );
}
