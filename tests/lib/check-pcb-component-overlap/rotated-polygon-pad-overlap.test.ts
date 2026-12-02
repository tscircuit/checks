import { expect, test } from "bun:test"
import { checkPcbComponentOverlap } from "lib/check-pcb-components-overlap/checkPcbComponentOverlap"
import { polygonPadFixture } from "../../fixtures/polygon-pad-overlap"

test("component rotation and the full polygon pad envelope reveal a real overlap", () => {
  const { source, component, pad, hole } = polygonPadFixture()
  const errors = checkPcbComponentOverlap([source, component, pad, hole])
  expect(errors).toHaveLength(1)
  expect(errors[0].pcb_plated_hole_ids).toEqual([pad.pcb_plated_hole_id])
  expect(errors[0].pcb_hole_ids).toEqual([hole.pcb_hole_id])
  expect(errors[0].message).toContain("unnamed through-hole pad")
  expect(errors[0].message).toContain("unnamed hole")
  expect(errors[0].message).not.toContain(pad.pcb_plated_hole_id)
  expect(errors[0].message).not.toContain(hole.pcb_hole_id)
})
