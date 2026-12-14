import type { SourceFirmwareCompatibilityError, SourcePort } from "circuit-json"
import { getReadableNameForSourcePort } from "../util/get-readable-names"
import {
  findLocalFirmwarePort,
  type FirmwareCheckContext,
} from "./create-firmware-check-context"
import { createFirmwareError } from "./create-firmware-error"

export function checkRequiredCapacitor(
  sourcePort: SourcePort,
  ctx: FirmwareCheckContext,
): SourceFirmwareCompatibilityError[] {
  if (
    !sourcePort.requires_decoupling_capacitor &&
    sourcePort.min_decoupling_capacitance === undefined &&
    sourcePort.max_decoupling_capacitance === undefined
  )
    return []
  const pinName = getReadableNameForSourcePort(ctx.circuitJson, sourcePort)
  const localPorts = sourcePort.source_component_id
    ? (ctx.portsByComponent.get(sourcePort.source_component_id) ?? [])
    : []
  const explicitReturn =
    sourcePort.decoupling_ground_pin === undefined
      ? undefined
      : findLocalFirmwarePort(
          { sourcePort, pinName: sourcePort.decoupling_ground_pin },
          ctx,
        )
  const returnPorts =
    sourcePort.decoupling_ground_pin !== undefined
      ? explicitReturn
        ? [explicitReturn]
        : []
      : localPorts.filter(
          (port) => port.provides_ground || port.requires_ground,
        )
  const returnNets = new Set(
    returnPorts.flatMap((port) => {
      const net = ctx.netByPort.get(port.source_port_id)
      return net === undefined ? [] : [net]
    }),
  )
  const net = ctx.netByPort.get(sourcePort.source_port_id)
  const minimum = sourcePort.min_decoupling_capacitance
  const maximum = sourcePort.max_decoupling_capacitance
  if (
    !returnPorts.length ||
    (minimum !== undefined && maximum !== undefined && minimum > maximum)
  )
    return [
      createFirmwareError({
        rule: "configuration_incomplete",
        sourcePorts: [sourcePort],
        message: `${pinName} has an incomplete capacitor requirement. Declare a unique local decouplingGroundPin or mark a local ground pin, and keep minimum capacitance at or below maximum capacitance.`,
      }),
    ]
  // Count only populated, positive capacitors actually spanning the requested nets.
  // Parallel capacitors contribute their total nominal capacitance once each.
  const capacitors =
    net === undefined || returnNets.has(net)
      ? []
      : (ctx.capacitorNets.get(net) ?? []).filter((capacitor) => {
          if (
            !Number.isFinite(capacitor.capacitance) ||
            capacitor.capacitance <= 0
          )
            return false
          const ports =
            ctx.portsByComponent.get(capacitor.source_component_id) ?? []
          return (
            ports.length === 2 &&
            ports.some((port) =>
              returnNets.has(ctx.netByPort.get(port.source_port_id) ?? ""),
            )
          )
        })
  if (!capacitors.length)
    return [
      createFirmwareError({
        rule: "required_capacitor_missing",
        sourcePorts: [sourcePort, ...returnPorts],
        message: `${pinName} requires a populated capacitor to its declared reference return for the selected firmware/peripheral mode. Add the capacitor and connect both terminals to the required pins.`,
      }),
    ]
  const totalCapacitance = capacitors.reduce(
    (sum, capacitor) => sum + capacitor.capacitance,
    0,
  )
  // Account for floating-point unit conversion only; component tolerances belong in the declared bounds.
  const outsideMinimum =
    minimum !== undefined && totalCapacitance < minimum * (1 - 1e-9)
  const outsideMaximum =
    maximum !== undefined && totalCapacitance > maximum * (1 + 1e-9)
  if (!outsideMinimum && !outsideMaximum) return []
  return [
    createFirmwareError({
      rule: "decoupling_capacitance_out_of_range",
      sourcePorts: [
        sourcePort,
        ...returnPorts,
        ...capacitors.flatMap(
          (capacitor) =>
            ctx.portsByComponent.get(capacitor.source_component_id) ?? [],
        ),
      ],
      message: `${pinName} has ${totalCapacitance} F of connected nominal capacitance; the declared requirement is ${minimum ?? 0} to ${maximum ?? "unbounded"} F. Adjust the populated capacitors to the documented range.`,
    }),
  ]
}
