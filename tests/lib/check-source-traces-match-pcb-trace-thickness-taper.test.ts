import { expect, test } from "bun:test"
import type { AnyCircuitElement, PcbTrace } from "circuit-json"
import { checkSourceTracesMatchPcbTraceThickness as check } from "lib/check-source-traces-match-pcb-trace-thickness"

function taperFixture({
  minThickness,
  length,
  startWidth,
  endWidth,
  mode,
  padSize,
}: {
  minThickness: number
  length: number
  startWidth: number
  endWidth: number
  mode: "linear" | "quadratic"
  padSize?: number
}): AnyCircuitElement[] {
  const elements: AnyCircuitElement[] = [
    {
      type: "source_trace",
      source_trace_id: "source_trace_0",
      connected_source_port_ids: ["source_port_0", "source_port_1"],
      connected_source_net_ids: [],
      min_trace_thickness: minThickness,
    },
    {
      type: "pcb_port",
      pcb_port_id: "pcb_port_0",
      source_port_id: "source_port_0",
      pcb_component_id: "pcb_component_0",
      x: 0,
      y: 0,
      layers: ["top"],
    },
    {
      type: "pcb_port",
      pcb_port_id: "pcb_port_1",
      source_port_id: "source_port_1",
      pcb_component_id: "pcb_component_1",
      x: length,
      y: 0,
      layers: ["top"],
    },
    {
      type: "pcb_trace",
      pcb_trace_id: "pcb_trace_0",
      source_trace_id: "source_trace_0",
      route: [
        {
          route_type: "wire",
          x: 0,
          y: 0,
          width: startWidth,
          start_width: startWidth,
          end_width: endWidth,
          width_interpolation_mode: mode,
          layer: "top",
          ...(padSize !== undefined ? { start_pcb_port_id: "pcb_port_0" } : {}),
        },
        {
          route_type: "wire",
          x: length,
          y: 0,
          width: endWidth,
          layer: "top",
          ...(padSize !== undefined ? { end_pcb_port_id: "pcb_port_1" } : {}),
        },
      ],
    } satisfies PcbTrace,
  ]
  if (padSize !== undefined) {
    elements.push({
      type: "pcb_smtpad",
      pcb_smtpad_id: "pcb_smtpad_0",
      pcb_component_id: "pcb_component_0",
      pcb_port_id: "pcb_port_0",
      shape: "rect",
      x: 0,
      y: 0,
      width: padSize,
      height: padSize,
      layer: "top",
    })
  }
  return elements
}

test("detects linear wire tapers that drop below min_trace_thickness", () => {
  const full = check(
    taperFixture({
      minThickness: 0.5,
      length: 10,
      startWidth: 0.5,
      endWidth: 0.15,
      mode: "linear",
    }),
  )
  expect(full).toHaveLength(1)
  expect(full[0]!.center).toEqual({ x: 5, y: 0 })
  expect(full[0]!.message).toContain("actual: 0.15mm")

  const partial = check(
    taperFixture({
      minThickness: 0.5,
      length: 10,
      startWidth: 0.8,
      endWidth: 0.2,
      mode: "linear",
    }),
  )
  expect(partial).toHaveLength(1)
  expect(partial[0]!.center).toEqual({ x: 7.5, y: 0 })
  expect(partial[0]!.message).toContain("actual: 0.2mm")
})

test("uses quadratic interpolation for quadratic wire tapers past the pad escape", () => {
  // Pad covers [0, 0.2] and maxPadNeckdownLength adds 0.8 -> exempt [0, 1.0] (t = 0.25).
  // Under linear interpolation width(0.25) = 0.4 (would pass).
  // Under quadratic interpolation width(0.25) = 0.2 + 0.8 * 0.0625 = 0.25,
  // and width reaches 0.4 at t = 0.5 (x = 2.0), so the deficient range is [1.0, 2.0].
  const warnings = check(
    taperFixture({
      minThickness: 0.4,
      length: 4,
      startWidth: 0.2,
      endWidth: 1.0,
      mode: "quadratic",
      padSize: 0.4,
    }),
    { maxPadNeckdownLength: 0.8 },
  )
  expect(warnings).toHaveLength(1)
  expect(warnings[0]!.center!.x).toBeCloseTo(1.5)
  expect(warnings[0]!.center!.y).toBeCloseTo(0)
  expect(warnings[0]!.message).toContain("actual: 0.25mm")
})

test("allows quadratic tapered pad escapes that reach min_trace_thickness inside the budget", () => {
  // Pad covers [0, 0.2] and maxPadNeckdownLength adds 1.8 -> exempt [0, 2.0] (t = 0.5).
  const warnings = check(
    taperFixture({
      minThickness: 0.4,
      length: 4,
      startWidth: 0.2,
      endWidth: 1.0,
      mode: "quadratic",
      padSize: 0.4,
    }),
    { maxPadNeckdownLength: 1.8 },
  )
  expect(warnings).toEqual([])
})
