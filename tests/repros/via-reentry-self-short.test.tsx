import { expect, test } from "bun:test"
import {
  checkEachPcbTraceNonOverlapping,
  checkPcbTraceSelfShorts,
  runAllRoutingChecks,
} from "../../index"
import { renderLengthTestBoard } from "../fixtures/length-matching-visual"
import { convertCircuitJsonToPcbSvg } from "circuit-to-svg"

const ViaReentryBoard = () => (
  <board
    width={1.6}
    height={1.2}
    pcbStyle={{ viaPadDiameter: 0.3, viaHoleDiameter: 0.15 }}
    routingDisabled
    schematicDisabled
  >
    <bus name="DATA" connections={["DATA_P"]} maxLengthSkew="0.1mm" />
    <chip
      name="TX"
      pcbX={-0.19}
      pinLabels={{ pin1: "SIGNAL" }}
      footprint={
        <smtpad portHints={["pin1"]} width={0.1} height={0.1} shape="rect" />
      }
    />
    <chip
      name="RX"
      pcbX={0.5}
      pcbY={-0.3}
      layer="bottom"
      pinLabels={{ pin1: "SIGNAL" }}
      footprint={
        <smtpad portHints={["pin1"]} width={0.1} height={0.1} shape="rect" />
      }
    />
    <trace
      name="DATA_P"
      from=".TX > .pin1"
      to=".RX > .pin1"
      thickness={0.1}
      pcbPathRelativeTo=".TX > .pin1"
      pcbPath={[
        { x: 0, y: 0 },
        { x: 0, y: 0.08 },
        { x: 0.19, y: 0.08 },
        { x: 0.19, y: 0 },
        { x: 0.19, y: 0, via: true, fromLayer: "top", toLayer: "bottom" },
        { x: 0.69, y: -0.3 },
      ]}
    />
  </board>
)

test("a matched trace leaves its via's copper reach and touches it again", async () => {
  const circuit = await renderLengthTestBoard(<ViaReentryBoard />)
  const trace = circuit.find((e) => e.type === "pcb_trace")!
  const via = circuit.find((e) => e.type === "pcb_via")!
  const bus = circuit.find((e) => e.type === "source_bus")!
  expect(trace.type).toBe("pcb_trace")
  expect(via.type).toBe("pcb_via")
  expect(bus.type).toBe("source_bus")
  if (
    trace.type !== "pcb_trace" ||
    via.type !== "pcb_via" ||
    bus.type !== "source_bus"
  )
    throw new Error("Missing matched route or via")
  expect(bus.source_trace_ids).toContain(trace.source_trace_id!)
  expect(bus.max_length_skew).toBe(0.1)
  expect(via).toMatchObject({ x: 0, y: 0, outer_diameter: 0.3 })
  const top = trace.route
    .filter((p) => p.route_type === "wire")
    .filter((p) => p.layer === "top")
  expect(top.map((p) => [p.x, p.y])).toEqual([
    [-0.19, 0], // The renderer repeats the starting port.
    [-0.19, 0],
    [-0.19, 0.08],
    [0, 0.08],
    [0, 0],
  ])
  expect(top.every((p) => p.route_type === "wire" && p.width === 0.1)).toBe(
    true,
  )
  const reach = (via.outer_diameter + 0.1) / 2
  expect(0.19).toBeLessThan(reach)
  expect(Math.hypot(0.19, 0.08)).toBeGreaterThan(reach)
  expect(0.19).toBeGreaterThan(0.1) // Nonadjacent wires do not touch.
  expect(0.19 + 0.08).toBeGreaterThan(reach)
  expect(0.19 + 0.08).toBeLessThan(Math.SQRT2 * reach)

  const errors = checkPcbTraceSelfShorts(circuit)
  expect(errors).toHaveLength(1)
  expect(errors[0]).toMatchObject({
    pcb_trace_id: trace.pcb_trace_id,
    source_trace_id: trace.source_trace_id,
    center: { x: -0.095, y: 0 },
    message:
      'PCB trace "DATA_P" shorts to itself, bypassing part of its length-matched route',
  })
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
  expect(
    convertCircuitJsonToPcbSvg(
      [...circuit.filter((e) => !e.type.endsWith("_error")), ...errors],
      {
        width: 800,
        height: 600,
        layer: "top",
        shouldDrawErrors: true,
        showErrorsInTextOverlay: true,
        viewport: { minX: -0.3, minY: -0.18, maxX: 0.2, maxY: 0.2 },
      },
    ),
  ).toMatchSvgSnapshot(import.meta.path)
})
