import { expect, test } from "bun:test"
import { convertCircuitJsonToPcbSvg } from "circuit-to-svg"
import { checkPcbTraceSelfShorts } from "../../index"
import { ddrClockViaApproach } from "./via-approach-bend-fixture"

test("CK_N_TRUNK enters its own via through a 90 degree bend", () => {
  const circuit = ddrClockViaApproach()
  const errors = checkPcbTraceSelfShorts(circuit)
  expect(
    convertCircuitJsonToPcbSvg([...circuit, ...errors], {
      shouldDrawErrors: true,
      showErrorsInTextOverlay: true,
      viewport: { minX: 12.4, minY: 1.6, maxX: 13.5, maxY: 2.7 },
    }),
  ).toMatchSvgSnapshot(import.meta.path)
  expect(errors).toEqual([])
})
