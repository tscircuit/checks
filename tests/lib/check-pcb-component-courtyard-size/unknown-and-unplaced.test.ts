import { expect, test } from "bun:test"
import { checkPcbComponentCourtyardSize } from "../../../lib/check-pcb-component-courtyard-size"
import { component, courtyard } from "./fixtures"

test("does not infer body dimensions from copper or validate unplaced parts", () => {
  expect(
    checkPcbComponentCourtyardSize([
      { ...component, body_outline: undefined },
      courtyard,
    ]),
  ).toEqual([])
  expect(
    checkPcbComponentCourtyardSize([
      { ...component, do_not_place: true },
      courtyard,
    ]),
  ).toEqual([])
  expect(checkPcbComponentCourtyardSize([component])).toEqual([])
})
