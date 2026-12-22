import { expect, test } from "bun:test"
import type {
  AnyCircuitElement,
  PcbTrace,
  PcbTraceRoutePointThroughPad,
} from "circuit-json"
import { convertCircuitJsonToPcbSvg } from "circuit-to-svg"
import {
  checkEachPcbTraceNonOverlapping,
  checkHoleTraceClearance,
  checkPcbTracesOutOfBoard,
} from "../../index"

test("through-pad DRC with and without explicit wire points at the contacts", async () => {
  const pad: PcbTraceRoutePointThroughPad = {
    route_type: "through_pad",
    start: { x: -0.4, y: 0 },
    end: { x: 0.4, y: 0 },
    start_layer: "top",
    end_layer: "bottom",
    width: 0.2,
    pcb_plated_hole_id: "pin",
  }
  const wire = { route_type: "wire", width: 0.2, y: 0 } as const
  const top = { ...wire, layer: pad.start_layer, x: -5 }
  const bottom = { ...wire, layer: pad.end_layer, x: 5 }
  const trace: PcbTrace = {
    type: "pcb_trace",
    pcb_trace_id: "signal",
    source_trace_id: "source",
    route: [top, pad, bottom],
  }
  const drill = {
    type: "pcb_hole",
    hole_shape: "circle",
    hole_diameter: 0.6,
  } as const
  const board: AnyCircuitElement[] = [
    {
      type: "pcb_board",
      pcb_board_id: "board",
      center: { x: 0, y: 0 },
      width: 12,
      height: 5,
      num_layers: 2,
      thickness: 1.6,
      material: "fr4",
      min_board_edge_clearance: 0.2,
      min_trace_to_hole_edge_clearance: 0.2,
      outline: [
        { x: -6, y: -2.5 },
        { x: 6, y: -2.5 },
        { x: 6, y: 2.5 },
        { x: -2, y: 2.5 },
        { x: -2, y: -0.5 },
        { x: -3.4, y: -0.5 },
        { x: -3.4, y: 2.5 },
        { x: -6, y: 2.5 },
      ],
    },
    {
      type: "source_trace",
      source_trace_id: "source",
      display_name: "SENSE",
      connected_source_port_ids: ["terminal"],
      connected_source_net_ids: [],
    },
    {
      type: "pcb_port",
      pcb_port_id: "port",
      source_port_id: "terminal",
      x: 0,
      y: 0,
      layers: ["top", "bottom"],
    },
    {
      type: "pcb_plated_hole",
      pcb_plated_hole_id: "pin",
      pcb_port_id: "port",
      shape: "circle",
      x: 0,
      y: 0,
      layers: ["top", "bottom"],
      hole_diameter: 0.5,
      outer_diameter: 1.2,
    },
    // Drill gap = 0.45 - 0.30 (radius) - 0.10 (half width) = 0.05 mm.
    { ...drill, pcb_hole_id: "near", x: 2, y: 0.45 },
    { ...drill, pcb_hole_id: "hit", x: 4, y: 0 },
  ]

  const checkRoute = (route: PcbTrace["route"]) => {
    const circuit = [...board, { ...trace, route }]
    return [
      ...checkPcbTracesOutOfBoard(circuit),
      ...checkHoleTraceClearance(circuit),
      ...checkEachPcbTraceNonOverlapping(circuit),
    ]
  }
  const compact = checkRoute(trace.route)
  const expanded = checkRoute([
    top,
    { ...top, ...pad.start },
    pad,
    { ...bottom, ...pad.end },
    bottom,
  ])
  expect(expanded.map((error) => error.message)).toEqual([
    expect.stringContaining("too close to board edge"),
    expect.stringContaining("gap: 0.050000mm"),
    expect.stringContaining("SENSE overlaps with"),
  ])
  expect(compact).toEqual(expanded)

  const notes: AnyCircuitElement[] = [
    { x: -2.7, y: -0.95, text: "Edge crossing" },
    { x: 0, y: -0.95, text: "Plated pad" },
    { x: 2, y: 1.25, text: "0.05 mm gap (min 0.20)" },
    { x: 4, y: -0.95, text: "Overlap" },
    {
      x: 0,
      y: -1.8,
      text: `Compact route found ${compact.length} of 3    |    Explicit contacts found ${expanded.length} of 3`,
    },
  ].map(({ x, y, text }, i) => ({
    type: "pcb_note_text",
    pcb_note_text_id: `note_${i}`,
    text,
    anchor_position: { x, y },
    anchor_alignment: "center",
    layer: "top",
    font: "tscircuit2024",
    font_size: 0.24,
    color: "#ffffff",
  }))
  const svg = convertCircuitJsonToPcbSvg(
    [...board, trace, ...notes, ...compact],
    {
      width: 1000,
      height: 450,
      viewport: { minX: -7, maxX: 7, minY: -3.2, maxY: 3.8 },
      showPcbNotes: true,
      shouldDrawErrors: true,
      showErrorsInTextOverlay: true,
      shouldDrawRatsNest: false,
      includeVersion: false,
    },
  )
  // All three markers share a Y coordinate. Keep their full messages in the
  // overlay and hide the duplicate labels that would overlap on the trace.
  const style = `<style>
    text[data-type="pcb_trace_error"] { display: none }
    rect[data-type="pcb_trace_error"] { stroke: white; stroke-width: 2 }
    text[data-type="pcb_error_text_overlay"] { fill: #ff6868; font-size: 16px }
  </style>`
  await expect(svg.replace("</svg>", `${style}</svg>`)).toMatchSvgSnapshot(
    import.meta.path,
  )
})
