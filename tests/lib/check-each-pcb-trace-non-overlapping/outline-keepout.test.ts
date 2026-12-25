import { expect, test } from "bun:test"
import type { AnyCircuitElement } from "circuit-json"
import { checkEachPcbTraceNonOverlapping } from "lib/check-each-pcb-trace-non-overlapping/check-each-pcb-trace-non-overlapping"

test("trace clearance follows the diagonal edge of an outline keepout", () => {
  const circuit: AnyCircuitElement[] = [
    {
      type: "pcb_keepout",
      pcb_keepout_id: "triangle",
      shape: "outline",
      outline: [
        { x: 0, y: 0 },
        { x: 4, y: 0 },
        { x: 0, y: 4 },
      ],
      stroke_width: 0.1,
      layers: ["top"],
    },
    {
      type: "pcb_trace",
      pcb_trace_id: "trace",
      route: [
        { route_type: "wire", x: 2.2, y: 2.2, width: 0.2, layer: "top" },
        { route_type: "wire", x: 3, y: 2.2, width: 0.2, layer: "top" },
      ],
    },
  ]

  // The trace lies inside the bounding box, 0.183 mm outside the triangle.
  expect(
    checkEachPcbTraceNonOverlapping(circuit, { minClearance: 0.15 }),
  ).toEqual([])
  const errors = checkEachPcbTraceNonOverlapping(circuit, { minClearance: 0.2 })
  expect(errors).toHaveLength(1)
  expect(errors[0]?.message).toContain("gap: 0.183mm")
})
