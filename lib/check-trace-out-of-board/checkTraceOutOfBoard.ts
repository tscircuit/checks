import { cju } from "@tscircuit/circuit-json-util"
import { jlcMinTolerances } from "@tscircuit/jlcpcb-manufacturing-specs"
import type { Point, Polygon } from "@tscircuit/math-utils"
import { segmentToSegmentMinDistance } from "@tscircuit/math-utils"
import type { AnyCircuitElement, PcbTraceError } from "circuit-json"
import { getBoardDrcValue, getPcbBoard } from "lib/drc-defaults"

const CLEARANCE_EPSILON = 1e-9

/**
 * Configuration for trace board boundary checking
 */
export interface TraceBoardCheckConfig {
  /** Minimum distance from trace center to board edge (in mm) */
  margin?: number
}

/**
 * Check if any trace segment is too close to or outside the board outline
 * Uses segment-to-polygon distance and polygon containment with configurable margin
 */
export function checkPcbTracesOutOfBoard(
  circuitJson: AnyCircuitElement[],
  config: TraceBoardCheckConfig = {},
): PcbTraceError[] {
  const errors: PcbTraceError[] = []
  const board = getPcbBoard(circuitJson)
  if (!board) return errors
  const margin =
    config.margin ??
    getBoardDrcValue(board, "min_board_edge_clearance") ??
    jlcMinTolerances.min_board_edge_clearance

  let boardPoints: Polygon | null = null
  if (board.outline && board.outline.length > 0) {
    boardPoints = board.outline.map((p) => ({ x: p.x, y: p.y }))
  } else if (
    board.center &&
    typeof board.width === "number" &&
    typeof board.height === "number"
  ) {
    const cx = board.center.x
    const cy = board.center.y
    const hw = board.width / 2
    const hh = board.height / 2
    boardPoints = [
      { x: cx - hw, y: cy - hh },
      { x: cx + hw, y: cy - hh },
      { x: cx + hw, y: cy + hh },
      { x: cx - hw, y: cy + hh },
    ]
  }
  if (!boardPoints || boardPoints.length < 3) return errors

  const pcbTraces = cju(circuitJson).pcb_trace.list()

  for (const trace of pcbTraces) {
    if (trace.route.length < 2) continue

    for (let i = 0; i < trace.route.length - 1; i++) {
      const p1 = trace.route[i]!
      const p2 = trace.route[i + 1]!

      if (
        (p1.route_type !== "wire" && p1.route_type !== "via") ||
        (p2.route_type !== "wire" && p2.route_type !== "via")
      ) {
        continue
      }
      if (p1.route_type !== "wire" && p2.route_type !== "wire") continue
      if (
        p1.route_type === "wire" &&
        p2.route_type === "wire" &&
        p1.layer !== p2.layer
      ) {
        continue
      }

      const wire = p1.route_type === "wire" ? p1 : p2
      if (wire.route_type !== "wire") continue
      const via =
        p1.route_type === "via" ? p1 : p2.route_type === "via" ? p2 : null
      if (
        via &&
        via.from_layer &&
        via.to_layer &&
        via.from_layer !== wire.layer &&
        via.to_layer !== wire.layer
      ) {
        continue
      }

      const traceWidth = wire.width
      const segmentStart: Point = { x: p1.x, y: p1.y }
      const segmentEnd: Point = { x: p2.x, y: p2.y }

      let minDistance = Number.POSITIVE_INFINITY
      let insideStart = false
      let insideEnd = false
      for (
        let j = 0, prev = boardPoints.length - 1;
        j < boardPoints.length;
        prev = j++
      ) {
        const vj = boardPoints[j]!
        const vp = boardPoints[prev]!
        const edgeEnd = boardPoints[(j + 1) % boardPoints.length]!
        const distance = segmentToSegmentMinDistance(
          segmentStart,
          segmentEnd,
          vj,
          edgeEnd,
        )
        if (distance < minDistance) {
          minDistance = distance
        }

        if (
          vj.y > segmentStart.y !== vp.y > segmentStart.y &&
          segmentStart.x <
            ((vp.x - vj.x) * (segmentStart.y - vj.y)) / (vp.y - vj.y) + vj.x
        ) {
          insideStart = !insideStart
        }
        if (
          vj.y > segmentEnd.y !== vp.y > segmentEnd.y &&
          segmentEnd.x <
            ((vp.x - vj.x) * (segmentEnd.y - vj.y)) / (vp.y - vj.y) + vj.x
        ) {
          insideEnd = !insideEnd
        }
      }

      const isOutside =
        (!insideStart || !insideEnd) && minDistance > CLEARANCE_EPSILON
      const effectiveDistance = isOutside ? 0 : minDistance
      const minimumDistance = traceWidth / 2 + margin!

      if (
        isOutside ||
        effectiveDistance + CLEARANCE_EPSILON < minimumDistance
      ) {
        errors.push({
          type: "pcb_trace_error",
          error_type: "pcb_trace_error",
          pcb_trace_error_id: `trace_too_close_to_board_${trace.pcb_trace_id}_segment_${i}`,
          message: `Trace too close to board edge (${effectiveDistance.toFixed(3)}mm < ${minimumDistance.toFixed(3)}mm required, margin: ${margin}mm)`,
          pcb_trace_id: trace.pcb_trace_id,
          source_trace_id: trace.source_trace_id || "",
          center: {
            x: (segmentStart.x + segmentEnd.x) / 2,
            y: (segmentStart.y + segmentEnd.y) / 2,
          },
          pcb_component_ids: [],
          pcb_port_ids: [],
        })
      }
    }
  }

  return errors
}
