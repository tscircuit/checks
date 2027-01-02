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

const incomingGapMessage =
  "Trace [R1.2 to J1.2] is not connected to J1.pin2 (incoming on top)"
const outgoingGapMessage =
  "Trace [R1.2 to J1.2] is not connected to J1.pin2 (outgoing on bottom)"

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

  expect(errors).toEqual(expandedErrors)
  expect(errors).toMatchObject([
    { center: { x: 2.5, y: -2.5 } }, // H2
    { center: { x: 5, y: -5 } }, // nearest point on the trace to H1
    { center: { x: -2.725, y: 2.725 } }, // wire midpoint in the notch
  ])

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

  expect(errors).toMatchObject([
    { message: incomingGapMessage, center: contact },
  ])
  const compact = [
    ...components,
    { ...trace, route: [...incoming, transition, ...outgoing] },
  ]
  expect(await runAllRoutingChecks(compact)).toEqual(errors)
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

  expect(errors).toMatchObject([
    { message: outgoingGapMessage, center: contact },
  ])
  const compact = [
    ...components,
    { ...trace, route: [...incoming, transition, ...outgoing] },
  ]
  expect(await runAllRoutingChecks(compact)).toEqual(errors)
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

test("routing around the notch and drills leaves both routes connected", async () => {
  const { components, trace, top, pad, bottom, incoming, outgoing } =
    await renderThroughPadBoard()
  const compact = [
    ...components,
    { ...trace, route: [...incoming, pad, ...outgoing] },
  ]
  const route = [
    ...incoming,
    { ...top, ...pad.start },
    pad,
    { ...bottom, ...pad.end },
    ...outgoing,
  ]
  const expanded = [...components, { ...trace, route }]

  expect(await runAllPlacementChecks(compact)).toEqual([])
  expect(await runAllRoutingChecks(compact)).toEqual([])
  expect(await runAllRoutingChecks(expanded)).toEqual([])
})

test("a pad reference cannot bridge a gap on both sides of J1.2", async () => {
  const { components, trace, top, pad, bottom, incoming, outgoing } =
    await renderThroughPadBoard()
  const start = { x: -0.75, y: 0.75 }
  const end = { x: 0.75, y: -0.75 }
  const transition = { ...pad, start, end }
  const compact = [
    ...components,
    { ...trace, route: [...incoming, transition, ...outgoing] },
  ]
  const route = [
    ...incoming,
    { ...top, ...start },
    transition,
    { ...bottom, ...end },
    ...outgoing,
  ]
  const expanded = [...components, { ...trace, route }]

  const errors = await runAllRoutingChecks(compact)
  expect(errors).toEqual(await runAllRoutingChecks(expanded))
  expect(errors).toHaveLength(1)
  expect(errors[0].message).toContain(
    "missing a connection to through-hole pad J1.pin2",
  )
})

test("both rounded wire tips reach J1.2 with their centers outside the ring", async () => {
  const { components, trace, pad, incoming, outgoing } =
    await renderThroughPadBoard()
  // Wire centers at radius 0.82 mm still reach the 0.75 mm ring with 0.1 mm caps.
  const start = { x: -0.58, y: 0.58 }
  const end = { x: 0.58, y: -0.58 }
  const route = [...incoming, { ...pad, start, end }, ...outgoing]
  expect(
    await runAllRoutingChecks([...components, { ...trace, route }]),
  ).toEqual([])
})

test("without a pad ID the exit on J1.2 identifies the missing entry", async () => {
  const { components, trace, pad, incoming, outgoing } =
    await renderThroughPadBoard()
  const start = { x: -0.75, y: 0.75 }
  const route = [
    ...incoming,
    { ...pad, pcb_plated_hole_id: undefined, start },
    ...outgoing,
  ]
  const errors = await runAllRoutingChecks([...components, { ...trace, route }])
  expect(errors).toMatchObject([{ message: incomingGapMessage, center: start }])
})

test("without a pad ID the entry on J1.2 identifies the missing exit", async () => {
  const { components, trace, pad, incoming, outgoing } =
    await renderThroughPadBoard()
  const end = { x: 0.75, y: -0.75 }
  const route = [
    ...incoming,
    { ...pad, pcb_plated_hole_id: undefined, end },
    ...outgoing,
  ]
  const errors = await runAllRoutingChecks([...components, { ...trace, route }])
  expect(errors).toMatchObject([{ message: outgoingGapMessage, center: end }])
})
