import { expect, test } from "bun:test"
import { pointToSegmentDistance } from "@tscircuit/math-utils"
import type { AnyCircuitElement, PCBKeepout, PcbTrace } from "circuit-json"
import { convertCircuitJsonToPcbSvg } from "circuit-to-svg"
import { checkEachPcbTraceNonOverlapping } from "lib/check-each-pcb-trace-non-overlapping/check-each-pcb-trace-non-overlapping"

test("repro: audio-player VBUS trace falsely fails circular keepout clearance", async () => {
  // From the saved R10 routing trial of https://tscircuit.com/gokul/pocket-audio-player.
  // Preserve pcb_keepout_5 and points 20-21 of source_net_1_mst0_0 unchanged.
  // The public package is an older revision; this is a cropped local-trial route.
  const keepout: PCBKeepout = {
    type: "pcb_keepout",
    pcb_keepout_id: "pcb_keepout_5",
    description: "J1 circular keepout",
    shape: "circle",
    center: { x: -23.4100104, y: 28.390012 },
    radius: 0.625,
    layers: ["top", "bottom"],
    allow_placements: true,
  }
  const start = { x: -23.208161584621767, y: 27.512254112384007 }
  const end = { x: -22.91, y: 27.683 }
  const traceWidth = 0.15
  const minClearance = 0.15
  const trace: PcbTrace = {
    type: "pcb_trace",
    pcb_trace_id: "source_net_1_mst0_0",
    source_trace_id: "source_trace_vbus",
    route: [
      { route_type: "wire", ...start, width: traceWidth, layer: "top" },
      { route_type: "wire", ...end, width: traceWidth, layer: "top" },
    ],
  }
  const circuitJson: AnyCircuitElement[] = [
    {
      type: "source_trace",
      source_trace_id: "source_trace_vbus",
      display_name: "J1 VBUS",
      connected_source_port_ids: [],
      connected_source_net_ids: [],
    },
    keepout,
    trace,
  ]

  // Measure the actual circular boundary independently of the keepout checker.
  const actualGap =
    pointToSegmentDistance(keepout.center, start, end) -
    keepout.radius -
    traceWidth / 2
  expect(actualGap).toBeCloseTo(0.16201005656623996, 10)
  expect(actualGap).toBeGreaterThan(minClearance)

  const errors = checkEachPcbTraceNonOverlapping(circuitJson, {
    minClearance,
  })
  // Record the current false positive. The physically correct result is [].
  expect(errors).toHaveLength(1)
  expect(errors[0]).toMatchObject({
    type: "pcb_trace_error",
    pcb_trace_id: trace.pcb_trace_id,
  })
  expect(errors[0]!.message).toContain("gap: 0.007mm")

  // A real square with these bounds should fail: its corner is closer.
  const rectangle: PCBKeepout = {
    type: "pcb_keepout",
    pcb_keepout_id: keepout.pcb_keepout_id,
    description: keepout.description,
    shape: "rect",
    center: keepout.center,
    width: keepout.radius * 2,
    height: keepout.radius * 2,
    layers: keepout.layers,
  }
  const rectangleErrors = checkEachPcbTraceNonOverlapping([rectangle, trace], {
    minClearance,
  })
  expect(rectangleErrors).toHaveLength(1)
  expect(rectangleErrors[0]!.message).toContain("gap: 0.007mm")

  const annotations: AnyCircuitElement[] = [
    {
      type: "pcb_note_rect",
      pcb_note_rect_id: "keepout_bounds_annotation",
      center: keepout.center,
      width: keepout.radius * 2,
      height: keepout.radius * 2,
      layer: "top",
      stroke_width: 0.008,
      is_filled: false,
      has_stroke: true,
      is_stroke_dashed: true,
      color: "#666666",
    },
    ...[
      { text: "Pocket audio player: J1 VBUS", y: 29.8 },
      {
        text: `Required gap: ${minClearance.toFixed(3)} mm | actual: ${actualGap.toFixed(3)} mm`,
        y: 29.55,
      },
      { text: "Dashed box: bounds used by checker", y: 27.05 },
      { text: "Expected: clear | actual: false error", y: 26.85 },
    ].map(({ text, y }) => ({
      type: "pcb_note_text" as const,
      pcb_note_text_id: `note_${y}`,
      text,
      anchor_position: { x: -22.9, y },
      anchor_alignment: "center" as const,
      font: "tscircuit2024" as const,
      font_size: 0.12,
      layer: "top" as const,
      color: "#174477",
    })),
  ]
  // The dashed rectangle is a documentation note, not another checked keepout.
  // Render the actual returned error without fabricating or filtering it.
  await expect(
    convertCircuitJsonToPcbSvg([...circuitJson, ...annotations, ...errors], {
      width: 1000,
      height: 820,
      layer: "top",
      viewport: { minX: -25, maxX: -20.8, minY: 26.6, maxY: 30.1 },
      backgroundColor: "white",
      showPcbNotes: true,
      shouldDrawErrors: true,
      shouldDrawRatsNest: false,
      includeVersion: false,
    }),
  ).toMatchSvgSnapshot(import.meta.path)
})
