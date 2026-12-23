import type {
  LayerRef,
  PcbTraceRoutePoint,
  PcbTraceRoutePointThroughPad,
} from "circuit-json"

export function getPadContact({
  pad,
  layer,
  side,
}: {
  pad: PcbTraceRoutePointThroughPad
  layer: LayerRef
  side: "start" | "end"
}) {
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
  if (a.route_type === "wire" && b.route_type === "wire" && a.layer !== b.layer)
    return

  const wire =
    a.route_type === "wire" ? a : b.route_type === "wire" ? b : undefined
  if (!wire) return

  const start =
    a.route_type === "through_pad"
      ? getPadContact({ pad: a, layer: wire.layer, side: "end" })
      : a
  const end =
    b.route_type === "through_pad"
      ? getPadContact({ pad: b, layer: wire.layer, side: "start" })
      : b
  if (!start || !end) return
  if (start.x === end.x && start.y === end.y) return
  return { start, end, wire }
}
