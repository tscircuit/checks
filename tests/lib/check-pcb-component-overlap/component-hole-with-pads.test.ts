import { expect, test } from "bun:test"
import type { PcbSmtPad } from "circuit-json"
import { checkPcbComponentOverlap } from "lib/check-pcb-components-overlap/checkPcbComponentOverlap"
import { polygonPadFixture } from "../../fixtures/polygon-pad-overlap"

test("component mounting holes remain checked when the component also has pads", () => {
  const { source, component, pad, hole } = polygonPadFixture()
  const mountingHole = {
    ...hole,
    pcb_component_id: component.pcb_component_id,
    x: 8,
    y: 8,
    hole_diameter: 2,
  }
  const otherPad: PcbSmtPad = {
    type: "pcb_smtpad",
    pcb_smtpad_id: "other_pad",
    shape: "circle",
    x: 8.5,
    y: 8,
    radius: 0.25,
    layer: "top",
  }
  const errors = checkPcbComponentOverlap([
    source,
    component,
    pad,
    mountingHole,
    otherPad,
  ])
  expect(errors).toHaveLength(1)
  expect(errors[0].pcb_hole_ids).toEqual([mountingHole.pcb_hole_id])
  expect(errors[0].pcb_smtpad_ids).toEqual([otherPad.pcb_smtpad_id])
})
