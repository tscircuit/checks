import { expect, test } from "bun:test"
import { checkFirmwareCompatibility } from "../../index"
import {
  addReferenceCapacitor,
  firmwareCompatibilityFixture,
} from "../fixtures/firmware-compatibility"

test("a capacitor return cannot rely on an unpopulated zero-ohm ground link", () => {
  const circuit = firmwareCompatibilityFixture()
  addReferenceCapacitor(circuit)
  for (const element of circuit) {
    if (
      element.type === "source_trace" &&
      element.source_trace_id === "source_trace_cap_negative"
    )
      element.connected_source_port_ids = [
        "source_port_cap_negative",
        "ground_link_in",
      ]
  }
  circuit.push(
    {
      type: "source_component",
      ftype: "simple_resistor",
      resistance: 0,
      source_component_id: "ground_link",
      name: "R_GND",
      do_not_place: true,
      internally_connected_source_port_ids: [
        ["ground_link_in", "ground_link_out"],
      ],
    },
    {
      type: "source_port",
      source_port_id: "ground_link_in",
      source_component_id: "ground_link",
      name: "1",
      pin_number: 1,
    },
    {
      type: "source_port",
      source_port_id: "ground_link_out",
      source_component_id: "ground_link",
      name: "2",
      pin_number: 2,
    },
    {
      type: "source_component_internal_connection",
      source_component_internal_connection_id: "ground_connection",
      source_component_id: "ground_link",
      subcircuit_id: "board",
      source_port_ids: ["ground_link_in", "ground_link_out"],
    },
    {
      type: "source_trace",
      source_trace_id: "ground_return",
      connected_source_port_ids: ["ground_link_out", "source_port_ground"],
      connected_source_net_ids: [],
    },
  )
  expect(
    checkFirmwareCompatibility(circuit).map((warning) => warning.rule),
  ).toEqual(["required_capacitor_missing"])
  const groundLink = circuit.find(
    (element) =>
      element.type === "source_component" && element.name === "R_GND",
  )!
  if (groundLink.type !== "source_component") throw new Error("Missing R_GND")
  groundLink.do_not_place = false
  expect(checkFirmwareCompatibility(circuit)).toEqual([])
})
