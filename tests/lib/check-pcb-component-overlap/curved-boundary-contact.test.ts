import { expect, test } from "bun:test"
import { doPcbElementsOverlap } from "lib/check-pcb-components-overlap/doPcbElementsOverlap"
import { fiducial, mountingHole } from "../../fixtures/curved-overlap-geometry"

test("touching circular boundaries overlap while a positive gap remains clear", () => {
  const pad = { ...fiducial, x: 0, y: 0, radius: 1 }
  const hole = { ...mountingHole, x: 2, y: 0, hole_diameter: 2 }
  expect(doPcbElementsOverlap(pad, hole)).toBe(true)
  expect(doPcbElementsOverlap(hole, pad)).toBe(true)
  expect(doPcbElementsOverlap(pad, { ...hole, x: 2.00001 })).toBe(false)
  expect(doPcbElementsOverlap({ ...hole, x: 2.00001 }, pad)).toBe(false)
})
