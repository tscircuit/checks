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
  pcb_bend_id: "bend_1",
  pcb_board_id: "board_1",
  name: "B1",
  start: { x: 0, y: -10 },
  end: { x: 0, y: 10 },
  bend_radius: 0.5,
  bend_angle: 90,
  bend_side: "left",
  ...overrides,
})

test("flags 2-layer flex bend below 10x thickness and passes at boundary", async () => {
  const tooTight: AnyCircuitElement[] = [
    makeBoard(),
    makeBend({ bend_radius: 0.5 }),
  ]
  const errors = checkPcbBendRadius(tooTight)
  expect(errors).toHaveLength(1)
  expect(errors[0]?.pcb_placement_error_id).toBe("bend_radius_bend_1")
  expect(errors[0]?.message).toBe(
    "PCB bend B1 radius 0.5 mm is below the 1.2 mm minimum for a 2-layer 0.12 mm flex board",
  )

  const placementErrors = await runAllPlacementChecks(tooTight)
  expect(
    placementErrors.some(
      (error) =>
        "pcb_placement_error_id" in error &&
        error.pcb_placement_error_id === "bend_radius_bend_1",
    ),
  ).toBe(true)

  const exactMinimum: AnyCircuitElement[] = [
    makeBoard(),
    makeBend({ bend_radius: 1.2 }),
  ]
  expect(checkPcbBendRadius(exactMinimum)).toEqual([])
})

test("enforces 6x minimum for 1-layer and 20x minimum for multilayer boards", () => {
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

  const multilayerErrors = checkPcbBendRadius([
    makeBoard({ num_layers: 4, thickness: 0.15 }),
    makeBend({ bend_radius: 2.5 }),
  ])
  expect(multilayerErrors).toHaveLength(1)
  expect(multilayerErrors[0]?.message).toBe(
    "PCB bend B1 radius 2.5 mm is below the 3 mm minimum for a 4-layer 0.15 mm flex board",
  )
  expect(
    checkPcbBendRadius([
      makeBoard({ num_layers: 4, thickness: 0.15 }),
      makeBend({ bend_radius: 3 }),
    ]),
  ).toEqual([])
})

test("flags zero or tiny bend_radius on active bends, skips flat or degenerate bends, and formats non-flex boards", () => {
  expect(
    checkPcbBendRadius([makeBoard(), makeBend({ bend_radius: 0.05 })]),
  ).toHaveLength(1)
  expect(
    checkPcbBendRadius([makeBoard(), makeBend({ bend_radius: 0 })]),
  ).toHaveLength(1)

  for (const inactive of [
    makeBend({ bend_angle: 0, bend_radius: 0.05 }),
    makeBend({ end: { x: 0, y: -10 }, bend_radius: 0.05 }),
    makeBend({ pcb_board_id: "missing_board", bend_radius: 0.05 }),
  ]) {
    expect(checkPcbBendRadius([makeBoard(), inactive])).toEqual([])
  }

  const nonFlexErrors = checkPcbBendRadius([
    makeBoard({ material: "fr4", thickness: 1.6, num_layers: 2 }),
    makeBend({ bend_radius: 5 }),
  ])
  expect(nonFlexErrors).toHaveLength(1)
  expect(nonFlexErrors[0]?.message).toBe(
    "PCB bend B1 radius 5 mm is below the 16 mm minimum for a 2-layer 1.6 mm board",
  )
})
