import { expect, test } from "bun:test"
import {
  createPcbElementOverlapChecker,
  doPcbElementsOverlap,
} from "lib/check-pcb-components-overlap/doPcbElementsOverlap"
import { checkPcbComponentOverlap } from "lib/check-pcb-components-overlap/checkPcbComponentOverlap"
import { polygonPadFixture } from "../../fixtures/polygon-pad-overlap"

test("rotated polygon bounds use the copper envelope and reject a clear hole", () => {
  const { source, component, pad, hole } = polygonPadFixture()
  const clearHole = { ...hole, x: 4, y: 4 }
  const circuit = [source, component, pad, hole, clearHole]
  const checker = createPcbElementOverlapChecker(circuit)
  const bounds = checker.getBounds([pad])!
  expect(bounds.minX).toBeCloseTo(2.8, 9)
  expect(bounds.maxX).toBeCloseTo(3.2, 9)
  expect(bounds.minY).toBeCloseTo(2, 9)
  expect(bounds.maxY).toBeCloseTo(6, 9)
  expect(checker.doElementsOverlap(pad, clearHole)).toBe(false)
  expect(checker.doElementsOverlap(clearHole, pad)).toBe(false)
  expect(doPcbElementsOverlap(pad, hole, circuit)).toBe(true)
  expect(
    checkPcbComponentOverlap([source, component, pad, clearHole]),
  ).toHaveLength(0)
})
