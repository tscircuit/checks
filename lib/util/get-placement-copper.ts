import { all_layers, type AnyCircuitElement, type PcbVia } from "circuit-json"
import {
  getPads,
  type PadClearanceElement,
} from "../check-pad-clearance/common"
import { SpatialObjectIndex } from "../data-structures/SpatialIndex"
import type { getBoardOwnerResolver } from "./get-board-owner-resolver"

const EPSILON = 1e-9

export type PlacementCopper<
  T extends PadClearanceElement = PadClearanceElement,
> = {
  element: T
  boardId?: string
  /** Set only for route geometry with no real pcb_via to reference. */
  routeTraceId?: string
}

const centerBounds = ({ x, y }: { x: number; y: number }) => ({
  minX: x,
  maxX: x,
  minY: y,
  maxY: y,
})

/** Include route-only barrels without inserting synthetic records into Circuit JSON. */
export function getPlacementCopper(
  circuitJson: AnyCircuitElement[],
  getBoardOwner: ReturnType<typeof getBoardOwnerResolver>,
): PlacementCopper[] {
  const vias = circuitJson
    .filter((element) => element.type === "pcb_via")
    .map((element) => ({ element, boardId: getBoardOwner(element) }))
  const copper: PlacementCopper[] = [
    ...getPads(circuitJson).map((element) => ({
      element,
      boardId: getBoardOwner(element),
    })),
    ...vias,
  ]
  const viaIndex = new SpatialObjectIndex<PlacementCopper<PcbVia>>({
    objects: vias,
    getBounds: ({ element }) => centerBounds(element),
  })
  const boards = circuitJson.filter((element) => element.type === "pcb_board")
  const innerLayers = all_layers.filter((layer) => layer.startsWith("inner"))
  for (const trace of circuitJson) {
    if (trace.type !== "pcb_trace") continue
    const boardId = getBoardOwner(trace)
    const board =
      boards.length === 1
        ? boards[0]
        : boards.find((b) => b.pcb_board_id === boardId)
    const stack: PcbVia["layers"] = [
      "top",
      ...innerLayers.slice(
        0,
        board ? Math.max(0, board.num_layers - 2) : undefined,
      ),
    ]
    if (board?.num_layers !== 1) stack.push("bottom")
    for (const [index, point] of trace.route.entries()) {
      if (point.route_type !== "via") continue
      const outerDiameter = point.outer_diameter ?? point.hole_diameter ?? 0
      const alreadyMaterialized = viaIndex
        .getObjectsInBounds(centerBounds(point), EPSILON)
        .some(({ element: via, boardId: viaBoardId, routeTraceId }) => {
          if (boardId && viaBoardId && boardId !== viaBoardId) return false
          if (Math.hypot(via.x - point.x, via.y - point.y) > EPSILON)
            return false
          // A linked record specifies the physical span even for a blind via.
          // Stacked route points can instead describe distinct blind barrels.
          if (!routeTraceId && via.pcb_trace_id === trace.pcb_trace_id)
            return true
          return (
            via.layers.includes(point.from_layer) &&
            via.layers.includes(point.to_layer) &&
            (point.outer_diameter === undefined ||
              Math.abs(via.outer_diameter - outerDiameter) <= EPSILON) &&
            (point.hole_diameter === undefined ||
              Math.abs(via.hole_diameter - point.hole_diameter) <= EPSILON)
          )
        })
      if (alreadyMaterialized) continue
      const from = stack.indexOf(point.from_layer)
      const to = stack.indexOf(point.to_layer)
      const element: PcbVia = {
        type: "pcb_via",
        pcb_via_id: `${trace.pcb_trace_id}_route_via_${index}`,
        pcb_trace_id: trace.pcb_trace_id,
        x: point.x,
        y: point.y,
        outer_diameter: outerDiameter,
        hole_diameter: point.hole_diameter ?? 0,
        layers:
          from < 0 || to < 0
            ? [point.from_layer, point.to_layer]
            : stack.slice(Math.min(from, to), Math.max(from, to) + 1),
        subcircuit_id: trace.subcircuit_id,
      }
      const routeVia = { element, boardId, routeTraceId: trace.pcb_trace_id }
      viaIndex.addObject(routeVia)
      copper.push(routeVia)
    }
  }
  return copper
}
