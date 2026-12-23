import { expect, test } from "bun:test"
import { convertCircuitJsonToPcbSvg } from "circuit-to-svg"
import {
  checkEachPcbTraceNonOverlapping,
  checkPcbTraceSelfShorts,
  runAllRoutingChecks,
} from "../../index"
import { renderLengthTestBoard } from "../fixtures/length-matching-visual"

const ViaToViaSelfShortBoard = () => (
  <board
    width={8}
    height={6}
    pcbStyle={{ viaPadDiameter: 0.7, viaHoleDiameter: 0.3 }}
    routingDisabled
    schematicDisabled
  >
    <bus name="DATA" connections={["DATA_P"]} maxLengthSkew="0.1mm" />
    <chip
      name="TX"
      pcbX={-2}
      pcbY={1}
      pinLabels={{ pin1: "SIGNAL" }}
      footprint={
        <smtpad portHints={["pin1"]} width={0.4} height={0.4} shape="rect" />
      }
    />
    <chip
      name="RX"
      pcbX={2.55}
      pcbY={1}
      pinLabels={{ pin1: "SIGNAL" }}
      footprint={
        <smtpad portHints={["pin1"]} width={0.4} height={0.4} shape="rect" />
      }
    />
    <trace
      name="DATA_P"
      from=".TX > .pin1"
      to=".RX > .pin1"
      thickness={0.15}
      pcbPathRelativeTo=".TX > .pin1"
      pcbPath={[
        { x: 0, y: 0 },
        { x: 2, y: 0, via: true, fromLayer: "top", toLayer: "bottom" },
        { x: 2, y: -2.5 },
        { x: 2.55, y: -2.5 },
        { x: 2.55, y: 0, via: true, fromLayer: "bottom", toLayer: "top" },
        { x: 4.55, y: 0 },
      ]}
    />
  </board>
)

test("overlapping vias on the same matched trace bypass the bottom meander", async () => {
  const circuit = await renderLengthTestBoard(<ViaToViaSelfShortBoard />)
  const trace = circuit.find((e) => e.type === "pcb_trace")
  const vias = circuit.filter((e) => e.type === "pcb_via")
  expect(trace?.type).toBe("pcb_trace")
  expect(vias).toHaveLength(2)
  if (trace?.type !== "pcb_trace") throw new Error("Missing matched route")

  const viaDistance = Math.hypot(
    vias[1]!.x - vias[0]!.x,
    vias[1]!.y - vias[0]!.y,
  )
  const viaWireReach = (0.7 + 0.15) / 2
  expect(viaDistance).toBeCloseTo(0.55)
  expect(viaDistance).toBeLessThan(0.7)
  expect(viaDistance).toBeGreaterThan(viaWireReach)

  const errors = checkPcbTraceSelfShorts(circuit)
  expect(errors).toHaveLength(1)
  expect(errors[0]).toMatchObject({
    pcb_trace_id: trace.pcb_trace_id,
    source_trace_id: trace.source_trace_id,
    message:
      'PCB trace "DATA_P" shorts to itself, bypassing part of its length-matched route',
  })
  expect(errors[0]!.center?.x).toBeCloseTo(0.275)
  expect(errors[0]!.center?.y).toBeCloseTo(1)

  for (const diagnostics of [
    checkEachPcbTraceNonOverlapping(structuredClone(circuit)),
    await runAllRoutingChecks(structuredClone(circuit)),
  ]) {
    expect(
      diagnostics.filter(
        (e) =>
          e.type === "pcb_trace_error" &&
          e.pcb_trace_error_id === `self_short_${trace.pcb_trace_id}`,
      ),
    ).toEqual(errors)
  }

  const shrunkViaCopper = structuredClone(circuit)
  for (const element of shrunkViaCopper) {
    if (element.type === "pcb_via") element.outer_diameter = 0.4
    if (element.type === "pcb_trace") {
      for (const point of element.route) {
        if (point.route_type === "via") point.outer_diameter = 0.4
      }
    }
  }
  expect(checkPcbTraceSelfShorts(shrunkViaCopper)).toEqual([])

  expect(
    convertCircuitJsonToPcbSvg(
      [...circuit.filter((e) => !e.type.endsWith("_error")), ...errors],
      {
        width: 800,
        height: 600,
        shouldDrawErrors: true,
        showErrorsInTextOverlay: true,
      },
    ),
  ).toMatchSvgSnapshot(import.meta.path)
})
