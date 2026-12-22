import { expect, test } from "bun:test"
import type { AnyCircuitElement } from "circuit-json"
import { checkPcbTracesOutOfBoard } from "lib/check-trace-out-of-board/checkTraceOutOfBoard"

test("detects wholly off-board traces and wire-to-via segments while allowing exact legal clearance", () => {
  const circuitJson: AnyCircuitElement[] = [
    {
      type: "pcb_board",
      pcb_board_id: "b1",
      center: { x: 0, y: 0 },
      width: 10,
      height: 10,
      thickness: 1.6,
      num_layers: 2,
      material: "fr4",
      min_board_edge_clearance: 0.2,
    },
    {
      type: "pcb_trace",
      pcb_trace_id: "trace_wholly_outside",
      route: [
        { route_type: "wire", x: 8, y: -2, width: 0.2, layer: "top" },
        { route_type: "wire", x: 8, y: 2, width: 0.2, layer: "top" },
      ],
    },
    {
      type: "pcb_trace",
      pcb_trace_id: "trace_wire_to_via_outside",
      route: [
        { route_type: "wire", x: 0, y: 0, width: 0.2, layer: "top" },
        {
          route_type: "via",
          x: 6,
          y: 0,
          from_layer: "top",
          to_layer: "bottom",
        },
      ],
    },
    {
      type: "pcb_trace",
      pcb_trace_id: "trace_exact_clearance",
      route: [
        { route_type: "wire", x: 4.7, y: -1, width: 0.2, layer: "top" },
        { route_type: "wire", x: 4.7, y: 1, width: 0.2, layer: "top" },
      ],
    },
  ]

  const errors = checkPcbTracesOutOfBoard(circuitJson)
  const flaggedTraceIds = errors.map((e) => e.pcb_trace_id)

  expect(flaggedTraceIds).toContain("trace_wholly_outside")
  expect(flaggedTraceIds).toContain("trace_wire_to_via_outside")
  expect(flaggedTraceIds).not.toContain("trace_exact_clearance")
  for (const err of errors) {
    expect(err.message).not.toContain(err.pcb_trace_id)
  }
})
