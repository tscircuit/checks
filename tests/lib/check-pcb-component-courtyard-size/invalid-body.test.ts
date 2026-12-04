import { expect, test } from "bun:test"
import { checkPcbComponentCourtyardSize } from "../../../lib/check-pcb-component-courtyard-size"
import { component, courtyard, source } from "./fixtures"

test("invalid body geometry cannot silently pass the containment check", () => {
  expect(() =>
    checkPcbComponentCourtyardSize([
      source,
      {
        ...component,
        body_outline: [
          { x: -1, y: -1 },
          { x: 1, y: 1 },
          { x: -1, y: 1 },
          { x: 1, y: -1 },
        ],
      },
      courtyard,
    ]),
  ).toThrow("D_VM_TVS has an invalid physical body outline")
})
