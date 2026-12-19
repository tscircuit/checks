import { expect, test } from "bun:test"
import type { AnyCircuitElement, PcbTrace } from "circuit-json"
import { checkEachPcbTraceNonOverlapping } from "lib/check-each-pcb-trace-non-overlapping/check-each-pcb-trace-non-overlapping"
import { checkPadTraceClearance } from "lib/check-pad-trace-clearance"
import { checkViaTraceClearance } from "lib/check-via-trace-clearance"

const createCompactAndExpandedViaCircuits = () => {
  const sharedElements: AnyCircuitElement[] = [
    {
      type: "pcb_board",
      pcb_board_id: "board1",
      center: { x: 0, y: 0 },
      width: 20,
      height: 20,
      num_layers: 2,
      thickness: 1.6,
      material: "fr4",
    },
    {
      type: "pcb_via",
      pcb_via_id: "via_own",
      pcb_trace_id: "trace1",
      x: 0,
      y: 0,
      outer_diameter: 0.6,
      hole_diameter: 0.3,
      layers: ["top", "bottom"],
    },
    // Top pad: bottom edge at y = 0.15, trace top edge at y = 0.10 -> gap = 0.05mm
    {
      type: "pcb_smtpad",
      pcb_smtpad_id: "pad_top",
      shape: "rect",
      x: -2,
      y: 0.65,
      width: 1,
      height: 1,
      layer: "top",
    },
    // Bottom pad under the top wire->via segment: must NOT trigger on top layer
    {
      type: "pcb_smtpad",
      pcb_smtpad_id: "pad_bottom_under_top_segment",
      shape: "rect",
      x: -2,
      y: 0.65,
      width: 1,
      height: 1,
      layer: "bottom",
    },
    // Bottom pad: bottom edge at y = 0.15, bottom trace top edge at y = 0.10 -> gap = 0.05mm
    {
      type: "pcb_smtpad",
      pcb_smtpad_id: "pad_bottom",
      shape: "rect",
      x: 2,
      y: 0.65,
      width: 1,
      height: 1,
      layer: "bottom",
    },
    // Unrelated via near incoming top segment: top edge at y = -0.15, trace bottom edge at y = -0.10 -> gap = 0.05mm
    {
      type: "pcb_via",
      pcb_via_id: "via_other_top",
      x: -2,
      y: -0.45,
      outer_diameter: 0.6,
      hole_diameter: 0.3,
      layers: ["top", "bottom"],
    },
    // Unrelated via near outgoing bottom segment: top edge at y = -0.15 -> gap = 0.05mm
    {
      type: "pcb_via",
      pcb_via_id: "via_other_bottom",
      x: 2,
      y: -0.45,
      outer_diameter: 0.6,
      hole_diameter: 0.3,
      layers: ["top", "bottom"],
    },
  ]

  const compactTrace: PcbTrace = {
    type: "pcb_trace",
    pcb_trace_id: "trace1",
    route: [
      { route_type: "wire", x: -4, y: 0, width: 0.2, layer: "top" },
      { route_type: "via", x: 0, y: 0, from_layer: "top", to_layer: "bottom" },
      { route_type: "wire", x: 4, y: 0, width: 0.2, layer: "bottom" },
    ],
  }

  const expandedTrace: PcbTrace = {
    type: "pcb_trace",
    pcb_trace_id: "trace1",
    route: [
      { route_type: "wire", x: -4, y: 0, width: 0.2, layer: "top" },
      { route_type: "wire", x: 0, y: 0, width: 0.2, layer: "top" },
      { route_type: "via", x: 0, y: 0, from_layer: "top", to_layer: "bottom" },
      { route_type: "wire", x: 0, y: 0, width: 0.2, layer: "bottom" },
      { route_type: "wire", x: 4, y: 0, width: 0.2, layer: "bottom" },
    ],
  }

  return {
    compact: [compactTrace, ...sharedElements],
    expanded: [expandedTrace, ...sharedElements],
  }
}

test("checkPadTraceClearance reports clearance violations on compact wire-to-via and via-to-wire segments", () => {
  const { compact, expanded } = createCompactAndExpandedViaCircuits()

  const compactErrors = checkPadTraceClearance(compact, { minClearance: 0.1 })
  const expandedErrors = checkPadTraceClearance(expanded, { minClearance: 0.1 })

  expect(compactErrors).toEqual(expandedErrors)
  expect(compactErrors.map((e) => e.pcb_pad_id).sort()).toEqual([
    "pad_bottom",
    "pad_top",
  ])
  for (const error of compactErrors) {
    expect(error.actual_clearance).toBeCloseTo(0.05, 10)
    expect(error.minimum_clearance).toBe(0.1)
  }
})

test("checkViaTraceClearance reports clearance violations on compact wire-to-via and via-to-wire segments", () => {
  const { compact, expanded } = createCompactAndExpandedViaCircuits()

  const compactErrors = checkViaTraceClearance(compact, { minClearance: 0.1 })
  const expandedErrors = checkViaTraceClearance(expanded, { minClearance: 0.1 })

  expect(compactErrors).toEqual(expandedErrors)
  expect(compactErrors.map((e) => e.pcb_via_id).sort()).toEqual([
    "via_other_bottom",
    "via_other_top",
  ])
  for (const error of compactErrors) {
    expect(error.actual_clearance).toBeCloseTo(0.05, 10)
    expect(error.minimum_clearance).toBe(0.1)
  }
})

