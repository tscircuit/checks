import { expect, test } from "bun:test"
import type { AnyCircuitElement, PcbBend, PcbBoard } from "circuit-json"
import { checkPcbMinBendRadius } from "../../index"

const board = (overrides: Record<string, unknown> = {}): PcbBoard =>
  ({
    type: "pcb_board",
    pcb_board_id: "board",
    center: { x: 0, y: 0 },
    width: 40,
    height: 20,
    thickness: 0.12,
    num_layers: 2,
    material: "flex",
    ...overrides,
  }) as PcbBoard

const bend = (overrides: Record<string, unknown> = {}): PcbBend =>
  ({
    type: "pcb_bend",
    pcb_bend_id: "bend",
    pcb_board_id: "board",
    start: { x: 0, y: -5 },
    end: { x: 0, y: 5 },
    bend_angle: 90,
    bend_radius: 1,
    bend_side: "left",
    ...overrides,
  }) as PcbBend

test("flags a radius below the IPC-2223 minimum for the board", () => {
  // 2-layer 0.12 mm board: minimum 10 x 0.12 = 1.2 mm
  const circuit: AnyCircuitElement[] = [board(), bend({ bend_radius: 0.05 })]
  const errors = checkPcbMinBendRadius(circuit)
  expect(errors).toHaveLength(1)
  expect(errors[0]!.type).toBe("pcb_placement_error")
  expect(errors[0]!.pcb_placement_error_id).toBe("bend_radius_bend")
  expect(errors[0]!.message).toContain("0.05 mm")
  expect(errors[0]!.message).toContain("1.2 mm")
})

test("a radius at the minimum passes; below it fails, per layer count", () => {
  const cases = [
    { num_layers: 1, thickness: 0.1, min: 0.6 },
    { num_layers: 2, thickness: 0.12, min: 1.2 },
    { num_layers: 4, thickness: 0.12, min: 2.4 },
  ]
  for (const { num_layers, thickness, min } of cases) {
    expect(
      checkPcbMinBendRadius([
        board({ num_layers, thickness }),
        bend({ bend_radius: min }),
      ]),
    ).toHaveLength(0)
    expect(
      checkPcbMinBendRadius([
        board({ num_layers, thickness }),
        bend({ bend_radius: min - 0.01 }),
      ]),
    ).toHaveLength(1)
  }
})

test("messages use the bend name, or an unnamed label, and never include IDs", () => {
  for (const named of [true, false]) {
    const circuit: AnyCircuitElement[] = [
      board({ pcb_board_id: "pcb_board_private_91" }),
      bend({
        pcb_bend_id: "pcb_bend_private_92",
        pcb_board_id: "pcb_board_private_91",
        bend_radius: 0.5,
        name: named ? "FOLD" : undefined,
      }),
    ]
    const errors = checkPcbMinBendRadius(circuit)
    expect(errors).toHaveLength(1)
    expect(errors[0]!.message).toContain(named ? "FOLD" : "unnamed bend")
    expect(errors[0]!.message).not.toMatch(
      /\b(?:pcb|source|schematic|subcircuit)_[a-z0-9_]+\b/i,
    )
  }
})

test("boards without thickness or layer count are skipped", () => {
  expect(
    checkPcbMinBendRadius([
      board({ thickness: undefined }),
      bend({ bend_radius: 0.05 }),
    ]),
  ).toHaveLength(0)
  expect(
    checkPcbMinBendRadius([
      board({ num_layers: undefined }),
      bend({ bend_radius: 0.05 }),
    ]),
  ).toHaveLength(0)
})
