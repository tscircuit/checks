import type { Polygon } from "@flatten-js/core"
import {
  getPrimaryId,
  getTraceSegmentPolygon,
} from "@tscircuit/circuit-json-util"
import type {
  AnyCircuitElement,
  PcbTrace,
  PcbTraceRoutePointThroughPad,
  PcbTraceRoutePointWire,
} from "circuit-json"
import { getPcbPortIdsConnectedToRoutePoint } from "../check-each-pcb-trace-non-overlapping/getPcbPortIdsConnectedToTraces"
import { getPads, type PadElement } from "../check-pad-clearance/common"
import { createCopperPolygonContactTester } from "../copper-pour-connectivity/create-copper-polygon-contact-tester"
import { getPadCopperPolygon } from "../util/get-pad-copper-polygon"
import {
  getPadContact,
  getTraceCopperSegment,
} from "../util/get-trace-copper-segment"
import { getLayersOfPcbElement } from "../util/getLayersOfPcbElement"
import { isPointInPad } from "./is-point-in-pad"

const POLYGON_SCALE = 1e6

export function createRoutePadContactContext(circuitJson: AnyCircuitElement[]) {
  return {
    pads: new Map(getPads(circuitJson).map((pad) => [getPrimaryId(pad), pad])),
    components: new Map(
      circuitJson
        .filter((e) => e.type === "pcb_component")
        .map((e) => [e.pcb_component_id, e]),
    ),
    touches: createCopperPolygonContactTester(1e-7 * POLYGON_SCALE),
  }
}

export type RoutePadContactContext = ReturnType<
  typeof createRoutePadContactContext
>

function getRoutePad(
  pad: PcbTraceRoutePointThroughPad,
  { pads }: RoutePadContactContext,
) {
  const padId = pad.pcb_plated_hole_id ?? pad.pcb_smtpad_id
  if (padId) return pads.get(padId)

  // Autorouted contacts can omit the pad ID. Require a single candidate at
  // either contact and check the actual copper separately.
  let match: PadElement | undefined
  for (const candidate of pads.values()) {
    if (
      !isPointInPad(pad.start, candidate) &&
      !isPointInPad(pad.end, candidate)
    )
      continue
    const layers = getLayersOfPcbElement(candidate)
    if (!layers.includes(pad.start_layer) || !layers.includes(pad.end_layer))
      continue
    if (match) return
    match = candidate
  }
  return match
}

function wireReachesPad(
  {
    route,
    index,
    step,
    layer,
    physicalPad,
    polygon,
  }: {
    route: PcbTrace["route"]
    index: number
    step: -1 | 1
    layer: PcbTraceRoutePointWire["layer"]
    physicalPad: PadElement
    polygon: Polygon
  },
  context: RoutePadContactContext,
): boolean {
  for (let i = index + step; route[i]; i += step) {
    const next = route[i]
    const previous = route[i - step]
    const segment =
      step === -1
        ? getTraceCopperSegment(next, previous)
        : getTraceCopperSegment(previous, next)
    if (segment) {
      const copper = getTraceSegmentPolygon(
        segment.start,
        segment.end,
        segment.wire.width,
      )
      if (context.touches(polygon, copper.scale(POLYGON_SCALE, POLYGON_SCALE)))
        return true
    }
    if (next.route_type !== "wire" || next.layer !== layer) return false
    // Skip repeated contact points and follow bends inside the drill out to
    // the ring. A segment outside the pad must have touched it directly.
    if (segment && !isPointInPad(next, physicalPad)) return false
    if (!route[i + step]) {
      // A route can finish at the center of this very pin. There is no
      // further wire to connect on that side.
      return (
        physicalPad.pcb_port_id !== undefined &&
        getPcbPortIdsConnectedToRoutePoint(next).includes(
          physicalPad.pcb_port_id,
        ) &&
        isPointInPad(next, physicalPad)
      )
    }
  }
  return false
}

// A single trace-to-port edge cannot tell us which wire touched the pad.
export function getThroughPadGap(
  { trace, index }: { trace: PcbTrace; index: number },
  context: RoutePadContactContext,
) {
  const pad = trace.route[index]
  const incoming = trace.route[index - 1]
  const outgoing = trace.route[index + 1]
  if (
    pad.route_type !== "through_pad" ||
    incoming?.route_type !== "wire" ||
    outgoing?.route_type !== "wire"
  )
    return
  if (trace.route_thickness_mode === "interpolated") return
  const physicalPad = getRoutePad(pad, context)
  if (!physicalPad) return
  const ccwRotationDegrees = physicalPad.pcb_component_id
    ? context.components.get(physicalPad.pcb_component_id)?.rotation
    : 0
  const polygon = getPadCopperPolygon(physicalPad, ccwRotationDegrees).scale(
    POLYGON_SCALE,
    POLYGON_SCALE,
  )
  const layers = getLayersOfPcbElement(physicalPad)
  for (const [wire, side, step] of [
    [incoming, "start", -1],
    [outgoing, "end", 1],
  ] as const) {
    const { layer } = wire
    const contact = getPadContact({ pad, layer, side })
    if (
      contact &&
      layers.includes(layer) &&
      wireReachesPad(
        { route: trace.route, index, step, layer, physicalPad, polygon },
        context,
      )
    )
      continue
    return {
      padId: getPrimaryId(physicalPad),
      physicalPad,
      side,
      layer,
      center: contact ?? pad[side],
    }
  }
}
