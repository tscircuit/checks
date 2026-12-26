import { expect, test } from "bun:test"
import type { AnyCircuitElement, PcbTraceRoutePoint } from "circuit-json"
import { checkEachPcbTraceNonOverlapping } from "lib/check-each-pcb-trace-non-overlapping/check-each-pcb-trace-non-overlapping"

test("reports the worst violation between two traces regardless of route vertex order", () => {
  const powerRoute: PcbTraceRoutePoint[] = [
    // Segment 0: approaches signal trace with 0.08mm edge-to-edge gap
    // (centerlines 0.18mm apart, trace widths 0.10mm each)
    { route_type: "wire", x: 0, y: 0.18, width: 0.1, layer: "top" },
    { route_type: "wire", x: 2, y: 0.18, width: 0.1, layer: "top" },
    // Segment 1-2: turns down and crosses the signal trace at (3, 0)
    { route_type: "wire", x: 3, y: 0.5, width: 0.1, layer: "top" },
    { route_type: "wire", x: 3, y: -0.5, width: 0.1, layer: "top" },
  ]

  const signalRoute: PcbTraceRoutePoint[] = [
    { route_type: "wire", x: 0, y: 0, width: 0.1, layer: "top" },
    { route_type: "wire", x: 4, y: 0, width: 0.1, layer: "top" },
  ]

  for (const direction of ["forward", "reverse"] as const) {
    const circuitJson: AnyCircuitElement[] = [
      {
        type: "source_net",
        source_net_id: "net_vcc",
        name: "VCC_1V8",
        member_source_group_ids: [],
      },
      {
        type: "source_net",
        source_net_id: "net_sda",
        name: "SDA",
        member_source_group_ids: [],
      },
      {
        type: "source_trace",
        source_trace_id: "source_trace_vcc",
        display_name: "VCC_1V8",
        connected_source_port_ids: [],
        connected_source_net_ids: ["net_vcc"],
      },
      {
        type: "source_trace",
        source_trace_id: "source_trace_sda",
        display_name: "SDA",
        connected_source_port_ids: [],
        connected_source_net_ids: ["net_sda"],
      },
      {
        type: "pcb_trace",
        pcb_trace_id: "pcb_trace_vcc",
        source_trace_id: "source_trace_vcc",
        route: direction === "forward" ? powerRoute : [...powerRoute].reverse(),
      },
      {
        type: "pcb_trace",
        pcb_trace_id: "pcb_trace_sda",
        source_trace_id: "source_trace_sda",
        route: signalRoute,
      },
    ]

    const errors = checkEachPcbTraceNonOverlapping(circuitJson, {
      minClearance: 0.15,
    })

    expect(errors).toHaveLength(1)
    expect(errors[0]?.type).toBe("pcb_trace_error")
    expect(errors[0]?.message).toBe(
      "PCB trace VCC_1V8 overlaps with SDA (accidental contact)",
    )
    expect(errors[0]?.center?.x).toBeCloseTo(3, 5)
    expect(errors[0]?.center?.y).toBeCloseTo(0, 5)
  }

  // Also verify tighter positive clearance beats a wider earlier clearance
  // (using unnamed traces as well)
  const closeThenCloserRoute: PcbTraceRoutePoint[] = [
    // Segment 0: gap = 0.22 - 0.10 = 0.12mm
    { route_type: "wire", x: 0, y: 0.22, width: 0.1, layer: "top" },
    { route_type: "wire", x: 1, y: 0.22, width: 0.1, layer: "top" },
    // Segment 1-2: gap = 0.13 - 0.10 = 0.03mm
    { route_type: "wire", x: 2, y: 0.13, width: 0.1, layer: "top" },
    { route_type: "wire", x: 3, y: 0.13, width: 0.1, layer: "top" },
  ]

  for (const direction of ["forward", "reverse"] as const) {
    const circuitJson: AnyCircuitElement[] = [
      {
        type: "pcb_trace",
        pcb_trace_id: "trace_a",
        route:
          direction === "forward"
            ? closeThenCloserRoute
            : [...closeThenCloserRoute].reverse(),
      },
      {
        type: "pcb_trace",
        pcb_trace_id: "trace_b",
        route: signalRoute,
      },
    ]

    const errors = checkEachPcbTraceNonOverlapping(circuitJson, {
      minClearance: 0.15,
    })

    expect(errors).toHaveLength(1)
    expect(errors[0]?.message).toBe(
      "PCB trace unnamed trace is too close to unnamed trace (gap: 0.030mm)",
    )
    expect(errors[0]?.center?.x).toBeGreaterThanOrEqual(2)
  }
})
