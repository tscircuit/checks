import { expect, test } from "bun:test"
import type { AnyCircuitElement } from "circuit-json"
import { checkPowerInrush, runAllNetlistChecks } from "../../index"
import type { ChargingLimits } from "../../lib/check-power-inrush/evaluate"

const pd = { nominal_voltage: 9, max_charging_current: 3 }
function fixture(limits?: ChargingLimits) {
  const json: AnyCircuitElement[] = []
  function net(name: string, profile?: ChargingLimits) {
    json.push({
      type: "source_net",
      source_net_id: "source_net_" + name,
      name,
      member_source_group_ids: [],
      is_ground: name === "GND",
      ...profile,
    })
  }
  net("GND")
  net("PD_LOAD", limits)
  for (const name of ["VMOTOR", "ENABLE", "CL", "RAMP"]) net(name)
  function add(
    name: string,
    pins: Record<number, string>,
    fields: Record<string, unknown>,
  ) {
    const id = "source_component_" + name
    json.push({
      type: "source_component",
      source_component_id: id,
      name,
      ...fields,
    } as AnyCircuitElement)
    for (const [no, rail] of Object.entries(pins)) {
      const port = "source_port_" + name + "_" + no
      json.push({
        type: "source_port",
        source_port_id: port,
        source_component_id: id,
        pin_number: Number(no),
        name: "pin" + no,
      })
      json.push({
        type: "source_trace",
        source_trace_id: "trace_" + port,
        connected_source_port_ids: [port],
        connected_source_net_ids: ["source_net_" + rail],
      })
    }
  }
  function cap(
    name: string,
    uF: number,
    rail = "VMOTOR",
    ground = "GND",
    dnp = false,
  ) {
    add(
      name,
      { 1: rail, 2: ground },
      { ftype: "simple_capacitor", capacitance: uF * 1e-6, do_not_place: dnp },
    )
  }
  function switchOn(mpn = "TPS1H100AQPWPRQ1", pin10 = "PD_LOAD") {
    add(
      "U11",
      {
        2: "GND",
        3: "ENABLE",
        5: "VMOTOR",
        6: "VMOTOR",
        7: "VMOTOR",
        8: "PD_LOAD",
        9: "PD_LOAD",
        10: pin10,
        13: "CL",
      },
      { ftype: "simple_chip", manufacturer_part_number: mpn },
    )
    add(
      "R142",
      { 1: "CL", 2: "GND" },
      { ftype: "simple_resistor", resistance: 680 },
    )
  }
  function rampOn(pgth = "GND") {
    add(
      "U11",
      {
        1: "PD_LOAD",
        2: "PD_LOAD",
        8: "GND",
        9: "RAMP",
        12: "ENABLE",
        15: pgth,
        17: "VMOTOR",
        18: "VMOTOR",
      },
      { ftype: "simple_chip", manufacturer_part_number: "TPS26630RGER" },
    )
    cap("C142", 0.1, "RAMP")
  }
  return { json, add, net, cap, switchOn, rampOn }
}

function motor(limits?: ChargingLimits) {
  const f = fixture(limits)
  f.switchOn()
  for (const n of [93, 94, 95, 96]) f.cap("C" + n, 150)
  for (const n of [90, 91, 92]) f.cap("C" + n, 1)
  f.cap("C70", 0.1)
  f.cap("C71", 10)
  return f
}

test("the normal netlist pass warns once on the original BLDC circuit without net props", async () => {
  const { json, cap } = motor()
  cap("C100", 1000, "VMOTOR", "GND", true)
  cap("C101", 1000, "VMOTOR", "ENABLE")
  const original = structuredClone(json)
  const results = (await runAllNetlistChecks(json)).filter(
    (d) => d.type === "source_power_inrush_warning",
  )
  expect(results).toHaveLength(1)
  expect(results[0].warning_type).toBe("source_power_inrush_warning")
  expect(results[0].message).toContain(
    "High inrush current may occur at switch-on",
  )
  expect(results[0].message).not.toContain("exceeds")
  expect(results[0].message).toContain(
    "VMOTOR has 613.1 µF behind U11. R142 sets a nominal 3.63 A",
  )
  expect(results[0].message).toContain(
    "Set nominalVoltage and maxChargingCurrent on PD_LOAD",
  )
  const path = results[0].paths[0]
  expect(path.capacitor_source_component_ids).toHaveLength(9)
  expect(path.max_charging_current).toBeUndefined()
  expect(path.estimated_charging_current).toBeUndefined()
  expect(json).toEqual(original)
})

