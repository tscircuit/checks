import { Circuit, PcbTrace } from "@tscircuit/core"
import type {
  PcbTraceRoutePointThroughPad,
  PcbTraceRoutePointWire,
} from "circuit-json"

export async function renderThroughPadBoard() {
  const circuit = new Circuit()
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
        { x: -2, y: 2 },
        { x: -4, y: 2 },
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
        pcbY={-5 - drillOffset}
      />
      <hole name="H2" shape="circle" diameter={1} pcbX={2.5} pcbY={-2.5} />
    </board>,
  )
  await circuit.renderUntilSettled()

  // Hand-route R1.2 to C1.2 through the copper ring of J1.2.
  const sourceTrace = circuit.db.source_trace.list()[0]!
  const [r1Id, j1Id, c1Id] = sourceTrace.connected_source_port_ids
  const r1 = circuit.db.pcb_port.getWhere({ source_port_id: r1Id })!
  const j1 = circuit.db.pcb_port.getWhere({ source_port_id: j1Id })!
  const c1 = circuit.db.pcb_port.getWhere({ source_port_id: c1Id })!
  const pin = circuit.db.pcb_plated_hole.getWhere({
    pcb_port_id: j1.pcb_port_id,
  })!
  const top: PcbTraceRoutePointWire = {
    route_type: "wire",
    layer: "top",
    width: 0.2,
    x: r1.x,
    y: r1.y,
  }
  const bottom: PcbTraceRoutePointWire = {
    ...top,
    layer: "bottom",
    x: c1.x,
    y: c1.y,
  }
  // Both contacts land on the copper ring of the 1 mm drill (1.5 mm pad).
  const pad: PcbTraceRoutePointThroughPad = {
    route_type: "through_pad",
    pcb_plated_hole_id: pin.pcb_plated_hole_id,
    start: { x: pin.x - 0.45, y: pin.y + 0.45 },
    end: { x: pin.x + 0.45, y: pin.y - 0.45 },
    start_layer: top.layer,
    end_layer: bottom.layer,
    width: top.width,
  }
  const components = [...circuit.getCircuitJson()]
  const board = circuit.children[0]!
  board.add(
    new PcbTrace({
      source_trace_id: sourceTrace.source_trace_id,
      route: [top, pad, bottom],
    }),
  )
  await circuit.renderUntilSettled()
  const trace = circuit.db.pcb_trace.list()[0]!
  // The control route goes around the notch and drills on this same board.
  const incoming = [
    top,
    { ...top, y: 2.2 },
    { ...top, x: -4.4, y: 1.6 },
    { ...top, x: -1.6, y: 1.6 },
  ]
  const outgoing = [
    { ...bottom, x: 1.6, y: -1.6 },
    { ...bottom, x: 7, y: -1.6 },
    { ...bottom, y: -4.6 },
    bottom,
  ]
  return { components, trace, top, pad, bottom, incoming, outgoing }
}
