import {
  source_firmware_compatibility_error,
  type FirmwareCompatibilityRule,
  type SourcePort,
} from "circuit-json"

export function createFirmwareError({
  rule,
  message,
  sourcePorts,
}: {
  rule: FirmwareCompatibilityRule
  message: string
  sourcePorts: SourcePort[]
}) {
  return source_firmware_compatibility_error.parse({
    type: "source_firmware_compatibility_error",
    rule,
    message,
    source_component_ids: [
      ...new Set(
        sourcePorts.flatMap((port) =>
          port.source_component_id ? [port.source_component_id] : [],
        ),
      ),
    ],
    source_port_ids: [
      ...new Set(sourcePorts.map((port) => port.source_port_id)),
    ],
  })
}
