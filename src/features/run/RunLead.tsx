import { AndroidVariantChooser } from "./AndroidVariantChooser";
import { CMakeProfileChooser } from "./CMakeProfileChooser";
import { DeviceChooser } from "./DeviceChooser";
import { FlutterDeviceChooser } from "./FlutterDeviceChooser";
import { IosSimulatorChooser } from "./IosSimulatorChooser";
import { RunningItem } from "./RunningItem";
import { useRun } from "./store";
import { useShownConfigId } from "./top";

/**
 * What stands before Build and Run in the title bar: what the shown configuration runs on, and what else
 * runs. Outside the run control, so its coming and going never moves Run, Debug or Stop.
 */
export function RunLead() {
  const shownId = useShownConfigId();
  const shown = useRun((s) => s.configs.find((c) => c.id === shownId));
  return (
    <>
      <CMakeProfileChooser />
      <AndroidVariantChooser />
      <FlutterDeviceChooser />
      <IosSimulatorChooser />
      <DeviceChooser config={shown} />
      <RunningItem />
    </>
  );
}
