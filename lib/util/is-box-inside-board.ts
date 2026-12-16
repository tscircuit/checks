import type { Box, Polygon } from "@flatten-js/core"

// With no boundary crossing the box, every point in it lies on the same
// side of the board as its center. Otherwise use the caller's exact test.
export function isBoxClearlyInsideBoard(board: Polygon, box: Box): boolean {
  return board.edges.search(box).length === 0 && board.contains(box.center)
}
