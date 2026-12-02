import { expect, test } from "bun:test"
import { doPcbElementsOverlap } from "lib/check-pcb-components-overlap/doPcbElementsOverlap"
import { fiducial, mountingHole } from "../../fixtures/curved-overlap-geometry"

test("fully contained geometry still overlaps without boundary crossings", () => {
  expect(
    doPcbElementsOverlap({ ...fiducial, x: 10.16, y: -10.16 }, mountingHole),
  ).toBe(true)
})
