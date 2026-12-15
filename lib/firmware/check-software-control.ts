import type {
  SourceFirmwareCompatibilityWarning,
  SourcePort,
} from "circuit-json"
import { getReadableNameForSourcePort } from "../util/get-readable-names"
import {
  findLocalFirmwarePort,
  type FirmwareCheckContext,
} from "./create-firmware-check-context"
import { createFirmwareWarning } from "./create-firmware-warning"

export function checkSoftwareControl(
  sourcePort: SourcePort,
  ctx: FirmwareCheckContext,
): SourceFirmwareCompatibilityWarning[] {
  const mode = sourcePort.firmware_control_mode
  if (
    !sourcePort.is_software_control &&
    !mode &&
    !sourcePort.controlled_power_pins?.length
  )
    return []
  const pinName = getReadableNameForSourcePort(ctx.circuitJson, sourcePort)
  if (!mode)
    return [
      createFirmwareWarning({
        rule: "control_mode_unspecified",
        sourcePorts: [sourcePort],
        message: `${pinName} needs an explicit firmwareControlMode: firmware_controlled, firmware_shutdown, fixed_high, fixed_low, or external. Fixed levels prevent firmware from changing this control.`,
      }),
    ]
  const net = ctx.netByPort.get(sourcePort.source_port_id)
  const connectedPorts =
    net === undefined ? [] : (ctx.portsByNet.get(net) ?? [])
  const gpioOutputs = connectedPorts.filter(
    (port) =>
      port.source_component_id !== sourcePort.source_component_id &&
      port.is_gpio === true &&
      (port.is_output === true ||
        (port.is_bidirectional === true && port.is_input !== true)),
  )
  const tiedHigh = net !== undefined && ctx.powerNets.has(net)
  const tiedLow = net !== undefined && ctx.groundNets.has(net)
  const warnings: SourceFirmwareCompatibilityWarning[] = []
  const controlledPowerPorts: SourcePort[] = []
  for (const pin of sourcePort.controlled_power_pins ?? []) {
    const supplyPort = findLocalFirmwarePort({ sourcePort, pinName: pin }, ctx)
    if (!supplyPort || supplyPort.provides_power !== true) {
      warnings.push(
        createFirmwareWarning({
          rule: "configuration_incomplete",
          sourcePorts: [sourcePort],
          message: `${pinName} has an unresolved controlled supply pin. Each controlledPowerPins entry must identify exactly one local pin marked providesPower.`,
        }),
      )
    } else controlledPowerPorts.push(supplyPort)
  }
  const validConnection =
    mode === "fixed_high"
      ? tiedHigh && !tiedLow && !gpioOutputs.length
      : mode === "fixed_low"
        ? tiedLow && !tiedHigh && !gpioOutputs.length
        : mode === "external"
          ? !tiedHigh &&
            !tiedLow &&
            connectedPorts.some(
              (port) =>
                port.source_component_id !== sourcePort.source_component_id &&
                port.source_component_id !== undefined,
            )
          : !tiedHigh && !tiedLow && gpioOutputs.length > 0
  if (!validConnection) {
    warnings.push(
      createFirmwareWarning({
        rule: "control_connection_invalid",
        sourcePorts: [sourcePort, ...gpioOutputs],
        message: `${pinName} is configured as ${mode}, but its connections do not support that mode. ${mode === "firmware_controlled" || mode === "firmware_shutdown" ? "Connect it to a GPIO explicitly marked isGpio and isOutput/isBidirectional, without a direct power or ground tie." : mode === "external" ? "Connect an external controller or connector without a direct supply tie." : "Connect the selected supply level without shorting an output GPIO."}`,
      }),
    )
    return warnings
  }
  if (mode !== "firmware_controlled") return warnings
  for (const gpio of gpioOutputs) {
    const controllerPorts = gpio.source_component_id
      ? (ctx.portsByComponent.get(gpio.source_component_id) ?? [])
      : []
    const lostSupply = controllerPorts.find(
      (port) =>
        (port.requires_power || port.requires_voltage !== undefined) &&
        controlledPowerPorts.some((supply) => {
          const supplyNet = ctx.netByPort.get(supply.source_port_id)
          return (
            supplyNet !== undefined &&
            ctx.netByPort.get(port.source_port_id) === supplyNet
          )
        }),
    )
    if (!lostSupply) continue
    warnings.push(
      createFirmwareWarning({
        rule: "controller_power_removed",
        sourcePorts: [sourcePort, gpio, lostSupply, ...controlledPowerPorts],
        message: `${pinName} switches a supply used by its controller at ${getReadableNameForSourcePort(ctx.circuitJson, lostSupply)}. Firmware cannot restore this control after losing power. Keep the controller powered, use external control, or explicitly select firmware_shutdown for a power-off design that needs an external restart.`,
      }),
    )
  }
  return warnings
}
