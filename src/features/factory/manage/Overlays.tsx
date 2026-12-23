/** The dialogs of this area, over whatever is open. */
import { useEffect } from "react";
import { useFactory } from "../store";
import { AccessDialog, DelegationDialog } from "./Delegation";
import { EditDialog } from "./EditDialog";
import { LimitsPopup } from "./LimitsPopup";
import { MemoryPopup } from "./Memory";
import { useManage } from "./state";
import { CleanupDialog } from "./Usage";
import { RestoreDialog } from "./Versions";

export function ManageOverlays() {
  const { popup, restore, cleaning } = useManage();
  const factory = useFactory((s) => s.factory);
  useEffect(() => {
    useManage.setState({ overlays: true });
    return () => useManage.setState({ overlays: false });
  }, []);
  const none = factory === null;
  useEffect(() => {
    // The project was closed or changed: its dialogs go with it.
    if (none) useManage.setState({ popup: null, restore: null, cleaning: false });
  }, [none]);
  return (
    <>
      {factory && popup === "limits" && <LimitsPopup factory={factory} />}
      {factory && popup === "delegation" && <DelegationDialog factory={factory} />}
      {factory && popup === "access" && <AccessDialog factory={factory} />}
      {factory && popup === "memory" && <MemoryPopup factory={factory} />}
      {factory && restore !== null && <RestoreDialog key={restore} version={restore} factory={factory} />}
      {factory && cleaning && (
        <CleanupDialog factory={factory} onClose={() => useManage.setState({ cleaning: false })} />
      )}
      <EditDialog />
    </>
  );
}
