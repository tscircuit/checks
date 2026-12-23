import { expect, test } from "bun:test"
import { convertCircuitJsonToPcbSvg } from "circuit-to-svg"
import { runAllPlacementChecks, runAllRoutingChecks } from "../../index"
import { renderThroughPadBoard } from "../fixtures/through-pad-drc"

test("through-pad DRC with and without explicit wire points at J1.2", async () => {
  const compact = await renderThroughPadBoard()
  const expanded = await renderThroughPadBoard({ explicitContacts: true })
  expect(await runAllPlacementChecks(compact)).toEqual([])

  const errors = await runAllRoutingChecks(compact)
  const expandedErrors = await runAllRoutingChecks(expanded)
  expect(expandedErrors).toHaveLength(3)
  expect(expandedErrors[0].message).toContain("accidental contact")
  expect(expandedErrors[1].message).toContain("gap: 0.050000mm")
  expect(expandedErrors[2].message).toContain("too close to board edge")

  // The compact route misses all three violations and reports a disconnected pin.
  expect(errors).toHaveLength(1)
  expect(errors[0].message).toContain(
    "missing a connection to through-hole pad J1.pin2",
  )

  await expect(
    convertCircuitJsonToPcbSvg([...compact, ...errors], {
      width: 1100,
      height: 980,
      shouldDrawErrors: true,
      showErrorsInTextOverlay: true,
      shouldDrawRatsNest: false,
      includeVersion: false,
    }),
  ).toMatchSvgSnapshot(import.meta.path)
})
