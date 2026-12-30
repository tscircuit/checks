import { expect, test } from "bun:test"
import type { AnyCircuitElement, PcbTraceRoutePoint } from "circuit-json"
import { checkPcbTraceSelfShorts } from "../../index"

function buildMatchedTraceCircuit(
  route: PcbTraceRoutePoint[],
  numLayers = 2,
): AnyCircuitElement[] {
  return [
    {
      type: "pcb_board",
      pcb_board_id: "board",
      center: { x: 0, y: 0 },
      width: 20,
      height: 20,
      thickness: 1.6,
      num_layers: numLayers,
      material: "fr4",
    },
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

test("via-to-via self-short checks tangency, unequal diameters, layer spans, and stacked vias", () => {
  const meanderBetweenVias = ({
    secondViaX,
    firstDiameter = 0.7,
    secondDiameter = 0.7,
    firstLayers = ["top", "bottom"] as const,
    secondLayers = ["bottom", "top"] as const,
    meanderY = -2,
    numLayers = 2,
  }: {
    secondViaX: number
    firstDiameter?: number
    secondDiameter?: number
    firstLayers?: readonly [
      "top" | "bottom" | "inner1" | "inner2",
      "top" | "bottom" | "inner1" | "inner2",
    ]
    secondLayers?: readonly [
      "top" | "bottom" | "inner1" | "inner2",
      "top" | "bottom" | "inner1" | "inner2",
    ]
    meanderY?: number
    numLayers?: number
  }) =>
    buildMatchedTraceCircuit(
      [
        { route_type: "wire", x: -2, y: 0, width: 0.15, layer: firstLayers[0] },
        { route_type: "wire", x: 0, y: 0, width: 0.15, layer: firstLayers[0] },
        {
          route_type: "via",
          x: 0,
          y: 0,
          from_layer: firstLayers[0],
          to_layer: firstLayers[1],
          outer_diameter: firstDiameter,
        },
        { route_type: "wire", x: 0, y: 0, width: 0.15, layer: firstLayers[1] },
        {
          route_type: "wire",
          x: 0,
          y: meanderY,
          width: 0.15,
          layer: firstLayers[1],
        },
        {
          route_type: "wire",
          x: secondViaX,
          y: meanderY,
          width: 0.15,
          layer: secondLayers[0],
        },
        {
          route_type: "wire",
          x: secondViaX,
          y: 0,
          width: 0.15,
          layer: secondLayers[0],
        },
        {
          route_type: "via",
          x: secondViaX,
          y: 0,
          from_layer: secondLayers[0],
          to_layer: secondLayers[1],
          outer_diameter: secondDiameter,
        },
        {
          route_type: "wire",
          x: secondViaX,
          y: 0,
          width: 0.15,
          layer: secondLayers[1],
        },
        {
          route_type: "wire",
          x: secondViaX + 2,
          y: 0,
          width: 0.15,
          layer: secondLayers[1],
        },
      ],
      numLayers,
    )

  const tangentErrors = checkPcbTraceSelfShorts(
    meanderBetweenVias({ secondViaX: 0.7 }),
  )
  expect(tangentErrors).toHaveLength(1)
  expect(tangentErrors[0]!.center?.x).toBeCloseTo(0.35)
  expect(tangentErrors[0]!.center?.y).toBeCloseTo(0)

  expect(
    checkPcbTraceSelfShorts(meanderBetweenVias({ secondViaX: 0.701 })),
  ).toEqual([])

  const unequalErrors = checkPcbTraceSelfShorts(
    meanderBetweenVias({
      secondViaX: 0.5,
      firstDiameter: 0.8,
      secondDiameter: 0.4,
    }),
  )
  expect(unequalErrors).toHaveLength(1)
  expect(unequalErrors[0]!.center?.x).toBeCloseTo(0.35)
  expect(unequalErrors[0]!.center?.y).toBeCloseTo(0)

  const disjointBlindVias = buildMatchedTraceCircuit(
    [
      { route_type: "wire", x: -2, y: 0, width: 0.15, layer: "top" },
      { route_type: "wire", x: 0, y: 0, width: 0.15, layer: "top" },
      {
        route_type: "via",
        x: 0,
        y: 0,
        from_layer: "top",
        to_layer: "inner1",
        outer_diameter: 0.7,
      },
      { route_type: "wire", x: 0, y: 0, width: 0.15, layer: "inner1" },
      { route_type: "wire", x: 0, y: -2, width: 0.15, layer: "inner1" },
      {
        route_type: "via",
        x: 0,
        y: -2,
        from_layer: "inner1",
        to_layer: "inner2",
        outer_diameter: 0.7,
      },
      { route_type: "wire", x: 0, y: -2, width: 0.15, layer: "inner2" },
      { route_type: "wire", x: 0.55, y: -2, width: 0.15, layer: "inner2" },
      { route_type: "wire", x: 0.55, y: 0, width: 0.15, layer: "inner2" },
      {
        route_type: "via",
        x: 0.55,
        y: 0,
        from_layer: "inner2",
        to_layer: "bottom",
        outer_diameter: 0.7,
      },
      { route_type: "wire", x: 0.55, y: 0, width: 0.15, layer: "bottom" },
      { route_type: "wire", x: 2.55, y: 0, width: 0.15, layer: "bottom" },
    ],
    4,
  )
  expect(checkPcbTraceSelfShorts(disjointBlindVias)).toEqual([])

  const stackedMicrovias = buildMatchedTraceCircuit(
    [
      { route_type: "wire", x: -2, y: 0, width: 0.15, layer: "top" },
      { route_type: "wire", x: 0, y: 0, width: 0.15, layer: "top" },
      {
        route_type: "via",
        x: 0,
        y: 0,
        from_layer: "top",
        to_layer: "inner1",
        outer_diameter: 0.5,
      },
      {
        route_type: "via",
        x: 0,
        y: 0,
        from_layer: "inner1",
        to_layer: "bottom",
        outer_diameter: 0.5,
      },
      { route_type: "wire", x: 0, y: 0, width: 0.15, layer: "bottom" },
      { route_type: "wire", x: 2, y: 0, width: 0.15, layer: "bottom" },
    ],
    4,
  )
  expect(checkPcbTraceSelfShorts(stackedMicrovias)).toEqual([])

  const directBridgeInsideVias = buildMatchedTraceCircuit([
    { route_type: "wire", x: -2, y: 0, width: 0.15, layer: "top" },
    { route_type: "wire", x: 0, y: 0, width: 0.15, layer: "top" },
    {
      route_type: "via",
      x: 0,
      y: 0,
      from_layer: "top",
      to_layer: "bottom",
      outer_diameter: 0.7,
    },
    { route_type: "wire", x: 0, y: 0, width: 0.15, layer: "bottom" },
    { route_type: "wire", x: 0.5, y: 0, width: 0.15, layer: "bottom" },
    {
      route_type: "via",
      x: 0.5,
      y: 0,
      from_layer: "bottom",
      to_layer: "top",
      outer_diameter: 0.7,
    },
    { route_type: "wire", x: 0.5, y: 0, width: 0.15, layer: "top" },
    { route_type: "wire", x: 2.5, y: 0, width: 0.15, layer: "top" },
  ])
  expect(checkPcbTraceSelfShorts(directBridgeInsideVias)).toEqual([])
})
