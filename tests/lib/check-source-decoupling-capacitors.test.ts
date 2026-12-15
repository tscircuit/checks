import { expect, test } from "bun:test"
import {
  checkSourceDecouplingCapacitors,
  runAllNetlistChecks,
} from "../../index"
import {
  decouplingCapacitorFixture,
  addDecouplingCapacitor,
} from "../fixtures/decoupling-capacitor"

test("existing decoupling intent warns in normal netlist checks and clears after connecting a capacitor", async () => {
  const circuit = decouplingCapacitorFixture()
  const [warning] = checkSourceDecouplingCapacitors(circuit)
  expect(warning).toMatchObject({
    warning_type: "source_firmware_compatibility_warning",
    rule: "required_capacitor_missing",
  })
  expect(warning?.message).toContain("U1.VREF")
  expect(warning).not.toHaveProperty("error_type")
  expect(
    (await runAllNetlistChecks(circuit)).some(
      (finding) => finding.type === warning?.type,
    ),
  ).toBe(true)
  addDecouplingCapacitor(circuit)
  expect(checkSourceDecouplingCapacitors(circuit)).toEqual([])
})
