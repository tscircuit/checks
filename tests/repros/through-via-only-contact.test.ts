import { expect, test } from "bun:test"
import type { AnyCircuitElement, PcbTrace } from "circuit-json"
import { convertCircuitJsonToPcbSvg } from "circuit-to-svg"
import { checkTracesAreContiguous } from "../../lib/check-traces-are-contiguous/check-traces-are-contiguous"
import { checkDanglingTraces } from "../../lib/check-dangling-traces/check-dangling-traces"

test("a net-owned through-pad transition contacts an existing barrel without planar wire", (): void => {
  // Reduced from the native H616 GND handoff. The local dogbone owns the
  // through-via; a later route reuses its barrel without adding planar copper.
  const circuit: AnyCircuitElement[] = [
    {
      type: "pcb_board",
      pcb_board_id: "board",
      center: { x: 0, y: 0 },
      width: 3,
      height: 2,
      thickness: 1.6,
      material: "fr4",
      num_layers: 4,
    },
    {
      type: "source_net",
      source_net_id: "ground",
      name: "GND",
      member_source_group_ids: [],
    },
    {
      type: "source_trace",
      source_trace_id: "escape_source",
      connected_source_port_ids: ["pad_source"],
      connected_source_net_ids: ["ground"],
    },
    {
      type: "pcb_port",
      pcb_port_id: "pad_port",
      source_port_id: "pad_source",
      x: -1,
      y: 0,
      layers: ["top"],
    },
    {
      type: "pcb_smtpad",
      pcb_smtpad_id: "pad",
      pcb_port_id: "pad_port",
      shape: "rect",
      x: -1,
      y: 0,
      width: 0.4,
      height: 0.4,
      layer: "top",
    },
    {
      type: "pcb_trace",
      pcb_trace_id: "escape",
      source_trace_id: "escape_source",
      route: [
        { route_type: "wire", x: -1, y: 0, layer: "top", width: 0.1 },
        { route_type: "wire", x: 0, y: 0, layer: "top", width: 0.1 },
        {
          route_type: "via",
          x: 0,
          y: 0,
          from_layer: "top",
          to_layer: "inner1",
        },
        { route_type: "wire", x: 0, y: 0, layer: "inner1", width: 0.1 },
      ],
    },
    {
      type: "pcb_via",
      pcb_via_id: "barrel",
      pcb_trace_id: "escape",
      x: 0,
      y: 0,
      hole_diameter: 0.15,
      outer_diameter: 0.35,
      layers: ["top", "inner1", "inner2", "bottom"],
    },
    {
      type: "pcb_trace",
      pcb_trace_id: "barrel_contact",
      source_trace_id: "ground",
      route: [
        { route_type: "wire", x: 0, y: 0, layer: "top", width: 0.25 },
        {
          route_type: "through_pad",
          start: { x: 0, y: 0 },
          end: { x: 0, y: 0 },
          start_layer: "top",
          end_layer: "inner2",
          width: 0.25,
        },
        { route_type: "wire", x: 0, y: 0, layer: "inner2", width: 0.25 },
      ],
    },
  ]
  const errors = [
    ...checkTracesAreContiguous(circuit),
    ...checkDanglingTraces(circuit),
  ]
  expect(
    convertCircuitJsonToPcbSvg([...circuit, ...errors], {
      shouldDrawErrors: true,
      showErrorsInTextOverlay: true,
    }),
  ).toMatchSvgSnapshot(import.meta.path)
  expect(errors).toEqual([])

  const buried = circuit.map(
    (element): AnyCircuitElement =>
      element.type === "pcb_via"
        ? { ...element, layers: ["top", "inner1"] }
        : element,
  )
  expect(
    checkTracesAreContiguous(buried).some(
      (error) => error.pcb_trace_id === "barrel_contact",
    ),
  ).toBe(true)
  expect(
    checkDanglingTraces(buried).some(
      (error) => error.pcb_trace_id === "barrel_contact",
    ),
  ).toBe(true)

  const noBarrel = circuit
    .filter((element) => element.type !== "pcb_via")
    .map(
      (element): AnyCircuitElement =>
        element.type === "pcb_trace" && element.pcb_trace_id === "escape"
          ? { ...element, route: element.route.slice(0, 2) }
          : element,
    )
  expect(
    checkDanglingTraces(noBarrel).some(
      (error) => error.pcb_trace_id === "barrel_contact",
    ),
  ).toBe(true)

  const gap = circuit.map((element): AnyCircuitElement => {
    if (
      element.type !== "pcb_trace" ||
      element.pcb_trace_id !== "barrel_contact"
    ) {
      return element
    }
    const route: PcbTrace["route"] = element.route.map((point) =>
      point.route_type === "through_pad"
        ? { ...point, start: { x: 0.3, y: 0 }, end: { x: 0.3, y: 0 } }
        : { ...point, x: 0.3 },
    )
    return { ...element, route }
  })
  expect(
    checkTracesAreContiguous(gap).some(
      (error) => error.pcb_trace_id === "barrel_contact",
    ),
  ).toBe(true)
  expect(
    checkDanglingTraces(gap).some(
      (error) => error.pcb_trace_id === "barrel_contact",
    ),
  ).toBe(true)
})
