import { expect, test } from "bun:test"
import type { AnyCircuitElement, PcbPlatedHole } from "circuit-json"
import { checkThroughPadLayerChanges } from "lib/check-through-pad-layer-changes"
import {
  createPad,
  createThroughPadTrace,
  createVia,
} from "../fixtures/through-pad-layer-change"

const platedHole: PcbPlatedHole = {
  type: "pcb_plated_hole",
  pcb_plated_hole_id: "pcb_plated_hole_gnd",
  shape: "circle",
  x: 0.1,
  y: 0,
  hole_diameter: 0.3,
  outer_diameter: 0.6,
  layers: ["top", "inner1", "inner2", "bottom"],
}

test("accepts only a barrel that both trace ends reach on their own layer", () => {
  const toInner = createThroughPadTrace("inner2")
  const toBottom = createThroughPadTrace("bottom")
  // The trace copper ends at x = 0.05 mm and the pads at x = 0.9 mm.
  const viaOnPads = createVia({ x: 0.6 })
  const cases: Record<string, [AnyCircuitElement[], errorCount: number]> = {
    "via at the trace end": [[toInner, createVia()], 0],
    "offset via that the trace overlaps": [[toInner, createVia({ x: 0.2 })], 0],
    "plated hole": [[toInner, platedHole], 0],
    "via beside the trace": [[toInner, createVia({ x: 0.24 })], 1],
    "blind via that stops short": [
      [toInner, createVia({ layers: ["top", "inner1"] })],
      1,
    ],
    "two blind vias that each reach one layer": [
      [
        toInner,
        createVia({ layers: ["top", "inner1"] }),
        createVia({ pcb_via_id: "pcb_via_low", layers: ["inner2", "bottom"] }),
      ],
      1,
    ],
    "via reached through pads on both layers": [
      [toBottom, createPad("top"), createPad("bottom"), viaOnPads],
      0,
    ],
    "via reached through a pad on one layer only": [
      [toInner, createPad("top"), viaOnPads],
      1,
    ],
  }
  const errorCounts = Object.entries(cases).map(([name, [circuitJson]]) => [
    name,
    checkThroughPadLayerChanges(circuitJson).length,
  ])
  expect(errorCounts).toEqual(
    Object.entries(cases).map(([name, [, errorCount]]) => [name, errorCount]),
  )
})
