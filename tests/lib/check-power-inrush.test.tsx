import { expect, test } from "bun:test"
import { cju } from "@tscircuit/circuit-json-util"
import { source_power_inrush_warning, type SourceNet } from "circuit-json"
import { Circuit } from "tscircuit"
import { checkPowerInrush } from "../../index"
import { normalizeFixtureSourcePorts } from "../fixtures/normalize-fixture-source-ports"

// The revised board uses a timing capacitor on U11 instead of the CL resistor.
async function renderSupply({ fastRecovery = false, twoBanks = false } = {}) {
  const circuit = new Circuit()
  circuit.add(
    <board routingDisabled>
      {(twoBanks ? ["LEFT", "RIGHT"] : ["LEFT"]).map((rail, i) => (
        <group key={rail}>
          <chip
            name={`U${i + 1}`}
            manufacturerPartNumber="TPS26630RGER"
            supplierPartNumbers={{ jlcpcb: ["C1850276"] }}
            pinLabels={{
              pin1: "IN2",
              pin2: "IN1",
              pin8: "GND",
              pin9: "dVdT",
              pin12: "SHDN",
              pin15: "PGTH",
              pin17: "OUT2",
              pin18: "OUT1",
            }}
            connections={{
              pin1: "net.USB",
              pin2: "net.USB",
              pin8: "net.GND",
              pin9: `net.RAMP${i}`,
              pin12: `net.EN${i}`,
              pin15: fastRecovery ? "net.THRESHOLD" : "net.GND",
              pin17: `net.${rail}`,
              pin18: `net.${rail}`,
            }}
          />
          <capacitor
            name={`CT${i + 1}`}
            capacitance="100nF"
            supplierPartNumbers={{ jlcpcb: ["C960916"] }}
            connections={{ pin1: `net.RAMP${i}`, pin2: "net.GND" }}
          />
          <capacitor
            name={`C${i + 1}`}
            capacitance="150uF"
            supplierPartNumbers={{ jlcpcb: ["C542038"] }}
            connections={{ pin1: `net.${rail}`, pin2: "net.GND" }}
          />
        </group>
      ))}
    </board>,
  )
  await circuit.renderUntilSettled()
  const json = normalizeFixtureSourcePorts(circuit.getCircuitJson())
  const db = cju(json)
  // The pinned core does not yet emit charging limits from <net>.
  const usb: SourceNet = db.source_net.list().find((n) => n.name === "USB")!
  return { json, usb, db }
}

test("only a grounded PGTH permits the timing capacitor to clear an inrush warning", async () => {
  const { json, usb } = await renderSupply()
  usb.max_charging_current = 0.21
  expect(checkPowerInrush(json)).toEqual([])
  usb.max_charging_current = 0.2
  const [warning] = checkPowerInrush(json)
  expect(warning.paths[0].estimated_charging_current).toBeCloseTo(0.20826, 5)
  expect(warning.message).toContain("0.208 A exceeds the 0.2 A budget")
  const bypass = await renderSupply({ fastRecovery: true })
  bypass.usb.max_charging_current = 0.21
  const [unknown] = checkPowerInrush(bypass.json)
  expect(unknown.paths[0].estimated_charging_current).toBeUndefined()
  expect(unknown.message).toContain("Set nominalVoltage on USB")
})

test("one supply prompt keeps independently enabled banks separate", async () => {
  const { json } = await renderSupply({ twoBanks: true })
  const warnings = checkPowerInrush(json)
  expect(warnings).toHaveLength(1)
  const warning = source_power_inrush_warning.parse(warnings[0])
  expect(warning.message).toContain("2 independent capacitor banks on USB")
  expect(warning.paths.map((p) => p.capacitance)).toEqual([150e-6, 150e-6])
  expect(
    new Set(warning.paths.map((p) => p.switch_source_component_id)).size,
  ).toBe(2)
})

test("unpopulated output capacitors do not create a charging load", async () => {
  const { json, db } = await renderSupply()
  const cap = db.source_component.list().find((p) => p.name === "C1")!
  expect(
    checkPowerInrush(json)[0].paths[0].capacitor_source_component_ids,
  ).toEqual([cap.source_component_id])
  Object.assign(cap, { do_not_place: true })
  expect(checkPowerInrush(json)).toEqual([])
})

test("unnamed switches and rails retain structured references without leaking IDs", async () => {
  const { json, db } = await renderSupply()
  for (const part of db.source_component.list())
    part.name = part.source_component_id
  for (const net of db.source_net.list()) net.name = net.source_net_id
  const [warning] = checkPowerInrush(json)
  expect(warning.message).toContain(
    "unnamed rail has 150 µF behind unnamed switch",
  )
  expect(warning.message).not.toContain("source_")
  expect(warning.paths[0].switch_source_component_id).toBe(
    db.source_component.list().find((p) => p.ftype === "simple_chip")!
      .source_component_id,
  )
})

test("a direct bank needs an explicit budget before the 1 ms screen applies", async () => {
  const circuit = new Circuit()
  circuit.add(
    <board routingDisabled>
      <capacitor
        name="C1"
        capacitance="150uF"
        supplierPartNumbers={{ jlcpcb: ["C542038"] }}
        connections={{ pin1: "net.BUS", pin2: "net.GND" }}
      />
    </board>,
  )
  await circuit.renderUntilSettled()
  const json = normalizeFixtureSourcePorts(circuit.getCircuitJson())
  const bus: SourceNet = cju(json)
    .source_net.list()
    .find((n) => n.name === "BUS")!
  bus.nominal_voltage = 10
  expect(checkPowerInrush(json)).toEqual([])
  bus.max_charging_current = 1.51
  expect(checkPowerInrush(json)).toEqual([])
  bus.max_charging_current = 1.5
  const [warning] = checkPowerInrush(json)
  expect(warning.paths[0].minimum_charge_time).toBeCloseTo(1e-3, 9)
  expect(warning.message).toContain("at least 1 ms at 1.5 A")
  bus.max_charging_current = 0
  const [exhausted] = checkPowerInrush(json)
  expect(exhausted.message).toContain("No current is available on BUS")
  expect(exhausted.paths[0].minimum_charge_time).toBeUndefined()
})
