import { expect, test } from "bun:test"
import type {
  AnyCircuitElement,
  PcbTrace,
  PcbTraceRoutePoint,
  PcbVia,
  PcbPlatedHole,
} from "circuit-json"
import { checkPhysicalCopperConnectivity as check } from "lib/check-physical-copper-connectivity"
import { containsCircuitJsonId } from "lib/util/get-readable-names"

const wire = (
  x: number,
  layer: "top" | "bottom",
  y = 0,
): PcbTraceRoutePoint => ({ route_type: "wire", x, y, width: 0.2, layer })
const marker = (x: number, end = x): PcbTraceRoutePoint => ({
  route_type: "through_pad",
  start: { x, y: 0 },
  end: { x: end, y: 0 },
  start_layer: "top",
  end_layer: "bottom",
  width: 2,
  pcb_plated_hole_id: "pcb_plated_hole_1",
})
const trace = (route: PcbTrace["route"]): PcbTrace => ({
  type: "pcb_trace",
  pcb_trace_id: "pcb_trace_999",
  route,
})
const bridge: PcbPlatedHole = {
  type: "pcb_plated_hole",
  pcb_plated_hole_id: "pcb_plated_hole_1",
  shape: "circle",
  x: 0,
  y: 0,
  outer_diameter: 2,
  hole_diameter: 1,
  layers: ["top", "bottom"],
}
const via: PcbVia = {
  type: "pcb_via",
  pcb_via_id: "pcb_via_1",
  x: 0,
  y: 0,
  outer_diameter: 1,
  hole_diameter: 0.4,
  layers: ["top", "bottom"],
}

test("the two compact legs must touch the plated ring using their own widths", () => {
  const legs = (distance: number) =>
    trace([wire(-3, "top"), marker(-distance, distance), wire(3, "bottom")])
  expect(check([legs(1.09), bridge])).toEqual([])
  const errors = check([legs(1.11), bridge])
  expect(errors).toHaveLength(1)
  expect(errors[0].message).toContain("unnamed trace")
  expect(containsCircuitJsonId(errors[0].message)).toBe(false)
  expect(errors[0]).toMatchObject({
    center: { x: 0, y: 0 },
    pcb_trace_id: "pcb_trace_999",
  })
})

test("a stroke entirely within a drill cannot touch its plated annulus", () => {
  expect(
    check([trace([wire(-2, "top"), marker(0), wire(0.1, "bottom")]), bridge]),
  ).toHaveLength(1)
  expect(
    check([trace([wire(-2, "top"), marker(0), wire(2, "bottom")]), bridge]),
  ).toEqual([])
})

const jump = trace([
  wire(-2, "top"),
  wire(0, "top"),
  wire(0, "bottom"),
  wire(2, "bottom"),
])

test("an implicit layer change requires shared copper, including the actual via span", () => {
  expect(check([jump])).toHaveLength(1)
  expect(check([jump, via])).toEqual([])
  expect(
    check([
      jump,
      { ...via, layers: ["top", "inner1"], pcb_trace_id: jump.pcb_trace_id },
    ]),
  ).toHaveLength(1)
  expect(
    check([jump, { ...via, y: 0.61, pcb_trace_id: jump.pcb_trace_id }]),
  ).toHaveLength(1)
})

test("overlapping SMT pads with the same logical port never bridge layers", () => {
  const pads = (["top", "bottom"] as const).map((layer) => ({
    type: "pcb_smtpad" as const,
    pcb_smtpad_id: `pcb_smtpad_${layer}`,
    pcb_port_id: "pcb_port_1",
    shape: "rect" as const,
    layer,
    x: 0,
    y: 0,
    width: 1,
    height: 1,
  }))
  expect(check([jump, ...pads])).toHaveLength(1)
})

test("two broken routes cannot establish a path for one another", () => {
  const second = { ...jump, pcb_trace_id: "pcb_trace_other" }
  expect(check([jump, second])).toHaveLength(2)
  expect(check([jump, second, via])).toEqual([])
})

test("an alternate route through a pour and via works without endpoint IDs or mutations", () => {
  const circuit: AnyCircuitElement[] = [
    jump,
    { ...via, x: 1.5 },
    {
      type: "pcb_copper_pour",
      pcb_copper_pour_id: "pcb_copper_pour_1",
      shape: "rect",
      center: { x: 0.75, y: 0 },
      width: 2,
      height: 1,
      layer: "top",
      rotation: 0,
    } as AnyCircuitElement,
  ]
  const before = structuredClone(circuit)
  expect(check(circuit)).toEqual([])
  expect(circuit).toEqual(before)
  circuit.pop()
  expect(check(circuit)).toHaveLength(1)
})

test("farm gantry square pin 1 retains its corners despite redundant pill dimensions", () => {
  // Plated hole 0 from the farm export translated to the origin.
  const pad = {
    type: "pcb_plated_hole",
    pcb_plated_hole_id: "pcb_plated_hole_0",
    x: 0,
    y: 0,
    shape: "rotated_pill_hole_with_rect_pad",
    hole_shape: "rotated_pill",
    pad_shape: "rect",
    layers: ["top", "bottom"],
    outer_width: 1.7999964,
    outer_height: 1.7999964,
    rect_pad_width: 1.7999964,
    rect_pad_height: 1.7999964,
    hole_width: 1.1999976,
    hole_height: 1.1999976,
    hole_ccw_rotation: 0,
    rect_ccw_rotation: 0,
    hole_offset_x: 0,
    hole_offset_y: 0,
  } as PcbPlatedHole
  const corner = trace([
    wire(-2, "top", 0.8),
    wire(-0.8, "top", 0.8),
    wire(-0.8, "bottom", 0.8),
    wire(-0.8, "bottom", 2),
  ])
  expect(check([corner, bridge])).toHaveLength(1)
  expect(check([corner, pad])).toEqual([])
  expect(pad).toHaveProperty("outer_width")
})

test("a via at the same coordinates on another board does not bridge the run", () => {
  const board = (id: string) =>
    ({
      type: "pcb_board",
      pcb_board_id: id,
      subcircuit_id: id,
      num_layers: 2,
    }) as AnyCircuitElement
  const a = { ...jump, subcircuit_id: "a" }
  expect(
    check([board("a"), board("b"), a, { ...via, subcircuit_id: "b" }]),
  ).toHaveLength(1)
  expect(
    check([board("a"), board("b"), a, { ...via, subcircuit_id: "a" }]),
  ).toEqual([])
})
