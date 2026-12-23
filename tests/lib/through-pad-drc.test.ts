import { expect, test } from "bun:test"
import type {
  AnyCircuitElement,
  PcbBoard,
  PcbHole,
  PcbPlatedHole,
  PcbSmtPad,
  PcbTrace,
  PcbTraceRoutePointThroughPad,
  PcbTraceRoutePointWire,
} from "circuit-json"
import {
  checkEachPcbTraceNonOverlapping,
  checkHoleTraceClearance,
  checkPcbTracesOutOfBoard,
  checkTracesAreContiguous,
} from "../../index"
import { getTraceCopperSegment } from "lib/util/get-trace-copper-segment"
import routedBoard from "../assets/repro-pcb-trace-missing-false-positive.json"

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

const topDrill = { ...drill, pcb_hole_id: "left", x: -2.5 }
const bottomDrill = { ...drill, pcb_hole_id: "right", x: 2.5 }

test("board-edge clearance uses the width of each wire approaching the pad", () => {
  // Each centerline is 0.25 mm from the edge, leaving 0.15 mm of clearance.
  const errors = checkPcbTracesOutOfBoard([{ ...board, height: 0.5 }, trace])
  expect(errors).toMatchObject([
    { center: { x: -2.5, y: 0 } },
    { center: { x: 2.5, y: 0 } },
  ])
  expect(checkPcbTracesOutOfBoard([{ ...board, height: 0.8 }, trace])).toEqual(
    [],
  )
})

test("a 0.05 mm drill gap is a clearance violation on both wires", () => {
  const circuit = [
    board,
    trace,
    { ...topDrill, y: 0.45 },
    { ...bottomDrill, y: 0.45 },
  ]
  const errors = checkHoleTraceClearance(circuit)
  expect(errors).toHaveLength(2)
  expect(errors[0].message).toContain("unnamed hole")
  expect(errors[0].message).toContain("gap: 0.050000mm")
  expect(errors[1].message).toContain("gap: 0.050000mm")
  expect(checkEachPcbTraceNonOverlapping(circuit)).toEqual([])
})

test("drills crossing the wires produce only overlap errors", () => {
  const circuit = [board, trace, topDrill, bottomDrill]
  const errors = checkEachPcbTraceNonOverlapping(circuit)
  expect(errors).toHaveLength(2)
  expect(errors[0].message).toContain("accidental contact")
  expect(errors[1].message).toContain("accidental contact")
  expect(checkHoleTraceClearance(circuit)).toEqual([])
})

test("the minimum drill gap is allowed on both wires", () => {
  const circuit = [
    board,
    trace,
    { ...topDrill, y: 0.6 },
    { ...bottomDrill, y: 0.6 },
  ]
  expect(checkHoleTraceClearance(circuit)).toEqual([])
  expect(checkEachPcbTraceNonOverlapping(circuit)).toEqual([])
})

test("only obstacles on the wire layer overlap", () => {
  const left: PcbSmtPad = {
    type: "pcb_smtpad",
    pcb_smtpad_id: "left",
    shape: "circle",
    radius: 0.2,
    x: -2,
    y: 0,
    layer: "top",
  }
  const right: PcbSmtPad = {
    ...left,
    pcb_smtpad_id: "right",
    x: 2,
    layer: "bottom",
  }
  expect(checkEachPcbTraceNonOverlapping([trace, left, right])).toHaveLength(2)
  expect(
    checkEachPcbTraceNonOverlapping([
      trace,
      { ...left, layer: "bottom" },
      { ...right, layer: "top" },
    ]),
  ).toEqual([])
})

test("reversing the pad metadata still selects the contact on each wire layer", () => {
  const reversed: PcbTraceRoutePointThroughPad = {
    ...pad,
    start: pad.end,
    end: pad.start,
    start_layer: pad.end_layer,
    end_layer: pad.start_layer,
  }
  expect(getTraceCopperSegment(top, reversed)?.end).toEqual(pad.start)
  expect(getTraceCopperSegment(reversed, bottom)?.start).toEqual(pad.end)
})

test("same-layer wires enter at start and leave at end without bridging the pad", () => {
  const sameLayer: PcbTraceRoutePointThroughPad = { ...pad, end_layer: "top" }
  const exit = { ...top, x: 4 }
  const signal = { ...trace, route: [top, sameLayer, exit] }
  expect(getTraceCopperSegment(top, sameLayer)?.end).toEqual(pad.start)
  expect(getTraceCopperSegment(sameLayer, exit)?.start).toEqual(pad.end)
  expect(checkEachPcbTraceNonOverlapping([signal, drill])).toEqual([])
  expect(checkHoleTraceClearance([signal, { ...drill, y: 0.45 }])).toEqual([])
})

test("a wire cannot span layers without a transition", () => {
  const inner = { ...top, layer: "inner1" as const }
  expect(getTraceCopperSegment(inner, pad)).toBeUndefined()
  expect(getTraceCopperSegment(pad, inner)).toBeUndefined()
  expect(getTraceCopperSegment(top, bottom)).toBeUndefined()
  expect(
    checkPcbTracesOutOfBoard([
      { ...board, height: 0.5 },
      { ...trace, route: [top, bottom] },
    ]),
  ).toEqual([])
})

test("coincident wire points and pad contacts add no copper segment", () => {
  expect(getTraceCopperSegment(top, top)).toBeUndefined()
  expect(getTraceCopperSegment({ ...top, ...pad.start }, pad)).toBeUndefined()
  expect(getTraceCopperSegment(pad, { ...bottom, ...pad.end })).toBeUndefined()
})

test("a wire entirely inside the drill misses the unnamed pad's copper", () => {
  const hole: PcbPlatedHole = {
    type: "pcb_plated_hole",
    pcb_plated_hole_id: "pcb_plated_hole_0",
    shape: "circle",
    x: 0,
    y: 0,
    layers: ["top", "bottom"],
    outer_diameter: 1.5,
    hole_diameter: 1,
  }
  const transition = {
    ...pad,
    pcb_plated_hole_id: hole.pcb_plated_hole_id,
    start: { x: 0, y: 0 },
    end: { x: 0.65, y: 0 },
  }
  const route = [{ ...top, x: -0.25 }, transition, bottom]
  const errors = checkTracesAreContiguous([hole, { ...trace, route }])
  expect(errors).toContainEqual(
    expect.objectContaining({
      message:
        "Trace [unnamed trace] is not connected to unnamed through-hole pad (incoming on top)",
      center: transition.start,
    }),
  )
})

test("a route can terminate at its own pin inside the drill of J_XIAO_R.pin6", () => {
  expect(checkTracesAreContiguous(routedBoard as AnyCircuitElement[])).toEqual(
    [],
  )
})
