import { expect, test } from "bun:test"
import { Circuit, PcbTrace } from "@tscircuit/core"
import { convertCircuitJsonToPcbSvg } from "circuit-to-svg"
import { runAllRoutingChecks, runAllPlacementChecks } from "../../index"

async function renderBoard(
  route: "compact" | "expanded",
  { clear = false, contactOffset = 0.45 } = {},
) {
  const circuit = new Circuit()
  const notchBottom = clear ? 5 : 2
  // Offset H1 perpendicular to the 45° trace by its radius, half the wire and a 0.05 mm gap.
  const drillOffset = (0.5 + 0.1 + 0.05) / Math.SQRT2
  circuit.add(
    <board
      width={24}
      height={20}
      schematicDisabled
      routingDisabled
      minBoardEdgeClearance={0.2}
      minTraceToHoleEdgeClearance={0.2}
      outline={[
        { x: -9, y: -12.5 },
        { x: 15, y: -12.5 },
        { x: 15, y: 7.5 },
        { x: -2, y: 7.5 },
        { x: -2, y: notchBottom },
        { x: -4, y: notchBottom },
        { x: -4, y: 7.5 },
        { x: -9, y: 7.5 },
      ]}
    >
      <resistor
        name="R1"
        resistance="1k"
        footprint="0603"
        pcbX={-5.825}
        pcbY={5}
      />
      <pinheader name="J1" pinCount={3} pitch="2.54mm" />
      <capacitor
        name="C1"
        capacitance="100nF"
        footprint="0603"
        layer="bottom"
        pcbX={10.825}
        pcbY={-10}
      />
      <trace path={["R1.2", "J1.2", "C1.2"]} thickness={0.2} />
      <hole
        name="H1"
        shape="circle"
        diameter={1}
        pcbX={5 - drillOffset}
        pcbY={clear ? -7 : -5 - drillOffset}
      />
      <hole
        name="H2"
        shape="circle"
        diameter={1}
        pcbX={2.5}
        pcbY={clear ? -5 : -2.5}
      />
    </board>,
  )
  await circuit.renderUntilSettled()

  // Hand-route the same copper through J1.2 with or without redundant wire points.
  const source = circuit.db.source_trace.list()[0]!
  const [r1, j1, c1] = source.connected_source_port_ids.map(
    (id) =>
      circuit.db.pcb_port.list().find((port) => port.source_port_id === id)!,
  )
  const pin = circuit.db.pcb_plated_hole
    .list()
    .find((hole) => hole.pcb_port_id === j1.pcb_port_id)!
  const wire = { route_type: "wire", width: 0.2 } as const
  const top = {
    ...wire,
    layer: "top",
    x: r1.x,
    y: r1.y,
  } as const
  const bottom = {
    ...wire,
    layer: "bottom",
    x: c1.x,
    y: c1.y,
  } as const
  // At the default offset both contacts land on the 1.5 mm pad around the 1 mm drill.
  const pad = {
    route_type: "through_pad",
    pcb_plated_hole_id: pin.pcb_plated_hole_id,
    start: { x: pin.x - contactOffset, y: pin.y + contactOffset },
    end: { x: pin.x + contactOffset, y: pin.y - contactOffset },
    start_layer: top.layer,
    end_layer: bottom.layer,
    width: wire.width,
  } as const
  circuit.children[0]!.add(
    new PcbTrace({
      source_trace_id: source.source_trace_id,
      route:
        route === "expanded"
          ? [
              top,
              { ...top, ...pad.start },
              pad,
              { ...bottom, ...pad.end },
              bottom,
            ]
          : [top, pad, bottom],
    }),
  )
  await circuit.renderUntilSettled()
  return circuit.getCircuitJson()
}

test("through-pad DRC with and without explicit wire points at J1.2", async () => {
  const compact = await renderBoard("compact")
  const expanded = await renderBoard("expanded")
  expect(await runAllPlacementChecks(compact)).toEqual([])
  expect(compact.filter((el) => el.type.endsWith("_error"))).toEqual([])
  const errors = await runAllRoutingChecks(compact)
  const expandedErrors = await runAllRoutingChecks(expanded)
  expect(expandedErrors.map((error) => error.message)).toEqual([
    expect.stringContaining("accidental contact"),
    expect.stringContaining("gap: 0.050000mm"),
    expect.stringContaining("too close to board edge"),
  ])
  expect(errors).toEqual(expandedErrors)
  // Check the reported locations independently of the SVG renderer.
  expect(errors).toMatchObject([
    { center: { x: 2.5, y: -2.5 } }, // H2
    { center: { x: 5, y: -5 } }, // nearest point on the trace to H1
    { center: { x: -2.725, y: 2.725 } }, // midpoint of the wire crossing the notch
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

for (const route of ["compact", "expanded"] as const) {
  test(`${route} route stays connected when the notch and drills move clear`, async () => {
    const board = await renderBoard(route, { clear: true })
    expect(await runAllPlacementChecks(board)).toEqual([])
    expect(await runAllRoutingChecks(board)).toEqual([])
  })

  test(`${route} route must touch the copper ring even when it references J1.2`, async () => {
    const board = await renderBoard(route, {
      clear: true,
      contactOffset: 0.75,
    })
    const errors = await runAllRoutingChecks(board)
    expect(errors.map((error) => error.message)).toEqual([
      expect.stringContaining(
        "missing a connection to through-hole pad J1.pin2",
      ),
    ])
  })
}
