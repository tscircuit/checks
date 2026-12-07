import { expect, test } from "bun:test"
import type { AnyCircuitElement } from "circuit-json"
import {
  checkCopperToCutoutClearance,
  type PcbCopperCutoutClearanceError,
} from "../../lib/check-copper-to-cutout-clearance"

test("reports worst-case clearance across layers for a multi-layer trace", () => {
  const circuitJson: AnyCircuitElement[] = [
    {
      type: "pcb_board",
      pcb_board_id: "pcb_board_1",
      center: { x: 0, y: 0 },
      width: 10,
      height: 10,
      thickness: 1.6,
      num_layers: 2,
      material: "fr4",
      min_board_edge_clearance: 0.5,
    },
    {
      type: "pcb_cutout",
      pcb_cutout_id: "pcb_cutout_1",
      shape: "rect",
      center: { x: 0, y: 0 },
      width: 2,
      height: 1,
    },
    {
      type: "pcb_trace",
      pcb_trace_id: "pcb_trace_1",
      route: [
        { route_type: "wire", x: -3, y: 0.8, width: 0.2, layer: "top" },
        { route_type: "wire", x: 3, y: 0.8, width: 0.2, layer: "top" },
        {
          route_type: "via",
          x: 3,
          y: 0.8,
          from_layer: "top",
          to_layer: "bottom",
        },
        { route_type: "wire", x: 3, y: 0.8, width: 0.2, layer: "bottom" },
        { route_type: "wire", x: 3, y: 0, width: 0.2, layer: "bottom" },
        { route_type: "wire", x: -3, y: 0, width: 0.2, layer: "bottom" },
      ],
    },
  ]

  const errors = checkCopperToCutoutClearance(
    circuitJson,
  ) as PcbCopperCutoutClearanceError[]
  expect(errors).toHaveLength(1)
  expect(errors[0]?.actual_clearance).toBe(0)
  expect(errors[0]?.minimum_clearance).toBe(0.5)
  expect(errors[0]?.message).toContain("measured 0.000mm, required 0.500mm")
})
