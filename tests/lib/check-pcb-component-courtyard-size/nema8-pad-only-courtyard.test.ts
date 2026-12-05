import { expect, test } from "bun:test"
import { checkPcbComponentCourtyardSize } from "../../../lib/check-pcb-component-courtyard-size"
import { component, courtyard, source } from "./fixtures"

test("detects the real NEMA8 pad-only courtyard despite matching copper", () => {
  const warnings = checkPcbComponentCourtyardSize([
    source,
    component,
    courtyard,
  ])
  expect(warnings).toHaveLength(1)
  expect(warnings[0].outside_area_mm2).toBeCloseTo(5.7591, 6)
  expect(warnings[0].message).toContain("D_VM_TVS")
  expect(warnings[0].message).toContain("bottom")
  expect(warnings[0].message).not.toContain(component.pcb_component_id)
})
