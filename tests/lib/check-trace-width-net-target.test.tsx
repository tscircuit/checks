import { expect, test } from "bun:test"
import { cju } from "@tscircuit/circuit-json-util"
import { checkSourceTracesMatchPcbTraceThickness } from "lib/check-source-traces-match-pcb-trace-thickness"
import { Circuit } from "tscircuit"

test("pin-to-net source traces warn when their routed PCB trace is undersized", async () => {
  const circuit = new Circuit({ platform: { routingDrcChecksDisabled: true } })
  circuit.add(
    <board width={20} height={10}>
      <resistor name="R1" resistance="1k" footprint="0402" pcbX={-5} pcbY={0} />
      <resistor name="R2" resistance="1k" footprint="0402" pcbX={5} pcbY={0} />
      <net name="VCC" />
      <trace from=".R1 > .pin1" to="net.VCC" thickness={0.5} />
      <trace from=".R2 > .pin1" to="net.VCC" thickness={0.5} />
    </board>,
  )
  await circuit.renderUntilSettled()
  const circuitJson = circuit.getCircuitJson()
  for (const pcbTrace of cju(circuitJson).pcb_trace.list()) {
    for (const routePoint of pcbTrace.route) {
      if (routePoint.route_type === "wire") routePoint.width = 0.15
    }
  }

  const warnings = checkSourceTracesMatchPcbTraceThickness(circuitJson)
  expect(warnings).toHaveLength(1)
  expect(warnings[0]?.message).toContain("requested: 0.5mm, actual: 0.15mm")
  expect(warnings[0]?.pcb_port_ids).toHaveLength(2)
  expect(warnings[0]?.pcb_component_ids).toHaveLength(2)
})
