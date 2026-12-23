import { Circuit, PcbTrace } from "@tscircuit/core"
import type {
  PcbTraceRoutePointThroughPad,
  PcbTraceRoutePointWire,
} from "circuit-json"

export async function renderThroughPadBoard({
  explicitContacts = false,
  clear = false,
  omitPadId = false,
  startX = -0.45,
  endX = 0.45,
}: {
  explicitContacts?: boolean
  clear?: boolean
  omitPadId?: boolean
  startX?: number
  endX?: number
} = {}) {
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
  const sourceTrace = circuit.db.source_trace.list()[0]!
  const [r1, j1, c1] = sourceTrace.connected_source_port_ids.map(
    (source_port_id) => circuit.db.pcb_port.getWhere({ source_port_id })!,
  )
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
  // The route follows y = -x relative to J1.2. The default contacts land on its ring.
  const pad: PcbTraceRoutePointThroughPad = {
    route_type: "through_pad",
    pcb_plated_hole_id: omitPadId ? undefined : pin.pcb_plated_hole_id,
    start: { x: pin.x + startX, y: pin.y - startX },
    end: { x: pin.x + endX, y: pin.y - endX },
    start_layer: top.layer,
    end_layer: bottom.layer,
    width: top.width,
  }
  const route = explicitContacts
    ? [top, { ...top, ...pad.start }, pad, { ...bottom, ...pad.end }, bottom]
    : [top, pad, bottom]
  const board = circuit.children[0]!
  board.add(
    new PcbTrace({ source_trace_id: sourceTrace.source_trace_id, route }),
  )
  await circuit.renderUntilSettled()
  return circuit.getCircuitJson()
}
