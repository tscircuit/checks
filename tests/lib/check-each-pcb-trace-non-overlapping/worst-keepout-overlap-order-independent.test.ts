import { expect, test } from "bun:test"
import type { AnyCircuitElement, PcbTraceRoutePoint } from "circuit-json"
import { checkEachPcbTraceNonOverlapping } from "lib/check-each-pcb-trace-non-overlapping/check-each-pcb-trace-non-overlapping"

test("reports trace-keepout contact instead of an earlier clearance gap regardless of route order", () => {
  // Keepout spans x: [0, 2], y: [0, 2]
  // Segment 0 runs at y = -0.13 with width 0.1 -> edge-to-keepout gap = 0.08mm (< 0.15mm)
  // Segment 1-2 turns into the keepout and crosses through its interior (gap <= 0)
  const route: PcbTraceRoutePoint[] = [
    { route_type: "wire", x: 0, y: -0.13, width: 0.1, layer: "top" },
    { route_type: "wire", x: 1, y: -0.13, width: 0.1, layer: "top" },
    { route_type: "wire", x: 1.5, y: -0.5, width: 0.1, layer: "top" },
    { route_type: "wire", x: 1.5, y: 1, width: 0.1, layer: "top" },
  ]

  for (const direction of ["forward", "reverse"] as const) {
    const circuitJson: AnyCircuitElement[] = [
      {
        type: "pcb_trace",
        pcb_trace_id: "trace_sig",
        route: direction === "forward" ? route : [...route].reverse(),
      },
      {
        type: "pcb_keepout",
        pcb_keepout_id: "keepout_rf",
        shape: "rect",
        center: { x: 1, y: 1 },
        width: 2,
        height: 2,
        layers: ["top"],
      },
    ]

    const errors = checkEachPcbTraceNonOverlapping(circuitJson, {
      minClearance: 0.15,
    })

    expect(errors).toHaveLength(1)
    expect(errors[0]?.type).toBe("pcb_trace_error")
    expect(errors[0]?.message).toContain("accidental contact")
    expect(errors[0]?.message).not.toContain("gap:")
    expect(errors[0]?.center?.x).toBeCloseTo(1.5, 5)
    expect(errors[0]?.center?.y).toBeGreaterThanOrEqual(0)
  }
})
