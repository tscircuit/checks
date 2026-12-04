import { describe, expect, test } from "bun:test"
import type { AnyCircuitElement, PCBKeepout, PcbTrace } from "circuit-json"
import { checkEachPcbTraceNonOverlapping } from "lib/check-each-pcb-trace-non-overlapping/check-each-pcb-trace-non-overlapping"

const makeWireTrace = ({
  id,
  x1,
  y1,
  x2,
  y2,
  width = 0.15,
  layer = "top",
}: {
  id: string
  x1: number
  y1: number
  x2: number
  y2: number
  width?: number
  layer?: "top" | "bottom"
}): PcbTrace => ({
  type: "pcb_trace",
  pcb_trace_id: id,
  route: [
    { route_type: "wire", x: x1, y: y1, width, layer },
    { route_type: "wire", x: x2, y: y2, width, layer },
  ],
})

describe("checkEachPcbTraceNonOverlapping keepout shape geometry", () => {
  test("circle keepout uses exact circle distance rather than AABB", () => {
    const circleKeepout: PCBKeepout = {
      type: "pcb_keepout",
      pcb_keepout_id: "keepout_circle",
      shape: "circle",
      center: { x: 0, y: 0 },
      radius: 2,
      layers: ["top"],
    }

    // Distance from (0,0) to (1.7,1.7) is ~2.404mm -> edge gap ~0.329mm > 0.1mm,
    // even though (1.7,1.7) sits inside the keepout's [-2, 2] x [-2, 2] AABB.
    const outsideCornerCircuit: AnyCircuitElement[] = [
      circleKeepout,
      makeWireTrace({
        id: "trace_outside_corner",
        x1: 1.7,
        y1: 1.7,
        x2: 3,
        y2: 1.7,
      }),
    ]
    expect(checkEachPcbTraceNonOverlapping(outsideCornerCircuit)).toHaveLength(
      0,
    )

    // Distance from (0,0) to (1.5,1.5) is ~2.121mm -> edge gap ~0.046mm < 0.1mm.
    const tooCloseCircuit: AnyCircuitElement[] = [
      circleKeepout,
      makeWireTrace({
        id: "trace_too_close",
        x1: 1.5,
        y1: 1.5,
        x2: 3,
        y2: 1.5,
      }),
    ]
    const tooCloseErrors = checkEachPcbTraceNonOverlapping(tooCloseCircuit)
    expect(tooCloseErrors).toHaveLength(1)
    expect(tooCloseErrors[0]!.type).toBe("pcb_trace_error")
    expect(tooCloseErrors[0]!.message).toContain("gap: 0.046mm")
    expect(tooCloseErrors[0]!.center!.x).toBeCloseTo(1.4306, 2)
    expect(tooCloseErrors[0]!.center!.y).toBeCloseTo(1.4306, 2)

    // Crossing through the circle center.
    const crossingCircuit: AnyCircuitElement[] = [
      circleKeepout,
      makeWireTrace({ id: "trace_crossing", x1: -3, y1: 0, x2: 3, y2: 0 }),
    ]
    const crossingErrors = checkEachPcbTraceNonOverlapping(crossingCircuit)
    expect(crossingErrors).toHaveLength(1)
    expect(crossingErrors[0]!.type).toBe("pcb_trace_error")
    expect(crossingErrors[0]!.message).toContain("overlaps with")
    expect(crossingErrors[0]!.center!.x).toBeCloseTo(0, 6)
    expect(crossingErrors[0]!.center!.y).toBeCloseTo(0, 6)

    // Strictly contained inside the circle keepout.
    const insideCircuit: AnyCircuitElement[] = [
      circleKeepout,
      makeWireTrace({
        id: "trace_inside",
        x1: -0.5,
        y1: 0.2,
        x2: 0.5,
        y2: 0.2,
      }),
    ]
    const insideErrors = checkEachPcbTraceNonOverlapping(insideCircuit)
    expect(insideErrors).toHaveLength(1)
    expect(insideErrors[0]!.type).toBe("pcb_trace_error")
    expect(insideErrors[0]!.message).toContain("overlaps with")
    expect(
      Math.hypot(insideErrors[0]!.center!.x, insideErrors[0]!.center!.y),
    ).toBeLessThan(2)
  })

  test("concave outline keepout uses exact polygon geometry rather than AABB", () => {
    const lShapeKeepout: PCBKeepout = {
      type: "pcb_keepout",
      pcb_keepout_id: "keepout_l_shape",
      shape: "outline",
      stroke_width: 0.1,
      outline: [
        { x: 0, y: 0 },
        { x: 4, y: 0 },
        { x: 4, y: 1 },
        { x: 1, y: 1 },
        { x: 1, y: 4 },
        { x: 0, y: 4 },
      ],
      layers: ["top"],
    }

    // Trace in the concave notch [1, 4] x [1, 4] is inside the AABB but ~1.5mm outside polygon.
    const inNotchCircuit: AnyCircuitElement[] = [
      lShapeKeepout,
      makeWireTrace({
        id: "trace_in_notch",
        x1: 2.5,
        y1: 2.5,
        x2: 3.5,
        y2: 3.5,
      }),
    ]
    expect(checkEachPcbTraceNonOverlapping(inNotchCircuit)).toHaveLength(0)

    // Trace outside vertical arm within 0.1mm clearance: x=1.12, halfWidth=0.075 -> gap=0.045mm.
    const nearEdgeCircuit: AnyCircuitElement[] = [
      lShapeKeepout,
      makeWireTrace({
        id: "trace_near_edge",
        x1: 1.12,
        y1: 2,
        x2: 1.12,
        y2: 3,
      }),
    ]
    const nearEdgeErrors = checkEachPcbTraceNonOverlapping(nearEdgeCircuit)
    expect(nearEdgeErrors).toHaveLength(1)
    expect(nearEdgeErrors[0]!.type).toBe("pcb_trace_error")
    expect(nearEdgeErrors[0]!.message).toContain("gap: 0.045mm")
    expect(nearEdgeErrors[0]!.center!.x).toBeCloseTo(1.0225, 3)

    // Trace crossing the bottom arm.
    const crossingCircuit: AnyCircuitElement[] = [
      lShapeKeepout,
      makeWireTrace({
        id: "trace_crossing_arm",
        x1: 0.5,
        y1: -1,
        x2: 0.5,
        y2: 2,
      }),
    ]
    const crossingErrors = checkEachPcbTraceNonOverlapping(crossingCircuit)
    expect(crossingErrors).toHaveLength(1)
    expect(crossingErrors[0]!.message).toContain("overlaps with")
    expect(crossingErrors[0]!.center!.x).toBeCloseTo(0.5, 6)
    expect(crossingErrors[0]!.center!.y).toBeCloseTo(0, 6)

    // Trace strictly contained inside the vertical arm.
    const insideArmCircuit: AnyCircuitElement[] = [
      lShapeKeepout,
      makeWireTrace({ id: "trace_inside_arm", x1: 0.3, y1: 2, x2: 0.7, y2: 3 }),
    ]
    const insideArmErrors = checkEachPcbTraceNonOverlapping(insideArmCircuit)
    expect(insideArmErrors).toHaveLength(1)
    expect(insideArmErrors[0]!.message).toContain("overlaps with")
    expect(insideArmErrors[0]!.center!.x).toBeCloseTo(0.5, 6)
    expect(insideArmErrors[0]!.center!.y).toBeCloseTo(2.5, 6)
  })

  test("advisory warning_only circle and outline keepouts respect exact shape geometry", () => {
    const advisoryCircle: PCBKeepout = {
      type: "pcb_keepout",
      pcb_keepout_id: "keepout_advisory_circle",
      shape: "circle",
      center: { x: 0, y: 0 },
      radius: 2,
      layers: ["top"],
      warning_only: true,
      description: "RF antenna keepout",
    }
    const advisoryOutline: PCBKeepout = {
      type: "pcb_keepout",
      pcb_keepout_id: "keepout_advisory_outline",
      shape: "outline",
      stroke_width: 0.1,
      outline: [
        { x: 10, y: 0 },
        { x: 14, y: 0 },
        { x: 14, y: 1 },
        { x: 11, y: 1 },
        { x: 11, y: 4 },
        { x: 10, y: 4 },
      ],
      layers: ["top"],
      warning_only: true,
    }

    // Both traces lie inside AABBs but strictly outside the actual shapes -> 0 warnings.
    expect(
      checkEachPcbTraceNonOverlapping([
        advisoryCircle,
        advisoryOutline,
        makeWireTrace({
          id: "trace_clear_circle",
          x1: 1.7,
          y1: 1.7,
          x2: 3,
          y2: 1.7,
        }),
        makeWireTrace({
          id: "trace_clear_outline",
          x1: 12.5,
          y1: 2.5,
          x2: 13.5,
          y2: 3.5,
        }),
      ]),
    ).toHaveLength(0)

    // Both traces violate actual shapes -> 2 advisory warnings, no hard errors.
    const warnings = checkEachPcbTraceNonOverlapping([
      advisoryCircle,
      advisoryOutline,
      makeWireTrace({ id: "trace_hit_circle", x1: -1, y1: 0, x2: 1, y2: 0 }),
      makeWireTrace({
        id: "trace_hit_outline",
        x1: 10.5,
        y1: 2,
        x2: 10.5,
        y2: 3,
      }),
    ])
    expect(warnings).toHaveLength(2)
    expect(
      warnings.every((w) => w.type === "pcb_keepout_overlap_warning"),
    ).toBe(true)
  })
})
