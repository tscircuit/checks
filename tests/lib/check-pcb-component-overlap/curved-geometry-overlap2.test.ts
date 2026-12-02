import { expect, test } from "bun:test"
import { doPcbElementsOverlap } from "lib/check-pcb-components-overlap/doPcbElementsOverlap"
import {
  shimFiducial,
  headerSlot,
} from "../../fixtures/curved-overlap-geometry"

test("a fiducial clears the rounded end of a plated header slot", () => {
  expect(doPcbElementsOverlap(shimFiducial, headerSlot)).toBe(false)
  expect(doPcbElementsOverlap(headerSlot, shimFiducial)).toBe(false)
})
