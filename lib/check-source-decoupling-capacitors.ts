import {
  getUnpopulatedSourceComponentIds,
  type SourceComponentId,
} from "@tscircuit/circuit-json-util"
import {
  source_firmware_compatibility_warning,
  type AnyCircuitElement,
  type SourceFirmwareCompatibilityWarning,
  type SourcePort,
} from "circuit-json"
import { getSourcePortConnectivityMapFromCircuitJson } from "circuit-json-to-connectivity-map"
import { getReadableNameForSourcePort } from "./util/get-readable-names"

// The connectivity library exposes opaque electrical net keys as strings.
type SourceConnectivityKey = string

/** Check existing decoupling intent against populated, positive capacitors and
 * explicitly declared ground nets. This does not validate layout, effective
 * capacitance, a particular ground pad or firmware mode.
 */
export function checkSourceDecouplingCapacitors(
  circuitJson: AnyCircuitElement[],
): SourceFirmwareCompatibilityWarning[] {
  if (
    !circuitJson.some(
      (pin) =>
        pin.type === "source_port" && pin.should_have_decoupling_capacitor,
    )
  )
    return []
  const unpopulatedSourceComponentIds =
    getUnpopulatedSourceComponentIds(circuitJson)
  const populatedCircuit = circuitJson.filter(
    (element) =>
      (element.type !== "source_component" &&
        element.type !== "source_component_internal_connection") ||
      !unpopulatedSourceComponentIds.has(element.source_component_id),
  )
  const connectivity =
    getSourcePortConnectivityMapFromCircuitJson(populatedCircuit)
  const sourcePorts = circuitJson.filter(
    (pin): pin is SourcePort => pin.type === "source_port",
  )
  const portsByComponent = new Map<SourceComponentId, SourcePort[]>()
  const groundNets = new Set<SourceConnectivityKey>()
  let hasDeclaredGround = false
  for (const pin of sourcePorts) {
    if (
      !pin.source_component_id ||
      unpopulatedSourceComponentIds.has(pin.source_component_id)
    )
      continue
    const ports = portsByComponent.get(pin.source_component_id) ?? []
    ports.push(pin)
    portsByComponent.set(pin.source_component_id, ports)
    const net = connectivity.getNetConnectedToId(pin.source_port_id)
    if (pin.requires_ground || pin.provides_ground) {
      hasDeclaredGround = true
      if (net !== undefined) groundNets.add(net)
    }
  }
  for (const net of circuitJson) {
    if (net.type !== "source_net" || !net.is_ground) continue
    hasDeclaredGround = true
    const groundNet = connectivity.getNetConnectedToId(net.source_net_id)
    if (groundNet !== undefined) groundNets.add(groundNet)
  }
  const decoupledNets = new Set<SourceConnectivityKey>()
  for (const capacitor of populatedCircuit) {
    if (
      capacitor.type !== "source_component" ||
      capacitor.ftype !== "simple_capacitor" ||
      !Number.isFinite(capacitor.capacitance) ||
      capacitor.capacitance <= 0
    )
      continue
    const terminals = portsByComponent.get(capacitor.source_component_id) ?? []
    if (terminals.length !== 2) continue
    const firstNet = connectivity.getNetConnectedToId(
      terminals[0]!.source_port_id,
    )
    const secondNet = connectivity.getNetConnectedToId(
      terminals[1]!.source_port_id,
    )
    if (
      firstNet === undefined ||
      secondNet === undefined ||
      firstNet === secondNet
    )
      continue
    if (groundNets.has(firstNet)) decoupledNets.add(secondNet)
    if (groundNets.has(secondNet)) decoupledNets.add(firstNet)
  }
  return sourcePorts.flatMap((pin) => {
    if (
      !pin.should_have_decoupling_capacitor ||
      (pin.source_component_id &&
        unpopulatedSourceComponentIds.has(pin.source_component_id))
    )
      return []
    const net = connectivity.getNetConnectedToId(pin.source_port_id)
    if (net !== undefined && decoupledNets.has(net)) return []
    return [
      source_firmware_compatibility_warning.parse({
        type: "source_firmware_compatibility_warning",
        rule: hasDeclaredGround
          ? "required_capacitor_missing"
          : "configuration_incomplete",
        source_component_ids: pin.source_component_id
          ? [pin.source_component_id]
          : [],
        source_port_ids: [pin.source_port_id],
        message: hasDeclaredGround
          ? `${getReadableNameForSourcePort(circuitJson, pin)} should have a populated decoupling capacitor to a declared ground net. Connect both capacitor terminals; nominal recommendations are not hard limits.`
          : `${getReadableNameForSourcePort(circuitJson, pin)} decoupling cannot be verified without declared ground metadata. Mark the ground net or provide the existing ground pin attributes.`,
      }),
    ]
  })
}
