import { expect, test } from "bun:test"
import { checkPcbRoutingConstraints } from "../../lib/check-pcb-routing-constraints"
import { ddrScenario } from "../fixtures/ddr-routing-constraint-visual"

test("DDR spacing errors report how far the tuning bulge is from DQ0 at its closest", () => {
  // The coupon's bulge comes within 0.2 mm (centerline) of DQ0.
  for (const rule of [
    "pcb_trace_spacing",
    "pcb_spacing_to_other_signals",
  ] as const) {
    const spacings = checkPcbRoutingConstraints(
      ddrScenario(rule).changed.circuit,
    ).map((error) =>
      "actual_centerline_spacing" in error
        ? error.actual_centerline_spacing
        : undefined,
    )
    expect(spacings.length).toBeGreaterThan(0)
    for (const spacing of spacings) expect(spacing!).toBeCloseTo(0.2, 9)
  }
})
