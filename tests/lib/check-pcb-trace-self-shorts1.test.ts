import { expect, test } from "bun:test"
import type { AnyCircuitElement, PcbTraceRoutePoint } from "circuit-json"
import { checkPcbTraceSelfShorts } from "../../index"

function viaCircuit(points: number[][], reverse: boolean): AnyCircuitElement[] {
  const route: PcbTraceRoutePoint[] = points.map(([x, y]) => ({
    route_type: "wire",
    x: x!,
    y: y!,
    width: 0.1,
    layer: "top",
  }))
  route.push(
    {
      route_type: "via",
      x: 0,
      y: 0,
      from_layer: "top",
      to_layer: "bottom",
      outer_diameter: 0.3,
    },
    { route_type: "wire", x: 0, y: 0, width: 0.1, layer: "bottom" },
    { route_type: "wire", x: 0.5, y: -0.3, width: 0.1, layer: "bottom" },
  )
  if (reverse) {
    route.reverse()
    for (const point of route) {
      if (point.route_type !== "via") continue
      point.from_layer = "bottom"
      point.to_layer = "top"
    }
  }
  return [
    {
      type: "source_bus",
      source_bus_id: "bus",
      source_trace_ids: ["source"],
      max_length_skew: 0.1,
    },
    {
      type: "source_trace",
      source_trace_id: "source",
      name: "DATA_P",
      connected_source_port_ids: [],
      connected_source_net_ids: [],
    },
    {
      type: "pcb_trace",
      pcb_trace_id: "trace",
      source_trace_id: "source",
      route,
    },
  ]
}

test("via entry and exit exempt only uninterrupted copper contact", () => {
  const cases = [
    // Inside corner: the whole bend remains within reach, including the
    // first segment's partial contact as it crosses the disk boundary.
    {
      points: [
        [-0.4, 0.06],
        [-0.19, 0.06],
        [0, 0.06],
        [0, 0],
      ],
      shorts: 0,
    },
    // Outside corner: contact ends partway along the first leg and resumes
    // partway along the second leg. Neither boundary segment is wholly inside.
    {
      points: [
        [-0.19, 0],
        [-0.19, 0.08],
        [0, 0.08],
        [0, 0],
      ],
      shorts: 1,
    },
    // Tangency is contact, and an intervening outside interval is a bypass.
    {
      points: [
        [-0.2, 0],
        [-0.2, 0.08],
        [0, 0.08],
        [0, 0],
      ],
      shorts: 1,
    },
    // Positive clearance leaves just the intended entry contact.
    {
      points: [
        [-0.201, 0],
        [-0.201, 0.08],
        [0, 0.08],
        [0, 0],
      ],
      shorts: 0,
    },
    // Both endpoints of the remote segment are outside, but its interior
    // touches the via. Wire-to-wire centerlines remain 0.19 mm apart.
    {
      points: [
        [-0.3, 0.19],
        [0.3, 0.19],
        [0.3, -0.5],
        [0, -0.5],
        [0, 0],
      ],
      shorts: 1,
    },
  ]
  for (const { points, shorts } of cases) {
    for (const reverse of [false, true]) {
      const circuit = viaCircuit(points, reverse)
      expect(checkPcbTraceSelfShorts(circuit)).toHaveLength(shorts)
      // Shrinking only via copper removes every bypass: wires do not touch.
      for (const element of circuit) {
        if (element.type !== "pcb_trace") continue
        for (const point of element.route) {
          if (point.route_type === "via") point.outer_diameter = 0.1
        }
      }
      expect(checkPcbTraceSelfShorts(circuit)).toEqual([])
    }
  }
})
