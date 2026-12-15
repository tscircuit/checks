import { expect, test } from "bun:test"
import { checkFirmwareCompatibility } from "../../index"
import { firmwareCompatibilityFixture } from "../fixtures/firmware-compatibility"

test("unnamed firmware diagnostics never expose database identifiers", () => {
  const circuitJson = firmwareCompatibilityFixture()
  for (const elm of circuitJson)
    if (elm.type === "source_component" || elm.type === "source_port")
      elm.name = ""
  const warnings = checkFirmwareCompatibility(circuitJson)
  expect(warnings.length).toBeGreaterThan(0)
  expect(warnings.map((warning) => warning.message).join(" ")).toContain(
    "unnamed component.unnamed pin",
  )
  expect(warnings.map((warning) => warning.message).join(" ")).not.toMatch(
    /source_(?:component|port)_/,
  )
})
