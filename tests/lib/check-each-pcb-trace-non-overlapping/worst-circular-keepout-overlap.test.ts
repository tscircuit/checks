import { expect, test } from "bun:test"
import type { AnyCircuitElement, PcbTraceRoutePoint } from "circuit-json"
import { checkEachPcbTraceNonOverlapping } from "lib/check-each-pcb-trace-non-overlapping/check-each-pcb-trace-non-overlapping"

test("circular keepouts report the deepest contact in either routing direction", () => {
  // At (0.8, 0.8) the trace enters the bounding box but still clears
  // the circle by 0.081 mm. Only the vertical segment touches copper.
  const route: PcbTraceRoutePoint[] = [
    { route_type: "wire", x: 2, y: 0.8, width: 0.1, layer: "top" },
    { route_type: "wire", x: 0.8, y: 0.8, width: 0.1, layer: "top" },
    { route_type: "wire", x: 0.8, y: -0.2, width: 0.1, layer: "top" },
  ]

  for (const warningOnly of [false, true]) {
    for (const points of [route, [...route].reverse()]) {
      const circuit: AnyCircuitElement[] = [
        {
          type: "pcb_trace",
          pcb_trace_id: "signal_id",
          route: points,
        },
        {
          type: "pcb_keepout",
          pcb_keepout_id: "keepout_id",
          shape: "circle",
          center: { x: 0, y: 0 },
          radius: 1,
          layers: ["top"],
          warning_only: warningOnly,
        },
      ]

      const errors = checkEachPcbTraceNonOverlapping(circuit, {
        minClearance: 0.15,
      })
      expect(errors).toHaveLength(1)
      const error = errors[0]!
      expect(error.type).toBe(
        warningOnly ? "pcb_keepout_overlap_warning" : "pcb_trace_error",
      )
      expect(error.message).not.toContain("signal_id")
      expect(error.message).not.toContain("keepout_id")
      if (!warningOnly) expect(error.message).toContain("accidental contact")
      expect(error.center?.x).toBeCloseTo(0.8, 6)
      expect(error.center?.y).toBeCloseTo(0, 6)
    }
  }
})
