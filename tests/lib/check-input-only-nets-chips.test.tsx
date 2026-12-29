import { expect, test } from "bun:test"
import { source_component_misconfigured_error } from "circuit-json"
import { Circuit } from "tscircuit"
import { runAllNetlistChecks } from "../.."
import { normalizeFixtureSourcePorts } from "../fixtures/normalize-fixture-source-ports"

test("two chip inputs on DATA need a source even though both are wired", async () => {
  for (const driven of [false, true]) {
    const circuit = new Circuit()
    circuit.pcbDisabled = true
    circuit.add(
      <board routingDisabled>
        <chip
          name="U1"
          pinLabels={{ pin1: "IN" }}
          pinAttributes={{ IN: { isInput: true, mustBeConnected: true } }}
          connections={{ IN: "net.DATA" }}
        />
        <chip
          name="U2"
          pinLabels={{ pin1: "IO" }}
          pinAttributes={{
            IO: driven ? { isOutput: true } : { isInput: true },
          }}
          connections={{ IO: "net.DATA" }}
        />
      </board>,
    )
    await circuit.renderUntilSettled()
    const circuitJson = normalizeFixtureSourcePorts(circuit.getCircuitJson())
    const errors = await runAllNetlistChecks(circuitJson)
    if (driven) {
      expect(errors).toEqual([])
      continue
    }
    expect(errors).toHaveLength(1)
    const error = source_component_misconfigured_error.parse(errors[0])
    expect(error.message).toContain("U1.IN")
    expect(error.message).toContain("U2.IO")
    expect(error.is_fatal).toBe(false)
  }
})
