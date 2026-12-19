import { expect, test } from "bun:test"
import {
  pointToSegmentClosestPoint,
  pointToSegmentDistance,
} from "@tscircuit/math-utils"
import type { AnyCircuitElement, PCBKeepout, PcbTrace } from "circuit-json"
import { convertCircuitJsonToPcbSvg } from "circuit-to-svg"
import { checkEachPcbTraceNonOverlapping } from "lib/check-each-pcb-trace-non-overlapping/check-each-pcb-trace-non-overlapping"

test("audio-player VBUS trace clears the circular keepout", async () => {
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
  expect(errors).toEqual([])

  // A stricter rule should report the actual gap to the circle.
  const strictErrors = checkEachPcbTraceNonOverlapping(circuitJson, {
    minClearance: 0.17,
  })
  expect(strictErrors).toHaveLength(1)
  expect(strictErrors[0]).toMatchObject({
    type: "pcb_trace_error",
    pcb_trace_id: trace.pcb_trace_id,
  })
  expect(strictErrors[0]!.message).toContain("gap: 0.162mm")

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
      { text: "Dashed box: square keepout for comparison", y: 27.05 },
      { text: "Circle passes | square fails", y: 26.85 },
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

  // Show the same checked segment in its original J1 footprint. The surrounding
  // pads, hole and via are display context from R10, not extra DRC inputs.
  const via = { x: -23.94980979619323, y: 26.73696740674468 }
  const padX = -22.3350062
  const vbusY = 27.8999952
  const vbusTrace: PcbTrace = {
    ...trace,
    route: [
      { ...via, width: 0.55 },
      { x: -23.784, y: 26.936415697005774, width: 0.55 },
      { x: -23.496080792310885, y: 27.224334904694892, width: 0.2 },
      start,
      end,
      { x: -22.4025, y: 27.657 },
      { x: -22.4025, y: 27.8325014 },
      { x: padX, y: vbusY },
    ].map((point) => ({
      route_type: "wire",
      layer: "top",
      width: traceWidth,
      ...point,
    })),
  }
  // Keep the original board's diagnostic names for the PCB view.
  const pcb: AnyCircuitElement[] = [
    {
      type: "source_trace",
      source_trace_id: "source_trace_vbus",
      display_name: "J1.VBUS1 to J1.VBUS2",
      connected_source_port_ids: [],
      connected_source_net_ids: [],
    },
    { ...keepout, description: undefined },
    vbusTrace,
  ]
  const pcbErrors = checkEachPcbTraceNonOverlapping(pcb, { minClearance })
  expect(pcbErrors).toEqual([])
  const footprint: AnyCircuitElement[] = [
    {
      type: "pcb_board",
      pcb_board_id: "pcb_board_0",
      center: { x: 0, y: 0 },
      width: 60,
      height: 75,
      material: "fr4",
      thickness: 1.6,
      num_layers: 2,
    },
    {
      type: "pcb_hole",
      pcb_hole_id: "pcb_hole_3",
      ...keepout.center,
      hole_shape: "circle",
      hole_diameter: 0.649986,
    },
    {
      type: "pcb_via",
      pcb_via_id: "pcb_via_384",
      ...via,
      hole_diameter: 0.2,
      outer_diameter: 0.4,
      layers: ["top", "bottom"],
      from_layer: "bottom",
      to_layer: "top",
      pcb_trace_id: trace.pcb_trace_id,
    },
    ...[
      { y: 26.749934, height: 0.2999994 },
      { y: 27.250059999999998, height: 0.2999994 },
      { y: vbusY, height: 0.5999988 },
      { y: 28.6999936, height: 0.5999988, corner_radius: 0.25 },
    ].map((pad, i) => ({
      type: "pcb_smtpad" as const,
      pcb_smtpad_id: `pcb_smtpad_j1_${i}`,
      shape: "rect" as const,
      layer: "top" as const,
      x: padX,
      width: 1.1500104,
      ...pad,
    })),
  ]

  const closest = pointToSegmentClosestPoint(keepout.center, start, end)
  const centerDistance = keepout.radius + actualGap + traceWidth / 2
  const gapPoint = (offset: number) => ({
    x:
      keepout.center.x +
      ((closest.x - keepout.center.x) * (keepout.radius + offset)) /
        centerDistance,
    y:
      keepout.center.y +
      ((closest.y - keepout.center.y) * (keepout.radius + offset)) /
        centerDistance,
  })
  const middle = gapPoint(actualGap / 2)
  expect(strictErrors[0]!.center?.x).toBeCloseTo(middle.x, 6)
  expect(strictErrors[0]!.center?.y).toBeCloseTo(middle.y, 6)
  const inner = gapPoint(0)
  const outer = gapPoint(actualGap)
  const labels: AnyCircuitElement[] = [
    ...[
      { text: "J1 USB-C", x: -24.93, y: 28.85 },
      { text: "Keepout", x: -24.88, y: 28.4 },
      { text: "VBUS", x: padX, y: vbusY },
      { text: `${actualGap.toFixed(3)} mm`, x: -24.89, y: 27.73 },
      { text: `Min ${minClearance.toFixed(3)} mm`, x: -24.89, y: 27.46 },
    ].map(({ text, x, y }, i) => ({
      type: "pcb_note_text" as const,
      pcb_note_text_id: `label_${i}`,
      text,
      anchor_position: { x, y },
      anchor_alignment: "center" as const,
      layer: "top" as const,
      font: "tscircuit2024" as const,
      font_size: 0.13,
      color: "#ffffff",
      ccw_rotation: 0,
    })),
    ...[
      [-24.45, 28.39, -24.07, 28.39],
      [-24.42, 27.73, -23.66, 27.6],
      [-23.66, 27.6, middle.x, middle.y],
      [inner.x, inner.y, outer.x, outer.y],
    ].map(([x1, y1, x2, y2], i) => ({
      type: "pcb_note_line" as const,
      pcb_note_line_id: `leader_${i}`,
      x1,
      y1,
      x2,
      y2,
      layer: "top" as const,
      stroke_width: 0.011,
      color: "#65dcff",
    })),
  ]
  await expect(
    convertCircuitJsonToPcbSvg(
      [...pcb, ...footprint, ...labels, ...pcbErrors],
      {
        layer: "top",
        width: 1100,
        height: 760,
        viewport: { minX: -25.7, maxX: -21.45, minY: 26.38, maxY: 29.32 },
        showPcbNotes: true,
        showErrorsInTextOverlay: true,
        shouldDrawRatsNest: false,
        includeVersion: false,
      },
    ),
  ).toMatchSvgSnapshot(
    import.meta.path,
    "repro-audio-player-circular-keepout-pcb",
  )
})
