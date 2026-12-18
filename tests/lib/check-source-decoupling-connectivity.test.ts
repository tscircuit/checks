import { expect, test } from "bun:test"
import { checkSourceDecouplingCapacitors } from "../../index"
import {
  decouplingCapacitorFixture,
  addDecouplingCapacitor,
} from "../fixtures/decoupling-capacitor"

test("a disconnected, shorted or nonpositive capacitor cannot satisfy decoupling intent", () => {
  const circuit = decouplingCapacitorFixture()
  addDecouplingCapacitor(circuit)
  for (const capacitance of [0, -1, NaN]) {
    expect(
      checkSourceDecouplingCapacitors(
        circuit.map((element) =>
          element.type === "source_component" &&
          element.ftype === "simple_capacitor"
            ? { ...element, capacitance }
            : element,
        ),
      ),
    ).toHaveLength(1)
  }
  const disconnected = circuit.filter(
    (element) =>
      element.type !== "source_trace" || element.source_trace_id !== "negative",
  )
  expect(checkSourceDecouplingCapacitors(disconnected)).toHaveLength(1)
  const shorted = circuit.map((element) =>
    element.type === "source_trace" && element.source_trace_id === "negative"
      ? { ...element, connected_source_port_ids: ["supply", "cap_negative"] }
      : element,
  )
  expect(checkSourceDecouplingCapacitors(shorted)).toHaveLength(1)
  const unknownGround = circuit.map((pin) =>
    pin.type === "source_port" && pin.source_port_id === "ground"
      ? { ...pin, requires_ground: false }
      : pin,
  )
  expect(checkSourceDecouplingCapacitors(unknownGround)).toMatchObject([
    {
      rule: "configuration_incomplete",
      message: expect.stringContaining("cannot be verified"),
    },
  ])
})
