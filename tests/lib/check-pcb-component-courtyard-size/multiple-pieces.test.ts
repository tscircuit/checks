import { expect, test } from "bun:test"
import { checkPcbComponentCourtyardSize } from "../../../lib/check-pcb-component-courtyard-size"
import { component, courtyard } from "./fixtures"

test("combines multiple courtyard pieces without requiring a single rectangle", () => {
  const left = {
    ...courtyard,
    center: { x: -1.125, y: 0 },
    width: 2.25,
    height: 3,
  }
  const right = {
    ...left,
    pcb_courtyard_rect_id: "right",
    center: { x: 1.125, y: 0 },
  }
  expect(checkPcbComponentCourtyardSize([component, left, right])).toEqual([])
})
