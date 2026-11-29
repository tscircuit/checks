import { expect, test } from "bun:test"
import { checkPcbComponentOverlap } from "lib/check-pcb-components-overlap/checkPcbComponentOverlap"
import { polygonPadFixture } from "../../fixtures/polygon-pad-overlap"

test("each overlap check rebuilds geometry after component rotation changes", () => {
  const { source, component, pad, hole } = polygonPadFixture()
  const circuit = [source, component, pad, hole]
  expect(checkPcbComponentOverlap(circuit)).toHaveLength(1)
  component.rotation = 0
  expect(checkPcbComponentOverlap(circuit)).toHaveLength(0)
  component.rotation = 90
  expect(checkPcbComponentOverlap(circuit.toReversed())).toHaveLength(1)
})
