import type {
  LayerRef,
  PcbTraceRoutePoint,
  PcbTraceRoutePointThroughPad,
} from "circuit-json"

function getPadContact(
  pad: PcbTraceRoutePointThroughPad,
  layer: LayerRef,
  side: "start" | "end",
) {
  if (pad.start_layer === layer && pad.end_layer === layer) return pad[side]
  if (pad.start_layer === layer) return pad.start
  if (pad.end_layer === layer) return pad.end
}

/** Resolve the copper between adjacent route points, never across a pad body.
 * As in Gerber output, the wire owns the layer and width. It enters the pad
 * at start and leaves at end when both contacts are on the same layer. */
export function getTraceCopperSegment(
  a: PcbTraceRoutePoint,
  b: PcbTraceRoutePoint,
) {
  const wire =
    a.route_type === "wire" ? a : b.route_type === "wire" ? b : undefined
  if (!wire) return
  if (a.route_type !== "through_pad" && b.route_type !== "through_pad") {
    return { start: a, end: b, wire }
  }

  const start =
    a.route_type === "through_pad" ? getPadContact(a, wire.layer, "end") : a
  const end =
    b.route_type === "through_pad" ? getPadContact(b, wire.layer, "start") : b
  if (!start || !end) return
  if (start.x === end.x && start.y === end.y) return
  return { start, end, wire }
}
