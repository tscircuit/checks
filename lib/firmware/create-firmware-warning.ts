import {
  source_firmware_compatibility_warning,
  type FirmwareCompatibilityRule,
  type SourcePort,
} from "circuit-json"

export function createFirmwareWarning({
  rule,
  message,
  sourcePorts,
}: {
  rule: FirmwareCompatibilityRule
  message: string
  sourcePorts: SourcePort[]
}) {
  return source_firmware_compatibility_warning.parse({
    type: "source_firmware_compatibility_warning",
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
