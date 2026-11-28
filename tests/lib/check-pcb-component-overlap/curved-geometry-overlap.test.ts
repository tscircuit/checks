import { expect, test } from "bun:test"
import type { PcbHole, PcbPlatedHole, PcbSmtPad } from "circuit-json"
import { doPcbElementsOverlap } from "lib/check-pcb-components-overlap/doPcbElementsOverlap"

const fiducial: PcbSmtPad = {
  type: "pcb_smtpad",
  pcb_smtpad_id: "fiducial",
  shape: "circle",
  x: 11.938,
  y: -11.938,
  radius: 0.35,
  layer: "top",
}
const mountingHole: PcbHole = {
  type: "pcb_hole",
  pcb_hole_id: "mounting_hole",
  hole_shape: "circle",
  x: 10.16,
  y: -10.16,
  hole_diameter: 3.2,
}
const shimFiducial: PcbSmtPad = {
  ...fiducial,
  x: 0,
  y: 6.3754,
  radius: 0.3175,
}
const headerSlot: PcbPlatedHole = {
  type: "pcb_plated_hole",
  pcb_plated_hole_id: "header_slot",
  shape: "pill",
  x: -1.2573,
  y: 5.5296,
  outer_width: 2.286,
  outer_height: 1.27,
  hole_width: 2.032,
  hole_height: 1.016,
  ccw_rotation: 0,
  layers: ["top", "bottom"],
}

test("a fiducial clears a mounting hole despite intersecting bounds", () => {
  expect(doPcbElementsOverlap(fiducial, mountingHole)).toBe(false)
  expect(doPcbElementsOverlap(mountingHole, fiducial)).toBe(false)
})

test("a fiducial clears the rounded end of a plated header slot", () => {
  expect(doPcbElementsOverlap(shimFiducial, headerSlot)).toBe(false)
  expect(doPcbElementsOverlap(headerSlot, shimFiducial)).toBe(false)
})

test("actual circle and hole collisions still overlap", () => {
  expect(
    doPcbElementsOverlap(fiducial, { ...mountingHole, x: 11.8, y: -11.8 }),
  ).toBe(true)
})

test("actual circle and plated-slot collisions still overlap", () => {
  expect(doPcbElementsOverlap(shimFiducial, { ...headerSlot, x: 0 })).toBe(true)
})

test("fully contained geometry still overlaps without boundary crossings", () => {
  expect(
    doPcbElementsOverlap({ ...fiducial, x: 10.16, y: -10.16 }, mountingHole),
  ).toBe(true)
})
