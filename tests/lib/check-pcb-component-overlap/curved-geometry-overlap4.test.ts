import { expect, test } from "bun:test"
import { doPcbElementsOverlap } from "lib/check-pcb-components-overlap/doPcbElementsOverlap"
import {
  shimFiducial,
  headerSlot,
} from "../../fixtures/curved-overlap-geometry"

test("actual circle and plated-slot collisions still overlap", () => {
  expect(doPcbElementsOverlap(shimFiducial, { ...headerSlot, x: 0 })).toBe(true)
})
