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

  expect(errors).toEqual(expandedErrors)
  expect(errors).toMatchObject([
    { center: { x: 2.5, y: -2.5 } }, // H2
    { center: { x: 5, y: -5 } }, // nearest point on the trace to H1
    { center: { x: -2.725, y: 2.725 } }, // wire midpoint in the notch
  ])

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

test("moving the notch and drills clear leaves both routes connected", async () => {
  const compact = await renderThroughPadBoard({ clear: true })
  const expanded = await renderThroughPadBoard({
    clear: true,
    explicitContacts: true,
  })

  expect(await runAllPlacementChecks(compact)).toEqual([])
  expect(await runAllRoutingChecks(compact)).toEqual([])
  expect(await runAllRoutingChecks(expanded)).toEqual([])
})

test("a pad reference cannot bridge a gap to J1.2", async () => {
  const gap = { clear: true, contactOffset: 0.75 }
  const compact = await renderThroughPadBoard(gap)
  const expanded = await renderThroughPadBoard({
    ...gap,
    explicitContacts: true,
  })

  const errors = await runAllRoutingChecks(compact)
  expect(errors).toEqual(await runAllRoutingChecks(expanded))
  expect(errors).toHaveLength(1)
  expect(errors[0].message).toContain(
    "missing a connection to through-hole pad J1.pin2",
  )
})
