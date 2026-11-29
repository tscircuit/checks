import { expect, test } from "bun:test"
import type { AnyCircuitElement } from "circuit-json"
import { checkPcbComponentOverlap } from "lib/check-pcb-components-overlap/checkPcbComponentOverlap"
import { polygonPadFixture } from "../../fixtures/polygon-pad-overlap"

test("through-hole pads overlap inner-layer copper only within their physical layer span", () => {
  const { source, component, pad } = polygonPadFixture()
  const board: AnyCircuitElement = {
    type: "pcb_board",
    pcb_board_id: "board",
    center: { x: 0, y: 0 },
    width: 20,
    height: 20,
    thickness: 1.6,
    num_layers: 4,
    material: "fr4",
  }
  const innerPad: AnyCircuitElement = {
    type: "pcb_smtpad",
    pcb_smtpad_id: "inner_pad",
    shape: "circle",
    x: 3,
    y: 4,
    radius: 0.1,
    layer: "inner2",
  }
  expect(
    checkPcbComponentOverlap([board, source, component, pad, innerPad]),
  ).toHaveLength(1)
  expect(
    checkPcbComponentOverlap([
      board,
      source,
      component,
      { ...pad, layers: ["top", "inner1"] },
      innerPad,
    ]),
  ).toHaveLength(0)
})