test("zero-length wire-to-via contact with wider terminal width does not create a phantom clearance violation", () => {
  const circuitJson: AnyCircuitElement[] = [
    {
      type: "pcb_trace",
      pcb_trace_id: "trace1",
      route: [
        { route_type: "wire", x: -3, y: 0, width: 0.1, layer: "top" },
        // Arrives at via with a wider next-segment width; physical top copper is 0.1mm
        { route_type: "wire", x: 0, y: 0, width: 0.6, layer: "top" },
        {
          route_type: "via",
          x: 0,
          y: 0,
          from_layer: "top",
          to_layer: "bottom",
        },
        { route_type: "wire", x: 0, y: 0, width: 0.6, layer: "bottom" },
        { route_type: "wire", x: 3, y: 0, width: 0.6, layer: "bottom" },
      ],
    },
    {
      type: "pcb_via",
      pcb_via_id: "via_own",
      pcb_trace_id: "trace1",
      x: 0,
      y: 0,
      outer_diameter: 0.4,
      hole_diameter: 0.2,
      layers: ["top", "bottom"],
    },
    // Top pad centered at (0, 0.82): bottom edge at y = 0.32.
    // Gap from 0.1mm top wire is 0.27mm (>= 0.1mm); gap from 0.4mm via is 0.12mm (>= 0.1mm).
    // A phantom 0.6mm cap at (0, 0) on top would falsely measure 0.02mm (< 0.1mm).
    {
      type: "pcb_smtpad",
      pcb_smtpad_id: "pad_top",
      shape: "rect",
      x: 0,
      y: 0.82,
      width: 1,
      height: 1,
      layer: "top",
    },
  ]

  expect(checkPadTraceClearance(circuitJson, { minClearance: 0.1 })).toEqual([])
})

test("checkPadTraceClearance and checkViaTraceClearance respect tapered start_width and end_width", () => {
  const circuitJson: AnyCircuitElement[] = [
    {
      type: "pcb_trace",
      pcb_trace_id: "trace1",
      route: [
        {
          route_type: "wire",
          x: -2,
          y: 0,
          width: 0.1,
          start_width: 0.1,
          end_width: 0.3,
          layer: "top",
        },
        { route_type: "wire", x: 2, y: 0, width: 0.3, layer: "top" },
      ],
    },
    // Pad bottom edge at y = 0.20: gap from 0.3mm end_width is 0.05mm (< 0.1mm),
    // while gap from 0.1mm nominal width would be 0.15mm (>= 0.1mm).
    {
      type: "pcb_smtpad",
      pcb_smtpad_id: "pad1",
      shape: "rect",
      x: 1.5,
      y: 0.7,
      width: 1,
      height: 1,
      layer: "top",
    },
    // Via top edge at y = -0.20: gap from 0.3mm end_width is 0.05mm (< 0.1mm).
    {
      type: "pcb_via",
      pcb_via_id: "via1",
      x: 1.5,
      y: -0.5,
      outer_diameter: 0.6,
      hole_diameter: 0.3,
      layers: ["top", "bottom"],
    },
  ]

  const padErrors = checkPadTraceClearance(circuitJson, { minClearance: 0.1 })
  expect(padErrors).toHaveLength(1)
  expect(padErrors[0]!.pcb_pad_id).toBe("pad1")
  expect(padErrors[0]!.actual_clearance).toBeCloseTo(0.05, 10)

  const viaErrors = checkViaTraceClearance(circuitJson, { minClearance: 0.1 })
  expect(viaErrors).toHaveLength(1)
  expect(viaErrors[0]!.pcb_via_id).toBe("via1")
  expect(viaErrors[0]!.actual_clearance).toBeCloseTo(0.05, 10)
})

test("compact wire-to-via overlap suppresses redundant pad-trace clearance error for the same pair", () => {
  const circuitJson: AnyCircuitElement[] = [
    {
      type: "pcb_trace",
      pcb_trace_id: "trace1",
      route: [
        // First segment passes 0.05mm below pad1 (clearance violation)
        { route_type: "wire", x: -1, y: -0.65, width: 0.2, layer: "top" },
        { route_type: "wire", x: 1, y: -0.65, width: 0.2, layer: "top" },
        // Compact wire->via segment crosses straight through pad1 (overlap)
        {
          route_type: "via",
          x: -1,
          y: 0.65,
          from_layer: "top",
          to_layer: "bottom",
        },
      ],
    },
    {
      type: "pcb_smtpad",
      pcb_smtpad_id: "pad1",
      shape: "rect",
      x: 0,
      y: 0,
      width: 1,
      height: 1,
      layer: "top",
    },
  ]

  expect(
    checkEachPcbTraceNonOverlapping(circuitJson, { minClearance: 0.1 }),
  ).toHaveLength(1)
  expect(checkPadTraceClearance(circuitJson, { minClearance: 0.1 })).toEqual([])
})
