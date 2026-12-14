import { expect, test } from "bun:test"
import { any_circuit_element } from "circuit-json"
import { checkFirmwareCompatibility, runAllNetlistChecks } from "../../index"
import {
  addReferenceCapacitor,
  firmwareCompatibilityFixture,
} from "../fixtures/firmware-compatibility"

test("MSPM0 reference capacitor is checked by both firmware and normal netlist checks", async () => {
  const circuitJson = firmwareCompatibilityFixture()
  expect(
    checkFirmwareCompatibility(circuitJson).map((error) => error.rule),
  ).toEqual(["required_capacitor_missing"])
  expect(
    (await runAllNetlistChecks(circuitJson)).some(
      (error) => error.type === "source_firmware_compatibility_error",
    ),
  ).toBe(true)
  addReferenceCapacitor(circuitJson)
  expect(checkFirmwareCompatibility(circuitJson)).toEqual([])
  expect(
    checkFirmwareCompatibility(
      circuitJson.map((elm) =>
        any_circuit_element.parse(JSON.parse(JSON.stringify(elm))),
      ),
    ),
  ).toEqual([])
})
