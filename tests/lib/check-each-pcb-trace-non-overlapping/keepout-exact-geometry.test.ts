import { expect, test } from "bun:test"
import type { AnyCircuitElement } from "circuit-json"
import { convertCircuitJsonToPcbSvg } from "circuit-to-svg"
import {
  checkEachPcbTraceNonOverlapping,
  runAllRoutingChecks,
} from "../../../index"

test("checks circular keepouts using exact circle geometry instead of bounding boxes", () => {
  const circuitJson: AnyCircuitElement[] = [
    {
      type: "pcb_keepout",
      pcb_keepout_id: "keepout_circle",
      shape: "circle",
      center: { x: 0, y: 0 },
      radius: 2,
      layers: ["top"],
    },
    // Inside the [-2, 2] x [-2, 2] bounding box, but 0.354mm clear of the circle.
    {
      type: "pcb_trace",
      pcb_trace_id: "trace_clear_corner",
      route: [
        { route_type: "wire", x: 1.4, y: 2.0, width: 0.1, layer: "top" },
        { route_type: "wire", x: 2.0, y: 1.4, width: 0.1, layer: "top" },
      ],
    },
    // Outside the circle by 0.04mm (< 0.1mm clearance).
    {
      type: "pcb_trace",
      pcb_trace_id: "trace_too_close",
      route: [
        { route_type: "wire", x: -1, y: 2.14, width: 0.2, layer: "top" },
        { route_type: "wire", x: 1, y: 2.14, width: 0.2, layer: "top" },
      ],
    },
    // Crosses straight through the circular keepout.
    {
      type: "pcb_trace",
      pcb_trace_id: "trace_overlap",
      route: [
        { route_type: "wire", x: -3, y: 0, width: 0.2, layer: "top" },
        { route_type: "wire", x: 3, y: 0, width: 0.2, layer: "top" },
      ],
    },
  ]

  const errors = checkEachPcbTraceNonOverlapping(circuitJson)

  expect(errors.map((e) => e.type)).toEqual([
    "pcb_trace_error",
    "pcb_trace_error",
  ])
  expect(
    errors.map((e) =>
      e.type === "pcb_trace_error" ? e.pcb_trace_error_id : "",
    ),
  ).toEqual([
    "overlap_trace_too_close_keepout_circle",
    "overlap_trace_overlap_keepout_circle",
  ])
  expect(errors[0]!.message).toContain("gap: 0.040mm")
  expect(errors[0]!.center!.x).toBeCloseTo(0, 10)
  expect(errors[0]!.center!.y).toBeCloseTo(2.02, 10)
  expect(errors[1]!.message).toContain("accidental contact")
  expect(errors[1]!.center!.x).toBeCloseTo(0, 10)
  expect(errors[1]!.center!.y).toBeCloseTo(0, 10)
})

test("checks outline keepouts using exact polygon geometry including concave outlines", () => {
  const circuitJson: AnyCircuitElement[] = [
    {
      type: "pcb_keepout",
      pcb_keepout_id: "keepout_triangle",
      shape: "outline",
      outline: [
        { x: 0, y: 0 },
        { x: 4, y: 0 },
        { x: 0, y: 4 },
      ],
      stroke_width: 0.1,
      layers: ["top"],
    },
    // Inside the triangle's [0, 4] x [0, 4] bounding box, well outside the polygon.
    {
      type: "pcb_trace",
      pcb_trace_id: "trace_outside_triangle",
      route: [
        { route_type: "wire", x: 3.2, y: 3.2, width: 0.1, layer: "top" },
        { route_type: "wire", x: 3.8, y: 3.2, width: 0.1, layer: "top" },
      ],
    },
    // Crosses the triangle keepout.
    {
      type: "pcb_trace",
      pcb_trace_id: "trace_cross_triangle",
      route: [
        { route_type: "wire", x: -1, y: 1, width: 0.2, layer: "top" },
        { route_type: "wire", x: 5, y: 1, width: 0.2, layer: "top" },
      ],
    },
    {
      type: "pcb_keepout",
      pcb_keepout_id: "keepout_l",
      shape: "outline",
      outline: [
        { x: 10, y: 0 },
        { x: 14, y: 0 },
        { x: 14, y: 1 },
        { x: 11, y: 1 },
        { x: 11, y: 4 },
        { x: 10, y: 4 },
      ],
      stroke_width: 0.1,
      layers: ["top"],
    },
    // Inside the L-shape's open notch (clear of all polygon edges).
    {
      type: "pcb_trace",
      pcb_trace_id: "trace_in_l_notch",
      route: [
        { route_type: "wire", x: 12.5, y: 2.5, width: 0.1, layer: "top" },
        { route_type: "wire", x: 13.5, y: 2.5, width: 0.1, layer: "top" },
      ],
    },
    // Wholly inside the horizontal arm of the L-shaped keepout.
    {
      type: "pcb_trace",
      pcb_trace_id: "trace_in_l_arm",
      route: [
        { route_type: "wire", x: 12, y: 0.5, width: 0.2, layer: "top" },
        { route_type: "wire", x: 13, y: 0.5, width: 0.2, layer: "top" },
      ],
    },
  ]

  const errors = checkEachPcbTraceNonOverlapping(circuitJson)

  expect(
    errors.map((e) =>
      e.type === "pcb_trace_error" ? e.pcb_trace_error_id : "",
    ),
  ).toEqual([
    "overlap_trace_cross_triangle_keepout_triangle",
    "overlap_trace_in_l_arm_keepout_l",
  ])
  expect(errors[0]!.center!.x).toBeCloseTo(0, 10)
  expect(errors[0]!.center!.y).toBeCloseTo(1, 10)
  expect(errors[1]!.center!.x).toBeCloseTo(12.5, 10)
  expect(errors[1]!.center!.y).toBeCloseTo(0.5, 10)
})