test("a nominal switch limit is distinguished from actual charging current", () => {
  const { json } = motor(pd)
  const [warning] = checkPowerInrush(json)
  expect(warning.type).toBe("source_power_inrush_warning")
  expect(warning.message).toContain("can allow")
  expect(warning.message).toContain(
    "Charging from 0 V to 9 V needs at least 1.84 ms",
  )
  expect(warning.paths[0].nominal_current_limit).toBeCloseTo(3.626)
  expect(warning.paths[0].estimated_charging_current).toBeUndefined()
})

test("no names or internal IDs are needed for recognition", () => {
  const { json } = motor()
  for (const e of json) {
    if (e.type === "source_net") e.name = e.source_net_id
    if (e.type === "source_component") e.name = ""
  }
  const [warning] = checkPowerInrush(json)
  expect(warning.message).toContain("unnamed rail")
  expect(warning.message).toContain("unnamed resistor")
  expect(warning.message).not.toMatch(/source_|VMOTOR|U11|R142/)
})

test("parallel CL parts prevent inference of a nominal limit", () => {
  const { json, add } = motor(pd)
  add(
    "R2",
    { 1: "CL", 2: "GND" },
    { ftype: "simple_resistor", resistance: 500 },
  )
  const [warning] = checkPowerInrush(json)
  expect(warning.type).toBe("source_power_inrush_warning")
  expect(warning.paths[0].nominal_current_limit).toBeUndefined()
})
test("unsupported and conflicting pin maps do not create paths", () => {
  for (const [mpn, pin] of [
    ["TPS1H100AQPWPRQ1", "ENABLE"],
    ["UNKNOWN", "PD_LOAD"],
  ]) {
    const f = fixture()
    f.switchOn(mpn, pin)
    f.cap("C1", 2000)
    expect(checkPowerInrush(f.json)).toEqual([])
  }
})
test("filter unpopulated passives from earlier PCB exports", () => {
  const { json } = motor()
  for (const n of [93, 94, 95, 96])
    json.push({
      type: "pcb_component",
      source_component_id: "source_component_C" + n,
      do_not_place: true,
    } as AnyCircuitElement)
  expect(checkPowerInrush(json)).toEqual([])
})
test("group independent ports on one supply without adding their banks", () => {
  const { add, cap, json, net } = fixture()
  for (const n of [1, 2, 3, 4]) {
    net("OUT" + n)
    add(
      "U" + n,
      { 1: "PD_LOAD", 2: "GND", 3: "ENABLE", 6: "OUT" + n },
      { ftype: "simple_chip", manufacturer_part_number: "TPS2552DBVR" },
    )
    cap("C" + n, 220.1, "OUT" + n)
  }
  const results = checkPowerInrush(json)
  expect(results).toHaveLength(1)
  expect(results[0].warning_type).toBe("source_power_inrush_warning")
  expect(results[0].message).toContain("High inrush current may occur")
  expect(results[0].paths).toHaveLength(4)
  expect(results[0].paths[0].capacitance).toBeCloseTo(0.0002201, 9)
})
test("controlled charging uses the ramp only with fast recovery disabled", () => {
  const run = (budget: number, pgth = "GND") => {
    const { rampOn, cap, json } = fixture({
      ...pd,
      max_charging_current: budget,
    })
    rampOn(pgth)
    cap("C1", 613.1)
    return checkPowerInrush(json)
  }
  expect(run(3)).toEqual([])
  expect(run(0.8)[0].type).toBe("source_power_inrush_warning")
  expect(run(0.8)[0].paths[0].estimated_charging_current).toBeCloseTo(0.851, 3)
  expect(run(0.8, "ENABLE")[0].type).toBe("source_power_inrush_warning")
})
test("100 µF and 1 ms apply only when evidence is incomplete", () => {
  function result(uF: number, limits?: ChargingLimits) {
    const { switchOn, cap, json } = fixture(limits)
    switchOn()
    cap("C1", uF)
    return checkPowerInrush(json)[0]?.type
  }
  expect(result(99)).toBeUndefined()
  expect(result(100)).toBe("source_power_inrush_warning")
  expect(result(299, { ...pd, nominal_voltage: 10 })).toBeUndefined()
  expect(result(300, { ...pd, nominal_voltage: 10 })).toBe(
    "source_power_inrush_warning",
  )
  expect(result(1, { ...pd, max_charging_current: 0 })).toBe(
    "source_power_inrush_warning",
  )
})
test("a direct bank with a budget and no model gets a timing warning only when large", () => {
  function run(uF: number) {
    const { json, cap } = fixture(pd)
    cap("C1", uF, "PD_LOAD")
    return checkPowerInrush(json)
  }
  expect(run(10)).toEqual([])
  const [warning] = run(500)
  expect(warning.type).toBe("source_power_inrush_warning")
  expect(warning.paths[0].estimated_charging_current).toBeUndefined()
  expect(warning.message).toContain("at least 1.5 ms at 3 A")
  expect(warning.message).toContain(
    "Check that the peak charging current on PD_LOAD stays within 3 A",
  )
  expect(warning.message).not.toContain("Set ")
})

