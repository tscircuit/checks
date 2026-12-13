import { expect, test } from "bun:test"
import type { AnyCircuitElement } from "circuit-json"
import { convertCircuitJsonToPcbSvg } from "circuit-to-svg"
import { checkCourtyardOverlap } from "lib/check-courtyard-overlap/checkCourtyardOverlap"

const pcbBoard: AnyCircuitElement = {
  type: "pcb_board",
  pcb_board_id: "pcb_board_1",
  center: { x: 1, y: 0 },
  width: 12,
  height: 8,
  thickness: 1.6,
  num_layers: 2,
  material: "fr4",
}

const makeComponents = (
  layerA: "top" | "bottom" = "top",
  layerB: "top" | "bottom" = "top",
): AnyCircuitElement[] => [
  {
    type: "source_component",
    source_component_id: "sc_1",
    name: "U1",
    ftype: "simple_chip",
  },
  {
    type: "source_component",
    source_component_id: "sc_2",
    name: "U2",
    ftype: "simple_chip",
  },
  {
    type: "pcb_component",
    pcb_component_id: "pc_1",
    source_component_id: "sc_1",
    center: { x: 0, y: 0 },
    width: 2,
    height: 2,
    rotation: 0,
    layer: layerA,
    obstructs_within_bounds: true,
  },
  {
    type: "pcb_component",
    pcb_component_id: "pc_2",
    source_component_id: "sc_2",
    center: { x: 1, y: 0 },
    width: 2,
    height: 2,
    rotation: 0,
    layer: layerB,
    obstructs_within_bounds: true,
  },
]

test("detects overlapping pcb_courtyard_polygon elements and ignores separated or opposite-layer ones", () => {
  const overlapping: AnyCircuitElement[] = [
    ...makeComponents(),
    {
      type: "pcb_courtyard_polygon",
      pcb_courtyard_polygon_id: "poly_1",
      pcb_component_id: "pc_1",
      layer: "top",
      points: [
        { x: -1, y: -1 },
        { x: 1, y: -1 },
        { x: 1, y: 1 },
        { x: -1, y: 1 },
      ],
    },
    {
      type: "pcb_courtyard_polygon",
      pcb_courtyard_polygon_id: "poly_2",
      pcb_component_id: "pc_2",
      layer: "top",
      points: [
        { x: 0, y: -1 },
        { x: 2, y: -1 },
        { x: 2, y: 1 },
        { x: 0, y: 1 },
      ],
    },
  ]

  const errors = checkCourtyardOverlap(overlapping)
  expect(errors).toHaveLength(1)
  expect(errors[0]?.pcb_component_ids).toEqual(["pc_1", "pc_2"])

  expect(
    convertCircuitJsonToPcbSvg([pcbBoard, ...overlapping, ...errors], {
      shouldDrawErrors: true,
      showCourtyards: true,
    }),
  ).toMatchSvgSnapshot(import.meta.path, "polygon-overlap")

  const separated: AnyCircuitElement[] = [
    ...makeComponents(),
    overlapping[4]!,
    {
      type: "pcb_courtyard_polygon",
      pcb_courtyard_polygon_id: "poly_2",
      pcb_component_id: "pc_2",
      layer: "top",
      points: [
        { x: 5, y: -1 },
        { x: 7, y: -1 },
        { x: 7, y: 1 },
        { x: 5, y: 1 },
      ],
    },
  ]
  expect(checkCourtyardOverlap(separated)).toHaveLength(0)

  const oppositeLayer: AnyCircuitElement[] = [
    ...makeComponents("top", "bottom"),
    overlapping[4]!,
    {
      ...(overlapping[5] as Extract<
        AnyCircuitElement,
        { type: "pcb_courtyard_polygon" }
      >),
      layer: "bottom",
    },
  ]
  expect(checkCourtyardOverlap(oppositeLayer)).toHaveLength(0)
})

test("detects overlapping pcb_courtyard_pill elements and ignores separated pills", () => {
  const overlapping: AnyCircuitElement[] = [
    ...makeComponents(),
    {
      type: "pcb_courtyard_pill",
      pcb_courtyard_pill_id: "pill_1",
      pcb_component_id: "pc_1",
      layer: "top",
      center: { x: 0, y: 0 },
      width: 4,
      height: 2,
      radius: 1,
    },
    {
      type: "pcb_courtyard_pill",
      pcb_courtyard_pill_id: "pill_2",
      pcb_component_id: "pc_2",
      layer: "top",
      center: { x: 2.5, y: 0 },
      width: 4,
      height: 2,
      radius: 1,
    },
  ]

  const errors = checkCourtyardOverlap(overlapping)
  expect(errors).toHaveLength(1)
  expect(errors[0]?.pcb_component_ids).toEqual(["pc_1", "pc_2"])

  expect(
    convertCircuitJsonToPcbSvg([pcbBoard, ...overlapping, ...errors], {
      shouldDrawErrors: true,
      showCourtyards: true,
    }),
  ).toMatchSvgSnapshot(import.meta.path, "pill-overlap")

  // Corner of the pill bounding box should not overlap thanks to rounded endcaps
  const cornerClear: AnyCircuitElement[] = [
    ...makeComponents(),
    overlapping[4]!,
    {
      type: "pcb_courtyard_rect",
      pcb_courtyard_rect_id: "rect_2",
      pcb_component_id: "pc_2",
      layer: "top",
      center: { x: 2.1, y: 1.1 },
      width: 0.4,
      height: 0.4,
    },
  ]
  expect(checkCourtyardOverlap(cornerClear)).toHaveLength(0)
})
