import { expect, test } from "bun:test"
import { checkSourcePinVoltageCompatibility } from "../.."
import { voltageCompatibilityFixture } from "../fixtures/voltage-compatibility"

test("voltage checks normalize scalar units, preserve zero and polarity, and skip undocumented values", () => {
  for (const [providedVoltage, requiredVoltage, errorCount] of [
    ["1800mV", "2.8V", 1],
    ["2800mV", 2.8, 0],
    ["2800mv", 2.8, 0],
    ["2800mv", 2800, 1],
    ["3.3v", "3300mV", 0],
    ["+2.8", "2.8V", 0],
    ["+2.8", "2V", 1],
    ["+.5V", 0.5, 0],
    ["12 ", 3.3, 1],
    [" 2.8V ", 2.8, 0],
    ["2.8e-3", "2.8mV", 0],
    ["2.8e-3", "2.8V", 1],
    ["2.8E-3V", "2.8mV", 0],
    ["3V3", 3.3, 0],
    ["3V3", "1V8", 1],
    ["-3V3", -3.3, 0],
    ["0V9", "900mV", 0],
    ["5uV", 5e-6, 0],
    ["5uV", 2.8, 1],
    ["5UV", 2.8, 0],
    ["2.8", "2.8V", 0],
    [0, 2.8, 1],
    [0, "0V", 0],
    [-5, "-5V", 0],
    [5, "-5V", 1],
    [0.1 + 0.2, 0.3, 0],
    ["1.8-3.3V", 2.8, 0],
    [1.8, "2.8 V when enabled", 0],
    ["unknown", 2.8, 0],
    [Number.NaN, 2.8, 0],
    [1.8, Number.POSITIVE_INFINITY, 0],
  ] as const) {
    const circuitJson = voltageCompatibilityFixture({
      providedVoltage,
      requiredVoltage,
    })
    expect(checkSourcePinVoltageCompatibility(circuitJson)).toHaveLength(
      errorCount,
    )
  }
  for (const attribute of ["provides_voltage", "requires_voltage"] as const) {
    const circuitJson = voltageCompatibilityFixture()
    for (const element of circuitJson) {
      if (element.type === "source_port") delete element[attribute]
    }
    expect(checkSourcePinVoltageCompatibility(circuitJson)).toEqual([])
  }
})
