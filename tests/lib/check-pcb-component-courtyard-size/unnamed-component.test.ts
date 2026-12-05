import { expect, test } from "bun:test"
import { checkPcbComponentCourtyardSize } from "../../../lib/check-pcb-component-courtyard-size"
import { component, courtyard, source } from "./fixtures"

test("retains a readable fallback when the component has no name", () => {
  const warnings = checkPcbComponentCourtyardSize([
    { ...source, name: "" },
    component,
    courtyard,
  ])
  expect(warnings).toHaveLength(1)
  expect(warnings[0].message).toMatchInlineSnapshot(
    `"unnamed component's physical body extends outside its bottom courtyard (5.76 mm² uncovered). Enlarge the courtyard to contain the full body envelope."`,
  )
  expect(warnings[0].message).not.toContain("pcb_component_1")
  expect(warnings[0].message).not.toContain("source_component_1")
})
