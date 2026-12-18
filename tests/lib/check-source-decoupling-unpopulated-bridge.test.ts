import { expect, test } from "bun:test"
import { checkSourceDecouplingCapacitors } from "../../index"
import {
  decouplingCapacitorFixture,
  addDecouplingCapacitor,
} from "../fixtures/decoupling-capacitor"

test("an unpopulated internal link cannot complete a capacitor return", () => {
  const circuit = decouplingCapacitorFixture()
  addDecouplingCapacitor(circuit)
  const negative = circuit.find(
    (element) =>
      element.type === "source_trace" && element.source_trace_id === "negative",
  )!
  if (negative.type !== "source_trace")
    throw new Error("Missing capacitor return")
  negative.connected_source_port_ids = ["bridge_left", "cap_negative"]
  circuit.push(
    {
      type: "source_component",
      ftype: "simple_resistor",
      source_component_id: "bridge",
      name: "R_GND",
      resistance: 0,
      internally_connected_source_port_ids: [["bridge_left", "bridge_right"]],
    },
    {
      type: "source_port",
      source_port_id: "bridge_left",
      source_component_id: "bridge",
      name: "1",
    },
    {
      type: "source_port",
      source_port_id: "bridge_right",
      source_component_id: "bridge",
      name: "2",
    },
    {
      type: "source_trace",
      source_trace_id: "ground_link",
      connected_source_port_ids: ["ground", "bridge_right"],
      connected_source_net_ids: [],
    },
  )
  expect(checkSourceDecouplingCapacitors(circuit)).toEqual([])
  const unpopulated = circuit.map((element) =>
    element.type === "source_component" &&
    element.source_component_id === "bridge"
      ? { ...element, do_not_place: true }
      : element,
  )
  expect(checkSourceDecouplingCapacitors(unpopulated)).toHaveLength(1)
})
