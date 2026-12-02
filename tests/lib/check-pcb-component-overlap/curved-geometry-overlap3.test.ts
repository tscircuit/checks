import { expect, test } from "bun:test"
import { doPcbElementsOverlap } from "lib/check-pcb-components-overlap/doPcbElementsOverlap"
import { fiducial, mountingHole } from "../../fixtures/curved-overlap-geometry"

test("actual circle and hole collisions still overlap", () => {
  expect(
    doPcbElementsOverlap(fiducial, { ...mountingHole, x: 11.8, y: -11.8 }),
  ).toBe(true)
})
