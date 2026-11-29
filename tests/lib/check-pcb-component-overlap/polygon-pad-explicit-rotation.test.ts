import { expect, test } from "bun:test"
import { checkPcbComponentOverlap } from "lib/check-pcb-components-overlap/checkPcbComponentOverlap"
import { polygonPadFixture } from "../../fixtures/polygon-pad-overlap"

test("an explicit polygon-pad rotation overrides the component rotation", () => {
  const { source, component, pad, hole } = polygonPadFixture()
  const horizontalPad = { ...pad, ccw_rotation: 0 }
  expect(
    checkPcbComponentOverlap([
      source,
      component,
      horizontalPad,
      { ...hole, x: 4, y: 4 },
    ]),
  ).toHaveLength(1)
  expect(
    checkPcbComponentOverlap([source, component, horizontalPad, hole]),
  ).toHaveLength(0)
})
