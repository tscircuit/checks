import type {
  AnyCircuitElement,
  SourceFirmwareCompatibilityWarning,
} from "circuit-json"
import { createFirmwareCheckContext } from "./firmware/create-firmware-check-context"
import { checkSoftwareControl } from "./firmware/check-software-control"
import { checkRequiredCapacitor } from "./firmware/check-required-capacitor"

/** Validate declared firmware requirements using electrical source connectivity.
 * No device function is guessed from a pin name, and no connection is inferred through a component.
 */
export function checkFirmwareCompatibility(
  circuitJson: AnyCircuitElement[],
): SourceFirmwareCompatibilityWarning[] {
  if (
    !circuitJson.some(
      (elm) =>
        elm.type === "source_port" &&
        (elm.is_software_control ||
          elm.firmware_control_mode !== undefined ||
          elm.controlled_power_pins?.length ||
          elm.requires_decoupling_capacitor ||
          elm.min_decoupling_capacitance !== undefined ||
          elm.max_decoupling_capacitance !== undefined),
    )
  )
    return []
  const ctx = createFirmwareCheckContext(circuitJson)
  return ctx.sourcePorts.flatMap((port) => [
    ...checkSoftwareControl(port, ctx),
    ...checkRequiredCapacitor(port, ctx),
  ])
}
