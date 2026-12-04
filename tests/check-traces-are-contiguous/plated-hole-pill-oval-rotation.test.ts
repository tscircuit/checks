import { expect, test } from "bun:test"
import type { AnyCircuitElement, PcbPlatedHole } from "circuit-json"
import { checkDanglingTraces } from "lib/check-dangling-traces/check-dangling-traces"
import { checkTracesAreContiguous } from "lib/check-traces-are-contiguous/check-traces-are-contiguous"
import { isPointInPad } from "lib/check-traces-are-contiguous/is-point-in-pad"

test("isPointInPad respects pill and oval plated-hole rotation and exact boundary", () => {
  const rotatedPill: PcbPlatedHole = {
    type: "pcb_plated_hole",
    pcb_plated_hole_id: "plated_pill_90",
    shape: "pill",
    x: 0,
    y: 0,
    outer_width: 4,
    outer_height: 1.4,
    hole_width: 3,
    hole_height: 0.8,
    ccw_rotation: 90,
    layers: ["top", "bottom"],
  }

  // Along the rotated vertical major axis (y = +/-1.6 is inside the 4mm vertical pill)
  expect(isPointInPad({ x: 0, y: 1.6 }, rotatedPill)).toBe(true)
  expect(isPointInPad({ x: 0, y: -1.6 }, rotatedPill)).toBe(true)
  // Along the unrotated horizontal axis (x = 1.6 is outside the 1.4mm width)
  expect(isPointInPad({ x: 1.6, y: 0 }, rotatedPill)).toBe(false)
  // Corner outside the rounded pill end cap (half-width=0.7, half-height=2.0, cap center=(0,1.3), r=0.7)
  expect(isPointInPad({ x: 0.6, y: 1.9 }, rotatedPill)).toBe(false)

  const unrotatedPill: PcbPlatedHole = {
    ...rotatedPill,
    pcb_plated_hole_id: "plated_pill_0",
    ccw_rotation: 0,
  }
  expect(isPointInPad({ x: 1.9, y: 0.6 }, unrotatedPill)).toBe(false)
  expect(isPointInPad({ x: 1.9, y: 0 }, unrotatedPill)).toBe(true)

  const rotatedOval: PcbPlatedHole = {
    type: "pcb_plated_hole",
    pcb_plated_hole_id: "plated_oval_90",
    shape: "oval",
    x: 0,
    y: 0,
    outer_width: 4,
    outer_height: 2,
    hole_width: 3,
    hole_height: 1,
    ccw_rotation: 90,
    layers: ["top", "bottom"],
  }

  expect(isPointInPad({ x: 0, y: 1.8 }, rotatedOval)).toBe(true)
  expect(isPointInPad({ x: 1.5, y: 0 }, rotatedOval)).toBe(false)
  // Corner inside AABB of rotated ellipse (|x|<=1, |y|<=2) but outside ellipse: (0.8/1)^2 + (1.6/2)^2 = 1.28 > 1
  expect(isPointInPad({ x: 0.8, y: 1.6 }, rotatedOval)).toBe(false)
})

