import {
  type AnyCircuitElement,
  type SourceComponentMisconfiguredError,
  type SourcePort,
  source_component_misconfigured_error,
} from "circuit-json"
import { getSourcePortConnectivityMapFromCircuitJson } from "circuit-json-to-connectivity-map"
import { getReadableNameForSourcePort } from "./util/get-readable-names"

// Capability flags alone (e.g. can_use_internal_pullup) do not say whether
// a driver or a bias is enabled. Conflicting or incomplete roles are unknown.
const isInputOnly = (pin: SourcePort) =>
  pin.is_input === true &&
  !pin.is_output &&
  !pin.is_bidirectional &&
  !pin.is_passive &&
  !pin.do_not_connect &&
  !pin.include_in_board_pinout &&
  !pin.is_using_internal_pullup &&
  !pin.is_using_internal_pulldown &&
  !pin.is_using_open_drain &&
  !pin.is_using_open_collector &&
  !pin.is_using_open_emitter &&
  !pin.is_using_push_pull &&
  !pin.is_using_tri_state &&
  !pin.is_configured_for_uart_tx &&
  !pin.is_configured_for_i2c_sda &&
  !pin.is_configured_for_i2c_scl &&
  !pin.provides_power &&
  !pin.provides_ground &&
  !pin.requires_power &&
  !pin.requires_ground &&
  pin.provides_voltage === undefined &&
  pin.requires_voltage === undefined

/**
 * Report once per source network made solely of explicit input pins on
 * different chips. A trace can satisfy must_be_connected without carrying
 * a driven signal. A passive part, header, rail or unknown endpoint leaves
 * the drive state undecidable. Do not infer behavior from labels.
 */
export function checkInputOnlyNets(
  circuitJson: AnyCircuitElement[],
  connectivity = getSourcePortConnectivityMapFromCircuitJson(circuitJson),
): SourceComponentMisconfiguredError[] {
  const chips = new Map<string, AnyCircuitElement>()
  const inputs = new Map<string, SourcePort>()
  const signals = new Set<string>()
  for (const el of circuitJson) {
    if (el.type === "source_component" && el.ftype === "simple_chip") {
      chips.set(el.source_component_id, el)
    } else if (el.type === "source_port" && isInputOnly(el)) {
      inputs.set(el.source_port_id, el)
    } else if (
      el.type === "source_net" &&
      !el.is_power &&
      !el.is_ground &&
      !el.is_positive_voltage_source &&
      !el.is_analog_signal
    ) {
      signals.add(el.source_net_id)
    }
  }

  const errors: SourceComponentMisconfiguredError[] = []
  const seen = new Set<string>()
  for (const id of inputs.keys()) {
    const net = connectivity.getNetConnectedToId(id)
    if (net === undefined || seen.has(net)) continue
    seen.add(net)

    const ports: SourcePort[] = []
    const representatives = new Map<string, SourcePort>()
    const allInputs = connectivity.getIdsConnectedToNet(net).every((member) => {
      if (signals.has(member)) return true
      const port = inputs.get(member)
      const chip = port?.source_component_id
      if (!port || !chip || !chips.has(chip)) return false
      ports.push(port)
      if (!representatives.has(chip)) representatives.set(chip, port)
      return true
    })
    if (!allInputs || representatives.size < 2) continue

    const pair = [...representatives]
      .slice(0, 2)
      .map(([chip, port]) =>
        getReadableNameForSourcePort([chips.get(chip)!], port),
      )
      .join(" and ")
    const count =
      ports.length > 2 ? ` (including ${ports.length} pins in total)` : ""
    errors.push(
      source_component_misconfigured_error.parse({
        type: "source_component_misconfigured_error",
        is_fatal: false,
        message: `Only input pins are declared on the net connecting ${pair}${count}. Check for a missing driver or incorrect pin direction.`,
        source_component_ids: [...representatives.keys()],
        source_port_ids: ports.map((port) => port.source_port_id),
      }),
    )
  }
  return errors
}
