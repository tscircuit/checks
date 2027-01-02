import { expect, test } from "bun:test"
import type { PcbTrace, SourceTrace } from "circuit-json"
import { checkEachPcbTraceNonOverlapping } from "lib/check-each-pcb-trace-non-overlapping/check-each-pcb-trace-non-overlapping"

const trace = (
  id: string,
  [x1, y1]: [number, number],
  [x2, y2]: [number, number],
  width = 0.8,
  layer: "top" | "bottom" = "top",
): PcbTrace => ({
  type: "pcb_trace",
  pcb_trace_id: `pcb_trace_${id}`,
  source_trace_id: `source_trace_${id}`,
  route: [
    { route_type: "wire", x: x1, y: y1, width, layer },
    { route_type: "wire", x: x2, y: y2, width, layer },
  ],
})

const sources: SourceTrace[] = ["Supply", "Return"].map((name, i) => ({
  type: "source_trace",
  source_trace_id: `source_trace_${i}`,
  display_name: name,
  connected_source_port_ids: [],
  connected_source_net_ids: [],
}))

test("translating two overlapping traces across index cells preserves the short", () => {
  // Two 0.8 mm traces on a 0.75 mm pitch share 0.05 mm of copper.
  for (const y of [0.01, 0.25, -0.55]) {
    const a = trace("0", [-4, y], [4, y])
    const b = trace("1", [-4, y + 0.75], [4, y + 0.75])
    const errors = checkEachPcbTraceNonOverlapping([...sources, a, b])
    expect(errors).toHaveLength(1)
    expect(errors[0]?.message).toContain("Supply")
    expect(errors[0]?.message).toContain("Return")
    expect(errors[0]?.message).toContain("accidental contact")
  }
})

test("the index includes both round ends when checking clearance", () => {
  const a = trace("0", [-4, 0], [0.25, 0])
  const b = trace("1", [1.1, 0], [4, 0])
  const errors = checkEachPcbTraceNonOverlapping([b, a], { minClearance: 0.1 })
  expect(errors).toHaveLength(1)
  expect(errors[0]?.message).toContain("gap: 0.050mm")
  expect(errors[0]?.message).not.toContain("pcb_trace_")
  expect(errors[0]?.message).not.toContain("source_trace_")
})

test("separate diagonal round ends use their actual gap in a shared bucket", () => {
  // Both centerlines lie on y = x + 0.2. The closest endpoints differ
  // by 0.5 mm on each axis, so their distance is sqrt(0.5) mm.
  const check = (width: number) =>
    checkEachPcbTraceNonOverlapping([
      trace("0", [-0.4, -0.2], [-0.2, 0], width),
      trace("1", [0.3, 0.5], [0.7, 0.9], width),
    ])
  expect(check(0.5)).toEqual([])
  expect(check(0.65)[0]?.message).toContain("gap: 0.057mm")
  expect(check(0.75)[0]?.message).toContain("accidental contact")
})

test("nearby copper still respects exact separation, layers and net ownership", () => {
  const a = trace("0", [-4, 0.25], [4, 0.25])
  for (const b of [
    trace("1", [-4, 1.17], [4, 1.17]),
    trace("1", [-4, 1], [4, 1], 0.8, "bottom"),
    { ...trace("1", [-4, 1], [4, 1]), source_trace_id: a.source_trace_id },
  ]) {
    expect(checkEachPcbTraceNonOverlapping([a, b])).toEqual([])
  }
})
