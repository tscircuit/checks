import type { AnyCircuitElement } from "circuit-json"

/** Electrical subset of a battery timer with an MSPM0 VREF capacitor and a TPS63031 enable.
 * MSPM0G3507 datasheet §7.14/8.14; TPS63031 datasheet §8.3.1.
 * Only relevant electrical terminals are retained; this is not a fabrication design.
 */
export function firmwareCompatibilityFixture(): AnyCircuitElement[] {
  return [
    {
      type: "source_component",
      ftype: "simple_chip",
      source_component_id: "source_component_mcu",
      name: "U1",
      manufacturer_part_number: "MSPM0G3507",
    },
    {
      type: "source_component",
      ftype: "simple_chip",
      source_component_id: "source_component_converter",
      name: "U2",
      manufacturer_part_number: "TPS63031",
    },
    {
      type: "source_port",
      source_port_id: "source_port_vref",
      source_component_id: "source_component_mcu",
      name: "VREF+",
      requires_decoupling_capacitor: true,
      decoupling_ground_pin: "VSS",
      min_decoupling_capacitance: 0.7e-6,
      max_decoupling_capacitance: 1.15e-6,
    },
    {
      type: "source_port",
      source_port_id: "source_port_ground",
      source_component_id: "source_component_mcu",
      name: "VSS",
      requires_ground: true,
    },
    {
      type: "source_port",
      source_port_id: "source_port_vdd",
      source_component_id: "source_component_mcu",
      name: "VDD",
      requires_power: true,
    },
    {
      type: "source_port",
      source_port_id: "source_port_gpio",
      source_component_id: "source_component_mcu",
      name: "PA0",
      is_gpio: true,
      is_output: true,
    },
    {
      type: "source_port",
      source_port_id: "source_port_enable",
      source_component_id: "source_component_converter",
      name: "EN",
      is_software_control: true,
      firmware_control_mode: "firmware_controlled",
      controlled_power_pins: ["VOUT"],
    },
    {
      type: "source_port",
      source_port_id: "source_port_supply",
      source_component_id: "source_component_converter",
      name: "VOUT",
      provides_power: true,
    },
    {
      type: "source_trace",
      source_trace_id: "source_trace_control",
      connected_source_port_ids: ["source_port_gpio", "source_port_enable"],
      connected_source_net_ids: [],
    },
  ]
}

export function addReferenceCapacitor(circuitJson: AnyCircuitElement[]) {
  circuitJson.push(
    {
      type: "source_component",
      ftype: "simple_capacitor",
      source_component_id: "source_component_vref_cap",
      name: "C_REF",
      capacitance: 1e-6,
    },
    {
      type: "source_port",
      source_port_id: "source_port_cap_positive",
      source_component_id: "source_component_vref_cap",
      name: "1",
    },
    {
      type: "source_port",
      source_port_id: "source_port_cap_negative",
      source_component_id: "source_component_vref_cap",
      name: "2",
    },
    {
      type: "source_trace",
      source_trace_id: "source_trace_cap_positive",
      connected_source_port_ids: [
        "source_port_vref",
        "source_port_cap_positive",
      ],
      connected_source_net_ids: [],
    },
    {
      type: "source_trace",
      source_trace_id: "source_trace_cap_negative",
      connected_source_port_ids: [
        "source_port_ground",
        "source_port_cap_negative",
      ],
      connected_source_net_ids: [],
    },
  )
}
