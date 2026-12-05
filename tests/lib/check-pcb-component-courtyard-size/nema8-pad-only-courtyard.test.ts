import { expect, test } from "bun:test"
import { checkPcbComponentCourtyardSize } from "../../../lib/check-pcb-component-courtyard-size"
import { component, courtyard, source } from "./fixtures"

test("detects the real NEMA8 pad-only courtyard despite matching copper", () => {
  const circuitJson = [source, component, courtyard]
  const beforeCheck = structuredClone(circuitJson)
  const warnings = checkPcbComponentCourtyardSize(circuitJson)
  expect(warnings).toHaveLength(1)
  expect(warnings[0].outside_area_mm2).toBeCloseTo(5.7591, 6)
  expect(warnings[0].message).toMatchInlineSnapshot(
    `"D_VM_TVS's physical body extends outside its bottom courtyard (5.76 mm² uncovered). Enlarge the courtyard to contain the full body envelope."`,
  )
  expect(warnings[0].message).not.toContain(component.pcb_component_id)
  expect(circuitJson).toEqual(beforeCheck)
})
