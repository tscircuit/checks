import { expect, test } from "bun:test"
import type { AnyCircuitElement } from "circuit-json"
import { convertCircuitJsonToPcbSvg } from "circuit-to-svg"
import { checkPcbCopperOverKeepout } from "lib/check-pcb-copper-over-keepout"
import { runAllPlacementChecks } from "lib/run-all-checks"

const baseBoard: AnyCircuitElement[] = [
  {
    type: "pcb_board",
    pcb_board_id: "pcb_board_1",
    center: { x: 0, y: 0 },
    width: 14,
    height: 8,
    thickness: 1.6,
    num_layers: 2,
    material: "fr4",
  },
  {
    type: "source_net",
    source_net_id: "net_gnd",
    name: "GND",
    member_source_group_ids: [],
  },
]

test("reports copper pour overlapping antenna keepout even when placements and traces are allowed", async () => {
  const circuitJson: AnyCircuitElement[] = [
    ...baseBoard,
    {
      type: "pcb_copper_pour",
      pcb_copper_pour_id: "pcb_copper_pour_gnd_top",
      shape: "rect",
      layer: "top",
      center: { x: 0, y: 0 },
      width: 12,
      height: 6,
      covered_with_solder_mask: true,
      source_net_id: "net_gnd",
    },
    {
      type: "pcb_keepout",
      pcb_keepout_id: "pcb_keepout_antenna",
      shape: "rect",
      center: { x: 4, y: 0 },
      width: 3,
      height: 4,
      layers: ["top"],
      description: "Antenna clearance",
      allow_placements: true,
      allow_traces: true,
    },
    {
      type: "pcb_silkscreen_text",
      pcb_silkscreen_text_id: "text_label",
      anchor_position: { x: 4, y: -2.8 },
      anchor_alignment: "center",
      font: "tscircuit2024",
      font_size: 0.3,
      layer: "top",
      text: "POUR OVER KEEPOUT",
    },
  ]

  const errors = checkPcbCopperOverKeepout(circuitJson)
  expect(errors).toHaveLength(1)
  expect(errors[0]?.type).toBe("pcb_placement_error")
  expect(errors[0]?.message).toContain("Antenna clearance")

  expect(
    convertCircuitJsonToPcbSvg([...circuitJson, ...errors], {
      shouldDrawErrors: true,
    }),
  ).toMatchSvgSnapshot(import.meta.path, "copper-pour-over-rect-keepout")

  const placementErrors = await runAllPlacementChecks(circuitJson)
  expect(
    placementErrors.some(
      (error) =>
        "pcb_placement_error_id" in error &&
        error.pcb_placement_error_id ===
          "copper_over_keepout_pcb_copper_pour_gnd_top_pcb_keepout_antenna",
    ),
  ).toBe(true)
})

test("ignores copper pours on other layers and BRep pours with exact cutouts around keepouts", () => {
  const circuitJson: AnyCircuitElement[] = [
    ...baseBoard,
    {
      type: "pcb_copper_pour",
      pcb_copper_pour_id: "pcb_copper_pour_carved",
      shape: "brep",
      layer: "top",
      covered_with_solder_mask: true,
      source_net_id: "net_gnd",
      brep_shape: {
        outer_ring: {
          vertices: [
            { x: -6, y: -3 },
            { x: 6, y: -3 },
            { x: 6, y: 3 },
            { x: -6, y: 3 },
          ],
        },
        inner_rings: [
          {
            vertices: [
              { x: -1, y: -1 },
              { x: 1, y: -1 },
              { x: 1, y: 1 },
              { x: -1, y: 1 },
            ],
          },
        ],
      },
    },
    {
      type: "pcb_copper_pour",
      pcb_copper_pour_id: "pcb_copper_pour_bottom",
      shape: "rect",
      layer: "bottom",
      center: { x: 0, y: 0 },
      width: 12,
      height: 6,
      covered_with_solder_mask: true,
      source_net_id: "net_gnd",
    },
    {
      type: "pcb_keepout",
      pcb_keepout_id: "pcb_keepout_exact_window",
      shape: "rect",
      center: { x: 0, y: 0 },
      width: 2,
      height: 2,
      layers: ["top"],
    },
  ]

  expect(checkPcbCopperOverKeepout(circuitJson)).toHaveLength(0)
})

test("detects circular and outline keepout overlaps and emits advisory warnings when warning_only is true", () => {
  const circuitJson: AnyCircuitElement[] = [
    ...baseBoard,
    {
      type: "pcb_copper_pour",
      pcb_copper_pour_id: "pcb_copper_pour_top",
      shape: "rect",
      layer: "top",
      center: { x: 0, y: 0 },
      width: 10,
      height: 6,
      covered_with_solder_mask: true,
      source_net_id: "net_gnd",
    },
    {
      type: "pcb_keepout",
      pcb_keepout_id: "pcb_keepout_circle_advisory",
      shape: "circle",
      center: { x: -2, y: 0 },
      radius: 1,
      layers: ["top"],
      warning_only: true,
    },
    {
      type: "pcb_keepout",
      pcb_keepout_id: "pcb_keepout_outline_hard",
      shape: "outline",
      stroke_width: 0.1,
      outline: [
        { x: 2, y: -1 },
        { x: 4, y: -1 },
        { x: 3, y: 1 },
      ],
      layers: ["top"],
    },
  ]

  const diagnostics = checkPcbCopperOverKeepout(circuitJson)
  expect(diagnostics).toHaveLength(2)

  const warning = diagnostics.find(
    (d) => d.type === "pcb_keepout_overlap_warning",
  )
  expect(warning).toBeDefined()
  expect(warning?.pcb_keepout_id).toBe("pcb_keepout_circle_advisory")
  expect(warning?.center?.x).toBeCloseTo(-2, 1)
  expect(warning?.center?.y).toBeCloseTo(0, 1)

  const hardError = diagnostics.find((d) => d.type === "pcb_placement_error")
  expect(hardError).toBeDefined()
  expect(hardError?.pcb_placement_error_id).toBe(
    "copper_over_keepout_pcb_copper_pour_top_pcb_keepout_outline_hard",
  )
})
