import { pointToSegmentDistance } from "@tscircuit/math-utils"
import type { AnyCircuitElement, PcbTrace } from "circuit-json"
import type { ConnectivityMap } from "circuit-json-to-connectivity-map"
import type { SpatialObjectIndex } from "lib/data-structures/SpatialIndex"
import { EPSILON } from "lib/drc-defaults"
import { getBoardOwnerResolver } from "lib/util/get-board-owner-resolver"
import type { Collidable, PcbTraceSegment } from "./getCollidableBounds"

/** A pcbtrace can flash a via pad on each transition face without a pcb_via.
 * Query the existing segment index from the pad, keeping the real trace IDs. */
export function* getRouteViaContacts(
  circuitJson: AnyCircuitElement[],
  traces: PcbTrace[],
  segments: PcbTraceSegment[],
  index: SpatialObjectIndex<Collidable>,
  connMap: ConnectivityMap,
  minClearance: number,
) {
  let maxRadius: number | undefined
  let boardOf: ReturnType<typeof getBoardOwnerResolver> | undefined
  for (const owner of traces) {
    for (const [routeIndex, via] of owner.route.entries()) {
      if (via.route_type !== "via") continue
      const { x, y, outer_diameter: diameter } = via
      if (
        !Number.isFinite(x) ||
        !Number.isFinite(y) ||
        diameter === undefined ||
        !Number.isFinite(diameter) ||
        diameter <= 0
      )
        continue

      // The index can contain bare centerlines. Include the widest candidate
      // in the search, then measure each segment with its own actual width.
      maxRadius ??= segments.reduce(
        (r, s) =>
          Number.isFinite(s.thickness) ? Math.max(r, s.thickness / 2) : r,
        0,
      )
      const resolveBoard = (boardOf ??= getBoardOwnerResolver(circuitJson))
      const boardId = resolveBoard(owner)
      const sameBoard = (e: AnyCircuitElement) => {
        if (!boardId) return true
        const other = resolveBoard(e)
        return !other || boardId === other
      }
      const nearby = index.getObjectsInBounds(
        { minX: x, minY: y, maxX: x, maxY: y },
        diameter / 2 + maxRadius + minClearance,
      )
      // Existing via checks own materialized geometry, including stale routes.
      if (
        nearby.some(
          (v) =>
            v.type === "pcb_via" &&
            Math.hypot(v.x - x, v.y - y) <= 1e-9 &&
            sameBoard(v) &&
            (v.pcb_trace_id === owner.pcb_trace_id ||
              (!v.pcb_trace_id &&
                connMap.areIdsConnected(v.pcb_via_id, owner.pcb_trace_id))),
        )
      )
        continue

      const closest = new Map<string, { trace: PcbTrace; gap: number }>()
      for (const segment of nearby) {
        if (
          segment.type !== "pcb_trace_segment" ||
          (segment.layer !== via.from_layer &&
            segment.layer !== via.to_layer) ||
          (segment.x1 === segment.x2 && segment.y1 === segment.y2) ||
          segment.pcb_trace_id === owner.pcb_trace_id
        )
          continue
        const gap =
          pointToSegmentDistance(
            via,
            { x: segment.x1, y: segment.y1 },
            { x: segment.x2, y: segment.y2 },
          ) -
          (diameter + segment.thickness) / 2
        const id = segment.pcb_trace_id
        if (
          !Number.isFinite(gap) ||
          (gap > 0 && gap + EPSILON >= minClearance) ||
          gap >= (closest.get(id)?.gap ?? Infinity) ||
          connMap.areIdsConnected(id, owner.pcb_trace_id) ||
          !sameBoard(segment._pcbTrace)
        )
          continue
        closest.set(id, { trace: segment._pcbTrace, gap })
      }
      for (const { trace, gap } of closest.values()) {
        yield { owner, trace, gap, routeIndex, center: { x, y } }
      }
    }
  }
}
