import { expect, test } from "bun:test"
import type { AnyCircuitElement } from "circuit-json"
import { checkPcbTraceSelfShorts } from "../../index"

function circuit(points: number[][], width = 0.2): AnyCircuitElement[] {
  return [
    {
      type: "source_bus",
      source_bus_id: "bus",
      source_trace_ids: ["source"],
      max_length_skew: 1,
    },
    {
      type: "source_trace",
      source_trace_id: "source",
      connected_source_port_ids: [],
      connected_source_net_ids: [],
    },
    {
      type: "pcb_trace",
      pcb_trace_id: "trace",
      source_trace_id: "source",
      route: points.map(([x, y]) => ({
        route_type: "wire",
        x: x!,
        y: y!,
        width,
        layer: "top",
      })),
    },
  ]
}

test("allows a short adjacent 135-degree bend despite small raw cross product", () => {
  const points = [
    [0, 0],
    [1e-5, 0],
    [0, 1e-5],
  ]
  const [[ax, ay], [bx, by], [cx, cy]] = points
  const dot = (bx! - ax!) * (cx! - bx!) + (by! - ay!) * (cy! - by!)
  const cross = (bx! - ax!) * (cy! - by!) - (by! - ay!) * (cx! - bx!)
  // Keep this fixture sensitive to comparing raw cross product against 1e-9.
  expect(dot).toBeLessThan(0)
  expect(Math.abs(cross)).toBeLessThan(1e-9)
  expect(checkPcbTraceSelfShorts(circuit(points))).toEqual([])
})

test("detects a long adjacent diagonal retrace with sub-nanoradian rounding", () => {
  const points = [
    [0, 0],
    [20, 20],
    [0, 2e-10],
  ]
  const [[ax, ay], [bx, by], [cx, cy]] = points
  const dot = (bx! - ax!) * (cx! - bx!) + (by! - ay!) * (cy! - by!)
  const cross = (bx! - ax!) * (cy! - by!) - (by! - ay!) * (cx! - bx!)
  // Keep this fixture sensitive to comparing raw cross product against 1e-9.
  expect(dot).toBeLessThan(0)
  expect(Math.abs(cross)).toBeGreaterThan(1e-9)
  const errors = checkPcbTraceSelfShorts(circuit(points))
  expect(errors).toHaveLength(1)
  expect(errors[0]!.pcb_trace_error_id).toBe("self_short_trace")
})

test("detects a short exact 180-degree retrace", () => {
  const errors = checkPcbTraceSelfShorts(
    circuit([
      [0, 0],
      [1e-4, 0],
      [0, 0],
    ]),
  )
  expect(errors).toHaveLength(1)
  expect(errors[0]!.pcb_trace_error_id).toBe("self_short_trace")
})