test("uses exact geometry for advisory warning_only circular keepouts", () => {
  const circuitJson: AnyCircuitElement[] = [
    {
      type: "pcb_keepout",
      pcb_keepout_id: "keepout_advisory_circle",
      shape: "circle",
      center: { x: 0, y: 0 },
      radius: 2,
      layers: ["top"],
      warning_only: true,
    },
    {
      type: "pcb_trace",
      pcb_trace_id: "trace_clear",
      route: [
        { route_type: "wire", x: 1.4, y: 2.0, width: 0.1, layer: "top" },
        { route_type: "wire", x: 2.0, y: 1.4, width: 0.1, layer: "top" },
      ],
    },
    {
      type: "pcb_trace",
      pcb_trace_id: "trace_crossing",
      route: [
        { route_type: "wire", x: -3, y: 0, width: 0.2, layer: "top" },
        { route_type: "wire", x: 3, y: 0, width: 0.2, layer: "top" },
      ],
    },
  ]

  const diagnostics = checkEachPcbTraceNonOverlapping(circuitJson)

  expect(diagnostics).toHaveLength(1)
  expect(diagnostics[0]!.type).toBe("pcb_keepout_overlap_warning")
  expect(
    diagnostics[0]!.type === "pcb_keepout_overlap_warning"
      ? diagnostics[0]!.pcb_trace_ids
      : [],
  ).toEqual(["trace_crossing"])
  expect(diagnostics[0]!.center!.x).toBeCloseTo(0, 10)
  expect(diagnostics[0]!.center!.y).toBeCloseTo(0, 10)
})

test("runAllRoutingChecks flags only traces entering circular and outline keepouts", async () => {
  const makeConnection = (
    name: string,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    width: number,
  ): AnyCircuitElement[] => [
    {
      type: "source_port",
      source_port_id: `sp_${name}_a`,
      name: `${name}_a`,
      source_component_id: "sc_1",
    },
    {
      type: "source_port",
      source_port_id: `sp_${name}_b`,
      name: `${name}_b`,
      source_component_id: "sc_1",
    },
    {
      type: "source_trace",
      source_trace_id: `st_${name}`,
      connected_source_port_ids: [`sp_${name}_a`, `sp_${name}_b`],
      connected_source_net_ids: [],
    },
    {
      type: "pcb_port",
      pcb_port_id: `pp_${name}_a`,
      source_port_id: `sp_${name}_a`,
      x: x1,
      y: y1,
      layers: ["top"],
    },
    {
      type: "pcb_port",
      pcb_port_id: `pp_${name}_b`,
      source_port_id: `sp_${name}_b`,
      x: x2,
      y: y2,
      layers: ["top"],
    },
    {
      type: "pcb_smtpad",
      pcb_smtpad_id: `pad_${name}_a`,
      pcb_port_id: `pp_${name}_a`,
      shape: "rect",
      x: x1,
      y: y1,
      width: 0.4,
      height: 0.4,
      layer: "top",
    },
    {
      type: "pcb_smtpad",
      pcb_smtpad_id: `pad_${name}_b`,
      pcb_port_id: `pp_${name}_b`,
      shape: "rect",
      x: x2,
      y: y2,
      width: 0.4,
      height: 0.4,
      layer: "top",
    },
    {
      type: "pcb_trace",
      pcb_trace_id: `trace_${name}`,
      source_trace_id: `st_${name}`,
      route: [
        {
          route_type: "wire",
          x: x1,
          y: y1,
          width,
          layer: "top",
          start_pcb_port_id: `pp_${name}_a`,
        },
        {
          route_type: "wire",
          x: x2,
          y: y2,
          width,
          layer: "top",
          end_pcb_port_id: `pp_${name}_b`,
        },
      ],
    },
  ]

  const circuitJson: AnyCircuitElement[] = [
    {
      type: "pcb_board",
      pcb_board_id: "board_1",
      center: { x: 0, y: 0 },
      width: 18,
      height: 10,
      thickness: 1.6,
      num_layers: 2,
      material: "fr4",
    },
    {
      type: "pcb_keepout",
      pcb_keepout_id: "keepout_circle",
      description: "Circle keepout",
      shape: "circle",
      center: { x: -4, y: 0 },
      radius: 2,
      layers: ["top"],
    },
    {
      type: "pcb_keepout",
      pcb_keepout_id: "keepout_triangle",
      description: "Triangle keepout",
      shape: "outline",
      outline: [
        { x: 1, y: -2 },
        { x: 5, y: -2 },
        { x: 1, y: 2 },
        { x: 1, y: -2 },
      ],
      stroke_width: 0.1,
      layers: ["top"],
    },
    ...makeConnection("circle_corner", -2.6, 2.0, -2.0, 1.4, 0.1),
    ...makeConnection("circle_hit", -7, 0, -1, 0, 0.2),
    ...makeConnection("triangle_corner", 3.8, 1.8, 4.8, 0.8, 0.1),
    ...makeConnection("triangle_hit", 0, -1, 6, -1, 0.2),
  ]

  const errors = await runAllRoutingChecks(circuitJson)

  expect(errors).toHaveLength(2)
  expect(
    errors.map((e) =>
      e.type === "pcb_trace_error" ? e.pcb_trace_error_id : e.type,
    ),
  ).toEqual([
    "overlap_trace_circle_hit_keepout_circle",
    "overlap_trace_triangle_hit_keepout_triangle",
  ])
  expect(
    convertCircuitJsonToPcbSvg([...circuitJson, ...errors], {
      shouldDrawErrors: true,
      showErrorsInTextOverlay: true,
    }),
  ).toMatchSvgSnapshot(import.meta.path)
})
