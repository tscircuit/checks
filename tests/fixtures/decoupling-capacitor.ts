import type { AnyCircuitElement } from "circuit-json"

/** Selected reference pin and its return: an electrical subset, not a package layout. */
export function decouplingCapacitorFixture(): AnyCircuitElement[] {
  return [
    {
      type: "source_component",
      ftype: "simple_chip",
      source_component_id: "chip",
      name: "U1",
    },
    {
      type: "source_port",
      source_port_id: "supply",
      source_component_id: "chip",
      name: "VREF",
      should_have_decoupling_capacitor: true,
    },
    {
      type: "source_port",
      source_port_id: "ground",
      source_component_id: "chip",
      name: "VSS",
      requires_ground: true,
    },
  ]
}

export function addDecouplingCapacitor(circuitJson: AnyCircuitElement[]) {
  circuitJson.push(
    {
      type: "source_component",
      ftype: "simple_capacitor",
      source_component_id: "capacitor",
      name: "C_REF",
      capacitance: 1e-6,
    },
    {
      type: "source_port",
      source_port_id: "cap_positive",
      source_component_id: "capacitor",
      name: "1",
    },
    {
      type: "source_port",
      source_port_id: "cap_negative",
      source_component_id: "capacitor",
      name: "2",
    },
    {
      type: "source_trace",
      source_trace_id: "positive",
      connected_source_port_ids: ["supply", "cap_positive"],
      connected_source_net_ids: [],
    },
    {
      type: "source_trace",
      source_trace_id: "negative",
      connected_source_port_ids: ["ground", "cap_negative"],
      connected_source_net_ids: [],
    },
  )
}