test("checkTracesAreContiguous and checkDanglingTraces recognize traces landing on rotated pill and oval plated holes", () => {
  const buildCircuit = (shape: "pill" | "oval"): AnyCircuitElement[] => [
    {
      type: "source_component",
      source_component_id: "sc_1",
      name: "J1",
      ftype: "simple_chip",
    },
    {
      type: "source_port",
      source_port_id: "sp_1",
      source_component_id: "sc_1",
      name: "pin1",
    },
    {
      type: "source_port",
      source_port_id: "sp_2",
      source_component_id: "sc_1",
      name: "pin2",
    },
    {
      type: "source_trace",
      source_trace_id: "st_1",
      connected_source_port_ids: ["sp_1", "sp_2"],
      connected_source_net_ids: [],
    },
    {
      type: "pcb_component",
      pcb_component_id: "pc_1",
      source_component_id: "sc_1",
      center: { x: 0, y: 0 },
      width: 10,
      height: 10,
      layer: "top",
      rotation: 0,
      obstructs_within_bounds: true,
    },
    {
      type: "pcb_port",
      pcb_port_id: "pp_1",
      pcb_component_id: "pc_1",
      source_port_id: "sp_1",
      x: 0,
      y: 0,
      layers: ["top", "bottom"],
    },
    {
      type: "pcb_port",
      pcb_port_id: "pp_2",
      pcb_component_id: "pc_1",
      source_port_id: "sp_2",
      x: 6,
      y: 0,
      layers: ["top", "bottom"],
    },
    {
      type: "pcb_plated_hole",
      pcb_plated_hole_id: "ph_1",
      pcb_port_id: "pp_1",
      pcb_component_id: "pc_1",
      shape,
      x: 0,
      y: 0,
      outer_width: 4,
      outer_height: 1.4,
      hole_width: 3,
      hole_height: 0.8,
      ccw_rotation: 90,
      layers: ["top", "bottom"],
    },
    {
      type: "pcb_smtpad",
      pcb_smtpad_id: "pad_2",
      pcb_port_id: "pp_2",
      pcb_component_id: "pc_1",
      shape: "rect",
      x: 6,
      y: 0,
      width: 1,
      height: 1,
      layer: "top",
    },
    {
      type: "pcb_trace",
      pcb_trace_id: "pt_1",
      source_trace_id: "st_1",
      route: [
        // Lands inside the rotated vertical plated hole (y = 1.6 is within outer_width/2 = 2.0)
        { route_type: "wire", x: 0, y: 1.6, width: 0.2, layer: "top" },
        { route_type: "wire", x: 6, y: 1.6, width: 0.2, layer: "top" },
        { route_type: "wire", x: 6, y: 0, width: 0.2, layer: "top" },
      ],
    },
  ]

  for (const shape of ["pill", "oval"] as const) {
    const circuit = buildCircuit(shape)
    expect(checkTracesAreContiguous(circuit)).toEqual([])
    expect(checkDanglingTraces(circuit)).toEqual([])
  }
})

test("checkDanglingTraces flags trace endpoints in empty bounding-box corners of pill and oval plated holes", () => {
  const buildCornerCircuit = (shape: "pill" | "oval"): AnyCircuitElement[] => [
    {
      type: "source_component",
      source_component_id: "sc_1",
      name: "J1",
      ftype: "simple_chip",
    },
    {
      type: "source_port",
      source_port_id: "sp_1",
      source_component_id: "sc_1",
      name: "pin1",
    },
    {
      type: "source_port",
      source_port_id: "sp_2",
      source_component_id: "sc_1",
      name: "pin2",
    },
    {
      type: "source_trace",
      source_trace_id: "st_1",
      connected_source_port_ids: ["sp_1", "sp_2"],
      connected_source_net_ids: [],
    },
    {
      type: "pcb_component",
      pcb_component_id: "pc_1",
      source_component_id: "sc_1",
      center: { x: 0, y: 0 },
      width: 10,
      height: 10,
      layer: "top",
      rotation: 0,
      obstructs_within_bounds: true,
    },
    {
      type: "pcb_port",
      pcb_port_id: "pp_1",
      pcb_component_id: "pc_1",
      source_port_id: "sp_1",
      x: 0,
      y: 0,
      layers: ["top", "bottom"],
    },
    {
      type: "pcb_port",
      pcb_port_id: "pp_2",
      pcb_component_id: "pc_1",
      source_port_id: "sp_2",
      x: 6,
      y: 0,
      layers: ["top", "bottom"],
    },
    {
      type: "pcb_plated_hole",
      pcb_plated_hole_id: "ph_1",
      pcb_port_id: "pp_1",
      pcb_component_id: "pc_1",
      shape,
      x: 0,
      y: 0,
      outer_width: 4,
      outer_height: 2,
      hole_width: 3,
      hole_height: 1,
      ccw_rotation: 0,
      layers: ["top", "bottom"],
    },
    {
      type: "pcb_smtpad",
      pcb_smtpad_id: "pad_2",
      pcb_port_id: "pp_2",
      pcb_component_id: "pc_1",
      shape: "rect",
      x: 6,
      y: 0,
      width: 1,
      height: 1,
      layer: "top",
    },
    {
      type: "pcb_trace",
      pcb_trace_id: "pt_1",
      source_trace_id: "st_1",
      route: [
        // Inside AABB (|x|<=2, |y|<=1) but outside the rounded pill/oval boundary
        { route_type: "wire", x: 1.9, y: 0.9, width: 0.1, layer: "top" },
        { route_type: "wire", x: 6, y: 0.9, width: 0.1, layer: "top" },
        { route_type: "wire", x: 6, y: 0, width: 0.1, layer: "top" },
      ],
    },
  ]

  for (const shape of ["pill", "oval"] as const) {
    const errors = checkDanglingTraces(buildCornerCircuit(shape))
    expect(errors).toHaveLength(1)
    expect(errors[0]?.pcb_trace_id).toBe("pt_1")
  }
})
