import { expect, test } from "bun:test"
import type {
  AnyCircuitElement,
  PcbComponent,
  PcbPlatedHole,
  PcbSmtPad,
} from "circuit-json"
import {
  bend,
  board,
  pad,
  placementIds,
  stiffener,
  via,
} from "../fixtures/pcb-bend-zones"
import { runAllPlacementChecks } from "../../index"

const component = (
  id: string,
  width: number,
  height: number,
  x = 0,
  y = 0,
): PcbComponent => ({
  type: "pcb_component",
  pcb_component_id: id,
  source_component_id: `src_${id}`,
  center: { x, y },
  width,
  height,
  layer: "top",
  rotation: 0,
})

const componentPad = (
  id: string,
  componentId: string,
  x: number,
  y: number,
): Extract<PcbSmtPad, { shape: "rect" }> => ({
  ...pad(id, x, y),
  pcb_component_id: componentId,
})

test("allows small SMD components in a gentle curve when sag <= 0.01 mm", async () => {
  const gentleBend = { ...bend, bend_radius: 20, bend_angle: 45 }
  // 1 mm 0402 LED across a 20 mm radius bend: sag = 1^2 / (8 * 20) = 0.00625 mm <= 0.01 mm
  const circuit: AnyCircuitElement[] = [
    board,
    gentleBend,
    component("led_0402", 1, 0.5),
    componentPad("led_pad_1", "led_0402", -0.3, 0),
    componentPad("led_pad_2", "led_0402", 0.3, 0),
  ]
  expect(placementIds(circuit)).toEqual([])
  const allPlacement = await runAllPlacementChecks(circuit)
  expect(
    allPlacement.filter(
      (error) =>
        "pcb_placement_error_id" in error &&
        error.pcb_placement_error_id.startsWith("bend_"),
    ),
  ).toEqual([])
})

test("rejects large components in a gentle curve and small components in a tight fold", () => {
  const gentleBend = { ...bend, bend_radius: 20, bend_angle: 45 }
  // 2 mm part across a 20 mm radius bend: sag = 4 / 160 = 0.025 mm > 0.01 mm
  expect(
    placementIds([
      board,
      gentleBend,
      component("large_ic", 2, 2),
      componentPad("ic_pad", "large_ic", 0, 0),
    ]),
  ).toEqual(["bend_zone_bend_ic_pad"])

  // Same 1 mm 0402 LED across a tight 2 mm fold: sag = 1 / 16 = 0.0625 mm > 0.01 mm
  const tightFold = { ...bend, bend_radius: 2, bend_angle: 90 }
  expect(
    placementIds([
      board,
      tightFold,
      component("led_0402", 1, 0.5),
      componentPad("led_pad", "led_0402", 0, 0),
    ]),
  ).toEqual(["bend_zone_bend_led_pad"])
})

test("measures component span perpendicular to the bend axis", () => {
  // Vertical bend axis (along Y) curves across X
  const gentleBend = { ...bend, bend_radius: 20, bend_angle: 45 }

  // 1 mm across X (sag = 0.00625 mm <= 0.01 mm), 6 mm along Y (parallel to axis)
  expect(
    placementIds([
      board,
      gentleBend,
      component("along_axis", 1, 6),
      componentPad("pad_along", "along_axis", 0, 0),
    ]),
  ).toEqual([])

  // 6 mm across X (sag = 36 / 160 = 0.225 mm > 0.01 mm), 1 mm along Y
  expect(
    placementIds([
      board,
      gentleBend,
      component("across_axis", 6, 1),
      componentPad("pad_across", "across_axis", 0, 0),
    ]),
  ).toEqual(["bend_zone_bend_pad_across"])
})

test("still rejects vias, plated holes, stiffeners, and standalone pads in gentle curves", () => {
  const gentleBend = { ...bend, bend_radius: 20, bend_angle: 45 }
  const platedHole: PcbPlatedHole = {
    type: "pcb_plated_hole",
    pcb_plated_hole_id: "plated",
    pcb_component_id: "led_0402",
    shape: "circle",
    x: 0,
    y: 0,
    outer_diameter: 0.5,
    hole_diameter: 0.2,
    layers: ["top", "bottom"],
  }
  const ids = placementIds([
    board,
    gentleBend,
    component("led_0402", 1, 0.5),
    via("via_1", 0, 2),
    platedHole,
    stiffener,
    pad("bare_pad", 0, -2),
  ])
  expect(ids.sort()).toEqual([
    "bend_zone_bend_bare_pad",
    "bend_zone_bend_plated",
    "bend_zone_bend_stiffener",
    "bend_zone_bend_via_1",
  ])
})
