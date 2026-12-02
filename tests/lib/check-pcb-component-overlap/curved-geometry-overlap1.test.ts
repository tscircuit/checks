import { expect, test } from "bun:test"
import { doPcbElementsOverlap } from "lib/check-pcb-components-overlap/doPcbElementsOverlap"
import { fiducial, mountingHole } from "../../fixtures/curved-overlap-geometry"

test("a fiducial clears a mounting hole despite intersecting bounds", () => {
  expect(doPcbElementsOverlap(fiducial, mountingHole)).toBe(false)
  expect(doPcbElementsOverlap(mountingHole, fiducial)).toBe(false)
})
