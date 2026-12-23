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
  const gap = { clear: true, startX: -0.75, endX: 0.75 }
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

test("both rounded wire tips reach J1.2 with their centers outside the ring", async () => {
  // The centers are 0.82 mm from the pin. The ring radius is 0.75 mm, the wire radius 0.1 mm.
  const board = await renderThroughPadBoard({
    clear: true,
    startX: -0.58,
    endX: 0.58,
  })
  expect(await runAllRoutingChecks(board)).toEqual([])
})

test("without a pad ID the exit on J1.2 identifies the missing entry", async () => {
  const board = await renderThroughPadBoard({
    clear: true,
    omitPadId: true,
    startX: -0.75,
  })
  expect(await runAllRoutingChecks(board)).toMatchObject([
    {
      message: "Incoming top wire does not touch J1.pin2",
      center: { x: -0.75, y: 0.75 },
    },
  ])
})

test("without a pad ID the entry on J1.2 identifies the missing exit", async () => {
  const board = await renderThroughPadBoard({
    clear: true,
    omitPadId: true,
    endX: 0.75,
  })
  expect(await runAllRoutingChecks(board)).toMatchObject([
    {
      message: "Outgoing bottom wire does not touch J1.pin2",
      center: { x: 0.75, y: -0.75 },
    },
  ])
})

const contactView = {
  width: 900,
  height: 675,
  shouldDrawErrors: true,
  showErrorsInTextOverlay: true,
  shouldDrawRatsNest: false,
  includeVersion: false,
}

test("the incoming top wire stops short of J1.2", async () => {
  // Shift the layer change toward R1. Only the bottom wire crosses the pad.
  const gap = { clear: true, startX: -1.5, endX: -1.5 }
  const board = await renderThroughPadBoard(gap)
  const expanded = await renderThroughPadBoard({
    ...gap,
    explicitContacts: true,
  })
  const errors = await runAllRoutingChecks(board)

  expect(errors).toHaveLength(1)
  expect(errors).toEqual(await runAllRoutingChecks(expanded))
  expect(errors[0].message).toContain(
    "Incoming top wire does not touch J1.pin2",
  )
  expect(errors[0]).toMatchObject({ center: { x: -1.5, y: 1.5 } })
  await expect(
    convertCircuitJsonToPcbSvg([...board, ...errors], {
      ...contactView,
      layer: "top",
      viewport: { minX: -9, minY: -2, maxX: 4.5, maxY: 8.5 },
    }),
  ).toMatchSvgSnapshot(import.meta.path, "through-pad-incoming-gap")
})

test("the outgoing bottom wire stops short of J1.2", async () => {
  // Shift the layer change toward C1. Only the top wire crosses the pad.
  const gap = { clear: true, startX: 1.5, endX: 1.5 }
  const board = await renderThroughPadBoard(gap)
  const expanded = await renderThroughPadBoard({
    ...gap,
    explicitContacts: true,
  })
  const errors = await runAllRoutingChecks(board)

  expect(errors).toHaveLength(1)
  expect(errors).toEqual(await runAllRoutingChecks(expanded))
  expect(errors[0].message).toContain(
    "Outgoing bottom wire does not touch J1.pin2",
  )
  expect(errors[0]).toMatchObject({ center: { x: 1.5, y: -1.5 } })
  await expect(
    convertCircuitJsonToPcbSvg([...board, ...errors], {
      ...contactView,
      layer: "bottom",
      viewport: { minX: -4.5, minY: -12, maxX: 13.5, maxY: 2 },
    }),
  ).toMatchSvgSnapshot(import.meta.path, "through-pad-outgoing-gap")
})
