import { expect, test } from "bun:test"
import type {
  PcbBoard,
  PcbHole,
  PcbSmtPad,
  PcbTrace,
  PcbTraceRoutePointThroughPad,
  PcbTraceRoutePointWire,
} from "circuit-json"
import {
  checkEachPcbTraceNonOverlapping,
  checkHoleTraceClearance,
  checkPcbTracesOutOfBoard,
} from "../../index"

const pad: PcbTraceRoutePointThroughPad = {
  route_type: "through_pad",
  start: { x: -1, y: 0 },
  end: { x: 1, y: 0 },
  start_layer: "top",
  end_layer: "bottom",
  width: 1,
}
const top: PcbTraceRoutePointWire = {
  route_type: "wire",
  x: -4,
  y: 0,
  layer: "top",
  width: 0.2,
}
const bottom: PcbTraceRoutePointWire = { ...top, x: 4, layer: "bottom" }
const trace: PcbTrace = {
  type: "pcb_trace",
  pcb_trace_id: "signal",
  route: [top, pad, bottom],
}
const board: PcbBoard = {
  type: "pcb_board",
  pcb_board_id: "board",
  center: { x: 0, y: 0 },
  width: 10,
  height: 4,
  thickness: 1.6,
  material: "fr4",
  num_layers: 2,
  min_board_edge_clearance: 0.2,
  min_trace_to_hole_edge_clearance: 0.2,
}
const drill: PcbHole = {
  type: "pcb_hole",
  pcb_hole_id: "drill",
  hole_shape: "circle",
  hole_diameter: 0.6,
  x: 0,
  y: 0,
}

test("both through-pad approaches use the adjacent wire width at the board edge", () => {
  // The wire center is 0.25 mm from each edge, leaving only 0.15 mm of clearance.
  const errors = checkPcbTracesOutOfBoard([{ ...board, height: 0.5 }, trace])
  expect(errors.map((error) => error.center)).toEqual([
    { x: -2.5, y: 0 },
    { x: 2.5, y: 0 },
  ])
  expect(checkPcbTracesOutOfBoard([{ ...board, height: 0.8 }, trace])).toEqual(
    [],
  )
})

for (const { layer, x } of [
  { layer: "top", x: -2.5 },
  { layer: "bottom", x: 2.5 },
]) {
  test(`drill clearance and overlap are exclusive on the ${layer} wire`, () => {
    const near = [board, trace, { ...drill, x, y: 0.45 }]
    const clearance = checkHoleTraceClearance(near)
    expect(clearance).toHaveLength(1)
    expect(clearance[0]!.message).toContain("unnamed hole")
    expect(clearance[0]!.message).toContain("gap: 0.050000mm")
    expect(checkEachPcbTraceNonOverlapping(near)).toEqual([])

    const hit = [board, trace, { ...drill, x }]
    expect(checkHoleTraceClearance(hit)).toEqual([])
    const overlaps = checkEachPcbTraceNonOverlapping(hit)
    expect(overlaps).toHaveLength(1)
    expect(overlaps[0]!.message).toContain("accidental contact")

    const clear = [board, trace, { ...drill, x, y: 0.6 }]
    expect(checkHoleTraceClearance(clear)).toEqual([])
    expect(checkEachPcbTraceNonOverlapping(clear)).toEqual([])
  })
}

test("contact selection follows the wire layer and never bridges the pad body", () => {
  const obstacle: PcbSmtPad = {
    type: "pcb_smtpad",
    pcb_smtpad_id: "obstacle",
    shape: "circle",
    radius: 0.2,
    x: -2,
    y: 0,
    layer: "top",
  }
  const reversedPad = {
    ...pad,
    start: pad.end,
    end: pad.start,
    start_layer: pad.end_layer,
    end_layer: pad.start_layer,
  }
  const sameLayer: PcbTraceRoutePointThroughPad = { ...pad, end_layer: "top" }
  for (const [contact, exit] of [
    [pad, bottom],
    [reversedPad, bottom],
    [sameLayer, { ...top, x: 4 }],
  ] as const) {
    const signal = { ...trace, route: [top, contact, exit] }
    for (const wire of [top, exit]) {
      const onWire = { ...obstacle, x: wire.x / 2, layer: wire.layer }
      const opposite: PcbSmtPad = {
        ...onWire,
        layer: wire.layer === "top" ? "bottom" : "top",
      }
      expect(checkEachPcbTraceNonOverlapping([signal, onWire])).toHaveLength(1)
      expect(checkEachPcbTraceNonOverlapping([signal, opposite])).toEqual([])
    }
    expect(checkEachPcbTraceNonOverlapping([signal, drill])).toEqual([])
    expect(checkHoleTraceClearance([signal, { ...drill, y: 0.45 }])).toEqual([])
  }
})

test("unmatched layers and zero-length pad contacts have no planar copper", () => {
  const inner = { ...top, layer: "inner1" as const }
  for (const route of [
    [inner, pad, { ...inner, x: 4 }],
    [{ ...top, ...pad.start }, pad, { ...bottom, ...pad.end }],
  ]) {
    const signal = { ...trace, route }
    expect(
      checkPcbTracesOutOfBoard([{ ...board, height: 0.5 }, signal]),
    ).toEqual([])
    expect(
      checkHoleTraceClearance([signal, { ...drill, ...pad.start, y: 0.45 }]),
    ).toEqual([])
    expect(
      checkEachPcbTraceNonOverlapping([signal, { ...drill, ...pad.end }]),
    ).toEqual([])
  }
})
