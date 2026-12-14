import { expect, test } from "bun:test"
import { checkFirmwareCompatibility } from "../../index"
import {
  addReferenceCapacitor,
  firmwareCompatibilityFixture,
} from "../fixtures/firmware-compatibility"

test("a capacitor return cannot rely on an unpopulated converter's internally connected PGND pins", () => {
  const circuit = firmwareCompatibilityFixture()
  addReferenceCapacitor(circuit)
  for (const element of circuit) {
    if (
      element.type === "source_trace" &&
      element.source_trace_id === "source_trace_cap_negative"
    )
      element.connected_source_port_ids = ["source_port_cap_negative", "pgnd"]
  }
  circuit.push(
    {
      type: "source_component",
      ftype: "simple_chip",
      source_component_id: "regulator",
      name: "U3",
      manufacturer_part_number: "TPS63001DRCR",
      do_not_place: true,
      internally_connected_source_port_ids: [["pgnd", "exposed_pad"]],
    },
    {
      type: "source_port",
      source_port_id: "pgnd",
      source_component_id: "regulator",
      name: "PGND",
      pin_number: 3,
    },
    {
      type: "source_port",
      source_port_id: "exposed_pad",
      source_component_id: "regulator",
      name: "EP",
      pin_number: 11,
    },
    {
      type: "source_component_internal_connection",
      source_component_internal_connection_id: "ground_connection",
      source_component_id: "regulator",
      subcircuit_id: "board",
      source_port_ids: ["pgnd", "exposed_pad"],
    },
    {
      type: "source_trace",
      source_trace_id: "ground_return",
      connected_source_port_ids: ["exposed_pad", "source_port_ground"],
      connected_source_net_ids: [],
    },
  )
  expect(
    checkFirmwareCompatibility(circuit).map((error) => error.rule),
  ).toEqual(["required_capacitor_missing"])
  const regulator = circuit.find(
    (element) => element.type === "source_component" && element.name === "U3",
  )!
  if (regulator.type !== "source_component") throw new Error("Missing U3")
  regulator.do_not_place = false
  expect(checkFirmwareCompatibility(circuit)).toEqual([])
})
