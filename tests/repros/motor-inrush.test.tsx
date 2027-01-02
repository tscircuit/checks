import { expect, test } from "bun:test"
import { schematic_text } from "circuit-json"
import { convertCircuitJsonToSchematicSvg } from "circuit-to-svg"
import { runAllNetlistChecks } from "lib/run-all-checks"
import { Circuit } from "tscircuit"
import { normalizeFixtureSourcePorts } from "../fixtures/normalize-fixture-source-ports"

// Motor supply from MustafaMulla29/rp2040-bldc-double-sided v0.1.6.
const bank = [
  ["C93", "150uF", "C542038"],
  ["C94", "150uF", "C542038"],
  ["C95", "150uF", "C542038"],
  ["C96", "150uF", "C542038"],
  ["C90", "1uF", "C28323"],
  ["C91", "1uF", "C28323"],
  ["C92", "1uF", "C28323"],
  ["C71", "10uF", "C432929"],
  ["C70", "100nF", "C960916"],
] as const

test("switching 613.1 µF onto VMOTOR without a declared charging budget", async () => {
  const circuit = new Circuit()
  circuit.add(
    <board routingDisabled schMaxTraceDistance={0.4}>
      <chip
        name="U11"
        manufacturerPartNumber="TPS1H100AQPWPRQ1"
        supplierPartNumbers={{ jlcpcb: ["C478465"] }}
        schX={-4}
        schY={0.6}
        pinLabels={{
          pin2: "GND",
          pin3: "IN",
          pin5: "OUT3",
          pin6: "OUT2",
          pin7: "OUT1",
          pin8: "VS3",
          pin9: "VS2",
          pin10: "VS1",
          pin13: "CL",
        }}
        schPinArrangement={{
          leftSide: { pins: [10, 9, 8, 3, 2], direction: "top-to-bottom" },
          rightSide: { pins: [7, 6, 5, 13], direction: "top-to-bottom" },
        }}
        connections={{
          pin2: "net.GND",
          pin3: "net.ENABLE",
          pin5: "net.VMOTOR",
          pin6: "net.VMOTOR",
          pin7: "net.VMOTOR",
          pin8: "net.PD_LOAD",
          pin9: "net.PD_LOAD",
          pin10: "net.PD_LOAD",
          pin13: "net.CL",
        }}
      />
      <resistor
        name="R142"
        resistance="680"
        supplierPartNumbers={{ jlcpcb: ["C23228"] }}
        schX={-4}
        schY={-1.6}
        schRotation={-90}
        connections={{ pin1: "net.CL", pin2: "net.GND" }}
      />
      {bank.map(([name, capacitance, lcsc], i) => (
        <capacitor
          key={name}
          name={name}
          capacitance={capacitance}
          supplierPartNumbers={{ jlcpcb: [lcsc] }}
          schX={(i % 3) * 2}
          schY={2 - Math.floor(i / 3) * 2}
          schRotation={-90}
          connections={{ pin1: "net.VMOTOR", pin2: "net.GND" }}
        />
      ))}
    </board>,
  )
  await circuit.renderUntilSettled()
  const json = normalizeFixtureSourcePorts(circuit.getCircuitJson())
  const warnings = (await runAllNetlistChecks(json)).filter(
    (result) => result.type === "source_power_inrush_warning",
  )
  expect(warnings).toHaveLength(1)
  const [warning] = warnings
  expect(warning.message).toContain(
    "VMOTOR has 613.1 µF behind U11. R142 sets a nominal 3.63 A",
  )
  expect(warning.message).toContain(
    "Set nominalVoltage and maxChargingCurrent on PD_LOAD",
  )
  const [path] = warning.paths
  expect(path.capacitor_source_component_ids).toHaveLength(9)
  expect(path.capacitance).toBeCloseTo(613.1e-6, 10)
  expect(path.nominal_current_limit).toBeCloseTo(3.63, 2)
  expect(path.estimated_charging_current).toBeUndefined()
  expect(
    convertCircuitJsonToSchematicSvg([
      ...json,
      schematic_text.parse({
        type: "schematic_text",
        schematic_text_id: "schematic_text_inrush",
        text: `VMOTOR inrush warnings: ${warnings.length}`,
        position: { x: 0, y: -3.4 },
        font_size: 0.26,
      }),
    ]),
  ).toMatchSvgSnapshot(import.meta.path)
})
