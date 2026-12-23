import { expect, test } from "bun:test"
import { convertCircuitJsonToPcbSvg } from "circuit-to-svg"
import { runAllPlacementChecks, runAllRoutingChecks } from "../../index"
import { renderThroughPadBoard } from "../fixtures/through-pad-drc"

const showErrors = {
  shouldDrawErrors: true,
  showErrorsInTextOverlay: true,
  shouldDrawRatsNest: false,
  includeVersion: false,
}

test("the same copper at J1.2 with and without explicit contacts", async () => {
  const { components, trace, top, pad, bottom } = await renderThroughPadBoard()
  const compact = [...components, trace]
  const route = [
    top,
    { ...top, ...pad.start },
    pad,
    { ...bottom, ...pad.end },
    bottom,
  ]
  const expanded = [...components, { ...trace, route }]

  expect(await runAllPlacementChecks(compact)).toEqual([])
  const errors = await runAllRoutingChecks(compact)
  const expandedErrors = await runAllRoutingChecks(expanded)
  expect(expandedErrors).toHaveLength(3)
  expect(expandedErrors[0].message).toContain("accidental contact")
  expect(expandedErrors[1].message).toContain("gap: 0.050000mm")
  expect(expandedErrors[2].message).toContain("too close to board edge")

  // The compact route misses the three violations and reports a disconnected pin.
  expect(errors).toHaveLength(1)
  expect(errors[0].message).toContain(
    "missing a connection to through-hole pad J1.pin2",
  )

  await expect(
    convertCircuitJsonToPcbSvg([...compact, ...errors], {
      ...showErrors,
      width: 1100,
      height: 980,
    }),
  ).toMatchSvgSnapshot(import.meta.path)
})

test("the incoming top wire stops short of J1.2", async () => {
  const { components, trace, top, pad, bottom, incoming, outgoing } =
    await renderThroughPadBoard()
  const contact = { x: -1.5, y: 1.5 }
  const transition = { ...pad, start: contact, end: contact }
  const route = [
    ...incoming,
    { ...top, ...contact },
    transition,
    { ...bottom, ...contact },
    ...outgoing,
  ]
  const board = [...components, { ...trace, route }]
  const errors = await runAllRoutingChecks(board)

  // Only the bottom wire touches the ring. The break on top goes unreported.
  expect(errors).toEqual([])
  await expect(
    convertCircuitJsonToPcbSvg([...board, ...errors], {
      ...showErrors,
      width: 900,
      height: 675,
      layer: "top",
      viewport: { minX: -9, minY: -2, maxX: 4.5, maxY: 8.5 },
    }),
  ).toMatchSvgSnapshot(import.meta.path, "through-pad-incoming-gap")
})

test("the outgoing bottom wire stops short of J1.2", async () => {
  const { components, trace, top, pad, bottom, incoming, outgoing } =
    await renderThroughPadBoard()
  const contact = { x: 1.5, y: -1.5 }
  const transition = { ...pad, start: contact, end: contact }
  const route = [
    ...incoming,
    { ...top, ...contact },
    transition,
    { ...bottom, ...contact },
    ...outgoing,
  ]
  const board = [...components, { ...trace, route }]
  const errors = await runAllRoutingChecks(board)

  // Only the top wire touches the ring. The break on the bottom goes unreported.
  expect(errors).toEqual([])
  await expect(
    convertCircuitJsonToPcbSvg([...board, ...errors], {
      ...showErrors,
      width: 900,
      height: 675,
      layer: "bottom",
      viewport: { minX: -4.5, minY: -12, maxX: 13.5, maxY: 2 },
    }),
  ).toMatchSvgSnapshot(import.meta.path, "through-pad-outgoing-gap")
})
