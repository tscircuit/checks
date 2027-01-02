import {
  getPrimaryId,
  getTraceSegmentPolygon,
} from "@tscircuit/circuit-json-util"
import type {
  AnyCircuitElement,
  PcbTrace,
  PcbTraceRoutePointThroughPad,
} from "circuit-json"
import { getPcbPortIdsConnectedToRoutePoint } from "../check-each-pcb-trace-non-overlapping/getPcbPortIdsConnectedToTraces"
import { getPads } from "../check-pad-clearance/common"
import {
  createCopperContactContext,
  getPadCopperPolygon,
} from "../util/get-pad-copper-polygon"
import {
  getPadContact,
  getTraceCopperSegment,
} from "../util/get-trace-copper-segment"
import { getLayersOfPcbElement } from "../util/getLayersOfPcbElement"
import type { PcbPad } from "../util/route-point-touches-pad"
import { isPointInPad } from "./is-point-in-pad"

export function createRoutePadContactContext(circuitJson: AnyCircuitElement[]) {
  const pads = getPads(circuitJson)
  return {
    ...createCopperContactContext(circuitJson),
    pads: new Map(pads.map((pad) => [getPrimaryId(pad), pad])),
  }
}

type RoutePadContactContext = ReturnType<typeof createRoutePadContactContext>

function getRoutePad(
  point: PcbTraceRoutePointThroughPad,
  { pads }: RoutePadContactContext,
) {
  const id = point.pcb_plated_hole_id ?? point.pcb_smtpad_id
  if (id) return pads.get(id)

  // An autorouted transition without an ID must identify a unique pad.
  let match: PcbPad | undefined
  for (const pad of pads.values()) {
    if (!isPointInPad(point.start, pad) && !isPointInPad(point.end, pad))
      continue
    const layers = getLayersOfPcbElement(pad)
    if (
      !layers.includes(point.start_layer) ||
      !layers.includes(point.end_layer)
    )
      continue
    if (match) return
    match = pad
  }
  return match
}

export function getThroughPadGap(
  { trace, index }: { trace: PcbTrace; index: number },
  context: RoutePadContactContext,
) {
  const { route } = trace
  const point = route[index]
  if (
    point.route_type !== "through_pad" ||
    trace.route_thickness_mode === "interpolated"
  )
    return
  const pad = getRoutePad(point, context)
  if (!pad) return
  const { scale, touches } = context
  const polygon = getPadCopperPolygon(pad, context).scale(scale, scale)
  const layers = getLayersOfPcbElement(pad)

  // Each side must reach the ring independently, even on a single trace.
  for (const [side, step] of [
    ["start", -1],
    ["end", 1],
  ] as const) {
    const wire = route[index + step]
    if (wire.route_type !== "wire") return
    const { layer } = wire
    const contact = getPadContact({ pad: point, layer, side })
    const gap = {
      pad,
      padId: getPrimaryId(pad),
      side,
      layer,
      center: contact ?? point[side],
    }
    if (!contact || !layers.includes(layer)) return gap

    // Repeated contacts add no copper. Follow the wire through any bends inside the drill.
    for (let i = index + step; route[i]; i += step) {
      const next = route[i]
      const prev = route[i - step]
      const segment =
        step < 0
          ? getTraceCopperSegment(next, prev)
          : getTraceCopperSegment(prev, next)
      if (segment) {
        const { start, end, wire } = segment
        const copper = getTraceSegmentPolygon(start, end, wire.width)
        if (touches(polygon, copper.scale(scale, scale))) break
      }
      if (next.route_type !== "wire" || next.layer !== layer) return gap
      if (!segment && route[i + step]) continue
      if (!isPointInPad(next, pad)) return gap

      // A terminal at this pin's center needs no onward wire.
      if (!route[i + step]) {
        const portIds = getPcbPortIdsConnectedToRoutePoint(next)
        if (!pad.pcb_port_id || !portIds.includes(pad.pcb_port_id)) return gap
      }
    }
  }
}
