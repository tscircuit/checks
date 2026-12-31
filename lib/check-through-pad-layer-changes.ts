import { cju } from "@tscircuit/circuit-json-util"
import type {
  AnyCircuitElement,
  LayerRef,
  PcbPlatedHole,
  PcbSmtPad,
  PcbTraceError,
  PcbVia,
  Point,
} from "circuit-json"
import {
  getPadToPadGap,
  getTraceObstacleClearance,
  type TraceClearanceObstacle,
} from "./check-pad-clearance/common"
import { getReadableNameForTrace } from "./util/get-readable-names"
import { getLayersOfPcbElement } from "./util/getLayersOfPcbElement"

const CONTACT_EPSILON_MM = 1e-9

type PlatedBarrel = PcbVia | PcbPlatedHole

interface TraceEnd extends Point {
  layer: LayerRef
  width: number
}

interface BoardCopper {
  smtPads: PcbSmtPad[]
  barrels: PlatedBarrel[]
}

/**
 * A `through_pad` route point adds no barrel of its own. It changes layers
 * through a via or plated hole that is already there, so the trace is open
 * where that copper is missing or does not reach both layers.
 */
export function checkThroughPadLayerChanges(
  circuitJson: AnyCircuitElement[],
): PcbTraceError[] {
  const copper: BoardCopper = {
    smtPads: cju(circuitJson).pcb_smtpad.list(),
    barrels: [
      ...cju(circuitJson).pcb_via.list(),
      ...cju(circuitJson).pcb_plated_hole.list(),
    ],
  }
  const errors: PcbTraceError[] = []

  for (const trace of cju(circuitJson).pcb_trace.list()) {
    for (const [index, point] of trace.route.entries()) {
      if (point.route_type !== "through_pad") continue
      const { start, end, start_layer, end_layer, width } = point
      if (start_layer === end_layer) continue

      const startBarrels = getBarrelsReachedByTraceEnd(
        { ...start, layer: start_layer, width },
        copper,
      )
      const endBarrels = getBarrelsReachedByTraceEnd(
        { ...end, layer: end_layer, width },
        copper,
      )
      if (startBarrels.some((barrel) => endBarrels.includes(barrel))) continue

      const center = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 }
      errors.push({
        type: "pcb_trace_error",
        error_type: "pcb_trace_error",
        pcb_trace_error_id: `missing_plated_layer_change_${trace.pcb_trace_id}_${index}`,
        pcb_trace_id: trace.pcb_trace_id,
        source_trace_id: trace.source_trace_id ?? `!${trace.pcb_trace_id}`,
        pcb_port_ids: [],
        pcb_component_ids: [],
        center,
        message: `Trace [${getReadableNameForTrace(circuitJson, trace.pcb_trace_id)}] changes from ${start_layer} to ${end_layer} at (${center.x.toFixed(3)}mm, ${center.y.toFixed(3)}mm) without a via or plated hole that connects both layers.`,
        subcircuit_id: trace.subcircuit_id,
      })
    }
  }

  return errors
}

/** A trace end meets a barrel directly or through an SMT pad it lands on. */
function getBarrelsReachedByTraceEnd(
  { x, y, layer, width }: TraceEnd,
  { smtPads, barrels }: BoardCopper,
): PlatedBarrel[] {
  const roundEnd = { x1: x, y1: y, x2: x, y2: y, thickness: width }
  const isTouchingEnd = (copper: TraceClearanceObstacle): boolean =>
    getTraceObstacleClearance(roundEnd, copper).gap <= CONTACT_EPSILON_MM
  const padsAtEnd = smtPads.filter(
    (pad) => pad.layer === layer && isTouchingEnd(pad),
  )
  return barrels.filter(
    (barrel) =>
      getLayersOfPcbElement(barrel).includes(layer) &&
      (isTouchingEnd(barrel) ||
        padsAtEnd.some(
          (pad) => getPadToPadGap(pad, barrel) <= CONTACT_EPSILON_MM,
        )),
  )
}
