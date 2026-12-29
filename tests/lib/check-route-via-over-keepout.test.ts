import { expect, test } from "bun:test"
import type { PCBKeepout, PcbBoard, PcbTrace, PcbVia } from "circuit-json"
import { convertCircuitJsonToPcbSvg } from "circuit-to-svg"
import { checkPcbCopperOverKeepout } from "lib/check-pcb-copper-over-keepout"
import { runAllPlacementChecks } from "lib/run-all-checks"

const board: PcbBoard = {
  type: "pcb_board",
  pcb_board_id: "pcb_board_1",
  subcircuit_id: "subcircuit_1",
  center: { x: 0, y: 0 },
  width: 10,
  height: 6,
  thickness: 1.6,
  num_layers: 4,
  material: "fr4",
}
const keepout: PCBKeepout = {
  type: "pcb_keepout",
  pcb_keepout_id: "pcb_keepout_1",
  subcircuit_id: board.subcircuit_id,
  shape: "circle",
  center: { x: 0, y: 0 },
  radius: 1,
  layers: ["top"],
  allow_placements: true,
  allow_traces: true,
}
const via = {
  route_type: "via",
  x: 1.2,
  y: 0,
  from_layer: "bottom",
  to_layer: "top",
  outer_diameter: 0.6,
  hole_diameter: 0.3,
} as const
const trace: PcbTrace = {
  type: "pcb_trace",
  pcb_trace_id: "pcb_trace_1",
  subcircuit_id: board.subcircuit_id,
  route: [
    { route_type: "wire", x: -3, y: 0, layer: "bottom", width: 0.1 },
    via,
    { route_type: "wire", x: 3, y: 0, layer: "top", width: 0.1 },
  ],
}

test("a route via's rim overlaps even when wires and placements are allowed", async () => {
  const input = [board, keepout, trace]
  const diagnostics = checkPcbCopperOverKeepout(input)
  expect(diagnostics).toHaveLength(1)
  expect(diagnostics[0]).toMatchObject({
    type: "pcb_placement_error",
    message: "Copper for via on unnamed trace overlaps a PCB keepout",
    subcircuit_id: board.subcircuit_id,
  })
  expect(await runAllPlacementChecks(input)).toContainEqual(diagnostics[0])
  await expect(
    convertCircuitJsonToPcbSvg(
      [
        ...input,
        {
          type: "pcb_note_text",
          pcb_note_text_id: "result",
          anchor_position: { x: 0, y: 2 },
          anchor_alignment: "center",
          font: "tscircuit2024",
          font_size: 0.22,
          layer: "top",
          text: diagnostics[0].message,
        },
      ],
      { width: 900, height: 540 },
    ),
  ).toMatchSvgSnapshot(import.meta.path)
  expect(
    checkPcbCopperOverKeepout([
      board,
      keepout,
      {
        ...trace,
        route: [{ ...via, x: 1.4 }],
      },
    ]),
  ).toEqual([])
})

test("advisory keepouts on intermediate layers reference the real trace", () => {
  const diagnostics = checkPcbCopperOverKeepout([
    board,
    {
      ...keepout,
      layers: ["inner2"],
      warning_only: true,
      description: "Antenna",
    },
    { ...trace, source_trace_id: "source_trace_1" },
    {
      type: "source_trace",
      source_trace_id: "source_trace_1",
      display_name: "CLK",
      connected_source_port_ids: [],
      connected_source_net_ids: [],
    },
  ])
  expect(diagnostics).toHaveLength(1)
  expect(diagnostics[0]).toMatchObject({
    type: "pcb_keepout_overlap_warning",
    message: 'Copper for via on CLK overlaps advisory PCB keepout "Antenna"',
    pcb_trace_ids: [trace.pcb_trace_id],
  })
  expect(diagnostics[0]).not.toHaveProperty("pcb_via_ids")
})

test("a blind route via does not reach top copper or another board", () => {
  const blind = { ...trace, route: [{ ...via, to_layer: "inner2" as const }] }
  expect(checkPcbCopperOverKeepout([board, keepout, blind])).toEqual([])
  expect(
    checkPcbCopperOverKeepout([
      board,
      keepout,
      { ...board, pcb_board_id: "pcb_board_2", subcircuit_id: "subcircuit_2" },
      { ...trace, subcircuit_id: "subcircuit_2" },
    ]),
  ).toEqual([])
})

test("a materialized via is counted once and its physical span wins", () => {
  const physical: PcbVia = {
    type: "pcb_via",
    pcb_via_id: "pcb_via_1",
    x: via.x,
    y: via.y,
    outer_diameter: via.outer_diameter,
    hole_diameter: via.hole_diameter,
    layers: ["top", "bottom"],
  }
  const diagnostics = checkPcbCopperOverKeepout([
    board,
    { ...keepout, warning_only: true },
    trace,
    physical,
  ])
  expect(diagnostics).toHaveLength(1)
  expect(diagnostics[0]).toMatchObject({ pcb_via_ids: [physical.pcb_via_id] })
  expect(
    checkPcbCopperOverKeepout([
      board,
      keepout,
      trace,
      {
        ...physical,
        pcb_trace_id: trace.pcb_trace_id,
        layers: ["bottom", "inner2"],
      },
    ]),
  ).toEqual([])
})

test("stacked route vias at one position can cross different layers", () => {
  const stacked: PcbTrace = {
    ...trace,
    route: [
      { ...via, from_layer: "top", to_layer: "inner1" },
      { ...via, from_layer: "inner1", to_layer: "bottom" },
    ],
  }
  const input = [board, { ...keepout, layers: ["bottom"] }, stacked]
  expect(checkPcbCopperOverKeepout(input)).toHaveLength(1)
})