test("flat limits on VMOTOR take effect without any supply metadata", () => {
  const { json } = motor()
  const output = json.find(
    (e) => e.type === "source_net" && e.name === "VMOTOR",
  )!
  Object.assign(output, pd)
  const [warning] = checkPowerInrush(json)
  expect(warning.type).toBe("source_power_inrush_warning")
  expect(warning.message).toContain("budget on VMOTOR")
  expect(warning.paths[0]).toMatchObject(pd)
  expect(warning.paths[0].minimum_charge_time).toBeCloseTo(0.0018393, 8)
})

test("a partial constraint prompts only for the missing value", () => {
  const [current] = checkPowerInrush(motor({ nominal_voltage: 9 }).json)
  expect(current.message).toContain("Set maxChargingCurrent on PD_LOAD")
  const [volts] = checkPowerInrush(motor({ max_charging_current: 3 }).json)
  expect(volts.type).toBe("source_power_inrush_warning")
  expect(volts.message).toContain("Set nominalVoltage on PD_LOAD")
  expect(volts.paths[0].minimum_charge_time).toBeUndefined()
  expect(
    checkPowerInrush(motor({ max_charging_current: 0 }).json)[0].type,
  ).toBe("source_power_inrush_warning")
})

test("a modeled ramp can be checked against current alone", () => {
  function run(limit?: number) {
    const f = fixture({ max_charging_current: limit })
    f.rampOn()
    f.cap("C1", 613.1)
    return checkPowerInrush(f.json)
  }
  expect(run()[0].message).toContain("Set maxChargingCurrent on PD_LOAD")
  expect(run(3)).toEqual([])
  const [warning] = run(0.8)
  expect(warning.type).toBe("source_power_inrush_warning")
  expect(warning.message).toContain(
    "Estimated inrush of 0.851 A exceeds the 0.8 A budget",
  )
  expect(warning.message).not.toMatch(/undefined|NaN|ms at/)
  expect(warning.paths[0].minimum_charge_time).toBeUndefined()
})

test("voltage on the supply and current on the load combine for the same bank", () => {
  const { json } = motor({ nominal_voltage: 9 })
  const out = json.find((e) => e.type === "source_net" && e.name === "VMOTOR")!
  Object.assign(out, { max_charging_current: 3 })
  const [warning] = checkPowerInrush(json)
  expect(warning.type).toBe("source_power_inrush_warning")
  expect(warning.paths[0]).toMatchObject(pd)
  expect(warning.paths[0].estimated_charging_current).toBeUndefined()
  expect(warning.message).toContain("3 A budget on VMOTOR")
  expect(warning.message).toContain("at least 1.84 ms")
})

test("nominal voltage alone does not mark an ordinary rail as switched", () => {
  const { json, cap } = fixture({ nominal_voltage: 9 })
  cap("C1", 500, "PD_LOAD")
  expect(checkPowerInrush(json)).toEqual([])
})
