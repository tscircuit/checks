import { expect, test } from "bun:test"
import { cju } from "@tscircuit/circuit-json-util"
import { checkPinMustBeConnected } from "lib/check-pin-must-be-connected"
import { Board, Chip, Circuit, Resistor, Trace } from "tscircuit"

test("propagates transitive internal pin groups and standalone internal connection records", async () => {
  const circuit = new Circuit()
  circuit.pcbDisabled = true
  const board = new Board({ width: "10mm", height: "10mm" })
  board.add(
    new Chip({
      name: "U1",
      footprint: "soic4",
      internallyConnectedPins: [
        ["pin2", "pin3"],
        ["pin1", "pin2"],
      ],
      pinAttributes: {
        pin1: { mustBeConnected: true },
        pin2: { mustBeConnected: true },
        pin3: { mustBeConnected: true },
        pin4: { mustBeConnected: true },
      },
    }),
  )
  board.add(new Resistor({ name: "R1", resistance: "1k", footprint: "0402" }))
  board.add(new Trace({ from: ".U1 > .pin1", to: ".R1 > .pin1" }))
  circuit.add(board)
  await circuit.renderUntilSettled()

  const circuitJson = circuit.getCircuitJson()
  const pin4Port = cju(circuitJson)
    .source_port.list()
    .find((port) => port.name === "pin4")
  if (!pin4Port) {
    throw new Error("Expected pin4 source port")
  }

  const transitiveErrors = checkPinMustBeConnected(circuitJson)
  expect(transitiveErrors).toHaveLength(1)
  expect(transitiveErrors[0]?.source_port_id).toBe(pin4Port.source_port_id)

  const standaloneInternalConnectionCircuit = circuitJson.map((element) =>
    element.type === "source_component"
      ? { ...element, internally_connected_source_port_ids: undefined }
      : element,
  )
  const recordErrors = checkPinMustBeConnected(
    standaloneInternalConnectionCircuit,
  )
  expect(recordErrors).toHaveLength(1)
  expect(recordErrors[0]?.source_port_id).toBe(pin4Port.source_port_id)
})
