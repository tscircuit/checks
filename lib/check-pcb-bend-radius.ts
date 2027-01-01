import { getReadableNameForElementId } from "lib/util/get-readable-names"
import type {
  AnyCircuitElement,
  PcbBend,
  PcbBoard,
  PcbPlacementError,
} from "circuit-json"

/** Simplified IPC-2223 minimum bend radius multipliers, by copper layer count. */
function getMinBendRadiusMultiplier(numLayers: number): number {
  if (numLayers <= 1) return 6 // single-sided flex
  if (numLayers === 2) return 10 // double-sided flex
  return 20 // multilayer flex
}

const formatLength = (value: number) => `${Number(value.toFixed(3))} mm`

/** Tolerance so an exact minimum (e.g. 6 x 0.1 mm) is not rejected by float drift. */
const MIN_RADIUS_EPSILON = 1e-9

/**
 * Checks each `pcb_bend` radius against a simplified IPC-2223 minimum derived
 * from the board's thickness and copper layer count (6x for 1 layer, 10x for
 * 2 layers, 20x for multilayer). Bends at exactly the minimum pass. Boards
 * without `thickness` or `num_layers` are skipped since the minimum cannot be
 * derived. The 100x repeated-bend/hinge case is not checked: nothing in the
 * bend model marks a bend as a hinge yet.
 */
export function checkPcbMinBendRadius(
  circuitJson: AnyCircuitElement[],
): PcbPlacementError[] {
  const boards = new Map(
    circuitJson
      .filter((element): element is PcbBoard => element.type === "pcb_board")
      .map((board) => [board.pcb_board_id, board]),
  )
  const errors: PcbPlacementError[] = []
  for (const element of circuitJson) {
    if (element.type !== "pcb_bend") continue
    const bend: PcbBend = element
    const board = boards.get(bend.pcb_board_id)
    if (!board) continue
    const { thickness, num_layers: numLayers } = board
    if (
      thickness === undefined ||
      !Number.isFinite(thickness) ||
      thickness <= 0 ||
      numLayers === undefined ||
      !Number.isFinite(numLayers) ||
      numLayers <= 0
    )
      continue
    if (!Number.isFinite(bend.bend_radius)) continue
    const multiplier = getMinBendRadiusMultiplier(numLayers)
    const minRadius = multiplier * thickness
    if (bend.bend_radius >= minRadius - MIN_RADIUS_EPSILON) continue
    errors.push({
      type: "pcb_placement_error",
      pcb_placement_error_id: `bend_radius_${bend.pcb_bend_id}`,
      error_type: "pcb_placement_error",
      message: `${getReadableNameForElementId(circuitJson, bend.pcb_bend_id)} radius ${formatLength(bend.bend_radius)} is below the minimum ${formatLength(minRadius)} for a ${numLayers}-layer ${formatLength(thickness)} board (IPC-2223 simplified: ${multiplier}x thickness)`,
      subcircuit_id: bend.subcircuit_id,
    })
  }
  return errors
}
