import { expect, test } from "bun:test"
import { checkFirmwareCompatibility } from "../../index"
import { firmwareCompatibilityFixture } from "../fixtures/firmware-compatibility"

test("unnamed firmware diagnostics never expose database identifiers", () => {
  const circuitJson = firmwareCompatibilityFixture()
  for (const elm of circuitJson)
    if (elm.type === "source_component" || elm.type === "source_port")
      elm.name = ""
  const errors = checkFirmwareCompatibility(circuitJson)
  expect(errors.length).toBeGreaterThan(0)
  expect(errors.map((error) => error.message).join(" ")).toContain(
    "unnamed component.unnamed pin",
  )
  expect(errors.map((error) => error.message).join(" ")).not.toMatch(
    /source_(?:component|port)_/,
  )
})
