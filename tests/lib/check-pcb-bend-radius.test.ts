import { expect, test } from "bun:test"
import type { AnyCircuitElement, PcbBend, PcbBoard } from "circuit-json"

// Simplified fixtures inline for testing
const createBoard = (
  id: string,
  thickness: number,
  numLayers: number,
): PcbBoard => ({
  type: "pcb_board",
  pcb_board_id: id,
  center: { x: 0, y: 0 },
  width: 40,
  height: 20,
  thickness,
  num_layers: numLayers,
  material: "flex",
})

const createBend = (
  id: string,
  boardId: string,
  radius: number,
  angle = 90,
): PcbBend => ({
  type: "pcb_bend",
  pcb_bend_id: id,
  pcb_board_id: boardId,
  start: { x: 0, y: -10 },
  end: { x: 0, y: 10 },
  bend_radius: radius,
  bend_angle: angle,
  bend_side: "left",
})

// Import the function - will be available after build
import { checkPcbBendRadius } from "../../index"

test("detects bend radius below minimum for 2-layer board", () => {
  const board = createBoard("board", 0.12, 2)
  // IPC-2223: 10 * 0.12 = 1.2 mm minimum for 2-layer flex
  const bend = createBend("bend", "board", 0.5) // Below minimum

  const errors = checkPcbBendRadius([board, bend])
  expect(errors.length).toBe(1)
  expect(errors[0]?.message).toContain("below the minimum 1.2 mm")
  expect(errors[0]?.message).toContain("2-layer")
})

test("passes when bend radius meets minimum for 2-layer board", () => {
  const board = createBoard("board", 0.12, 2)
  // IPC-2223: 10 * 0.12 = 1.2 mm minimum for 2-layer flex
  const bend = createBend("bend", "board", 1.5) // Above minimum

  const errors = checkPcbBendRadius([board, bend])
  expect(errors.length).toBe(0)
})

test("detects bend radius below minimum for 1-layer board", () => {
  const board = createBoard("board", 0.1, 1)
  // IPC-2223: 6 * 0.1 = 0.6 mm minimum for 1-layer flex
  const bend = createBend("bend", "board", 0.3) // Below minimum

  const errors = checkPcbBendRadius([board, bend])
  expect(errors.length).toBe(1)
  expect(errors[0]?.message).toContain("below the minimum 0.6 mm")
  expect(errors[0]?.message).toContain("1-layer")
})

test("detects bend radius below minimum for multilayer board", () => {
  const board = createBoard("board", 0.2, 4)
  // IPC-2223: 20 * 0.2 = 4.0 mm minimum for multilayer flex
  const bend = createBend("bend", "board", 2.0) // Below minimum

  const errors = checkPcbBendRadius([board, bend])
  expect(errors.length).toBe(1)
  expect(errors[0]?.message).toContain("below the minimum 4 mm")
  expect(errors[0]?.message).toContain("4-layer")
})

test("returns empty array when no bends present", () => {
  const board = createBoard("board", 0.12, 2)
  const errors = checkPcbBendRadius([board])
  expect(errors.length).toBe(0)
})

test("ignores bends with missing board reference", () => {
  const bend = createBend("bend", "missing-board", 0.5)
  const errors = checkPcbBendRadius([bend])
  expect(errors.length).toBe(0)
})
