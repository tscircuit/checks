import { expect, test } from "bun:test"
import type { AnyCircuitElement, PcbBend, PcbBoard } from "circuit-json"
import { checkPcbBendRadius, runAllPlacementChecks } from "../../index"

const makeBoard = (overrides: Partial<PcbBoard> = {}): PcbBoard => ({
  type: "pcb_board",
  pcb_board_id: "board_1",
  center: { x: 0, y: 0 },
  width: 40,
  height: 20,
  thickness: 0.12,
  num_layers: 2,
  material: "flex",
  ...overrides,
})

const makeBend = (overrides: Partial<PcbBend> = {}): PcbBend => ({
  type: "pcb_bend",
  pcb_bend_id: "pcb_bend_1",
  pcb_board_id: "board_1",
  name: "B1",
  start: { x: 0, y: -10 },
  end: { x: 0, y: 10 },
  bend_radius: 0.5,
  bend_angle: 90,
  bend_side: "left",
  ...overrides,
})

test("checkPcbBendRadius flags bends tighter than IPC-2223 layer-count minimums", async () => {
  // 2-layer 0.12 mm -> min 1.2 mm
  const twoLayerTooTight: AnyCircuitElement[] = [
    makeBoard({ num_layers: 2, thickness: 0.12 }),
    makeBend({ bend_radius: 0.5 }),
  ]
  const twoLayerErrors = checkPcbBendRadius(twoLayerTooTight)
  expect(twoLayerErrors).toHaveLength(1)
  expect(twoLayerErrors[0]!.pcb_placement_error_id).toBe(
    "bend_radius_pcb_bend_1",
  )
  expect(twoLayerErrors[0]!.message).toContain(
    "radius 0.5 mm is below the 1.2 mm minimum (10x thickness) for a 2-layer 0.12 mm flex board",
  )

  // Also wired into runAllPlacementChecks
  const placementErrors = await runAllPlacementChecks(twoLayerTooTight)
  expect(
    placementErrors.some(
      (error) =>
        error.type === "pcb_placement_error" &&
        error.pcb_placement_error_id === "bend_radius_pcb_bend_1",
    ),
  ).toBe(true)

  // Exact boundary passes (floating-point safe)
  expect(
    checkPcbBendRadius([
      makeBoard({ num_layers: 2, thickness: 0.12 }),
      makeBend({ bend_radius: 1.2 }),
    ]),
  ).toEqual([])

  // 1-layer 0.1 mm -> min 0.6 mm (6x)
  expect(
    checkPcbBendRadius([
      makeBoard({ num_layers: 1, thickness: 0.1 }),
      makeBend({ bend_radius: 0.59 }),
    ]),
  ).toHaveLength(1)
  expect(
    checkPcbBendRadius([
      makeBoard({ num_layers: 1, thickness: 0.1 }),
      makeBend({ bend_radius: 0.6 }),
    ]),
  ).toEqual([])

  // 4-layer (multilayer) 0.15 mm -> min 3 mm (20x)
  const fourLayerErrors = checkPcbBendRadius([
    makeBoard({ num_layers: 4, thickness: 0.15 }),
    makeBend({ bend_radius: 2.5 }),
  ])
  expect(fourLayerErrors).toHaveLength(1)
  expect(fourLayerErrors[0]!.message).toContain(
    "radius 2.5 mm is below the 3 mm minimum (20x thickness) for a 4-layer 0.15 mm flex board",
  )
  expect(
    checkPcbBendRadius([
      makeBoard({ num_layers: 4, thickness: 0.15 }),
      makeBend({ bend_radius: 3 }),
    ]),
  ).toEqual([])

  // Non-matching board id is ignored
  expect(
    checkPcbBendRadius([
      makeBoard({ pcb_board_id: "other_board" }),
      makeBend({ bend_radius: 0.05 }),
    ]),
  ).toEqual([])

  // Non-positive layer counts and flat (0-angle) bends are skipped
  expect(
    checkPcbBendRadius([
      makeBoard({ num_layers: 0, thickness: 0.12 }),
      makeBend({ bend_radius: 0.05 }),
    ]),
  ).toEqual([])
  expect(
    checkPcbBendRadius([
      makeBoard({ num_layers: 2, thickness: 0.12 }),
      makeBend({ bend_radius: 0.05, bend_angle: 0 }),
    ]),
  ).toEqual([])

  // Non-flex board reports "board" rather than "flex board"
  const rigidErrors = checkPcbBendRadius([
    makeBoard({ material: "fr4", num_layers: 2, thickness: 1.6 }),
    makeBend({ bend_radius: 1 }),
  ])
  expect(rigidErrors).toHaveLength(1)
  expect(rigidErrors[0]!.message).toContain("for a 2-layer 1.6 mm board")
})
