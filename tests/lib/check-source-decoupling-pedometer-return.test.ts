import { expect, test } from "bun:test"
import type { CircuitJson } from "circuit-json"
import { checkSourceDecouplingCapacitors } from "../../index"

// The existing published pedometer v1.1.3 fixture retains all 62 components.
// Its unrelated missing PCB via is outside this source-connectivity rule.
test("the real pedometer warns when C3 loses ground and clears after reconnection", async () => {
  const circuit: CircuitJson = await Bun.file(
    new URL(
      "../assets/pedometer-v1.1.3-missing-via.circuit.json",
      import.meta.url,
    ),
  ).json()
  expect(checkSourceDecouplingCapacitors(circuit)).toEqual([])
  const groundTrace = circuit.find(
    (trace) =>
      trace.type === "source_trace" &&
      trace.display_name === ".C3 > .pin2 to net.GND",
  )
  if (!groundTrace) throw new Error("Pedometer C3 ground trace is missing")
  const disconnected = circuit.filter((trace) => trace !== groundTrace)
  expect(checkSourceDecouplingCapacitors(disconnected)).toMatchObject([
    {
      rule: "required_capacitor_missing",
      message: expect.stringContaining("U2.IN should have a populated"),
    },
  ])
  disconnected.push(groundTrace)
  expect(checkSourceDecouplingCapacitors(disconnected)).toEqual([])
})
