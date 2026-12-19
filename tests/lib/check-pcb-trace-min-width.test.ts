import { expect, test } from "bun:test"
import type { AnyCircuitElement } from "circuit-json"
import { checkPcbTraceMinWidth } from "lib/check-pcb-trace-min-width"
import { runAllRoutingChecks } from "lib/run-all-checks"
import { containsCircuitJsonId } from "lib/util/get-readable-names"

const clearMouseFixture = (): AnyCircuitElement[] => [
  {
    type: "pcb_board",
    pcb_board_id: "board",
    center: { x: 0.5, y: 0 },
    width: 5,
    height: 2,
    thickness: 1.6,
    num_layers: 2,
    material: "fr4",
    min_trace_width: 0.15,
  },
  {
    type: "source_trace",
    source_trace_id: "pair",
    connected_source_port_ids: ["resistor_pin2", "via_top"],
    connected_source_net_ids: ["PAIR"],
    display_name: "R_PAIR to ESC_PAIR",
  },
  {
    type: "pcb_port",
    pcb_port_id: "start",
    source_port_id: "resistor_pin2",
    pcb_component_id: "resistor",
    x: 2,
    y: 0,
    layers: ["top"],
  },
  {
    type: "pcb_port",
    pcb_port_id: "end",
    source_port_id: "via_top",
    pcb_component_id: "via",
    x: 0,
    y: 0,
    layers: ["top"],
  },
  {
    type: "pcb_smtpad",
    pcb_smtpad_id: "pad",
    pcb_component_id: "resistor",
    pcb_port_id: "start",
    shape: "rect",
    x: 2,
    y: 0,
    width: 0.4,
    height: 0.4,
    layer: "top",
  },
  {
    type: "pcb_via",
    pcb_via_id: "escape",
    x: 0,
    y: 0,
    outer_diameter: 0.6,
    hole_diameter: 0.3,
    layers: ["top", "bottom"],
    pcb_port_ids: ["end"],
    source_net_id: "PAIR",
  },
  {
    type: "pcb_trace",
    pcb_trace_id: "route",
    source_trace_id: "pair",
    route: [
      {
        route_type: "wire",
        x: 2,
        y: 0,
        width: 0.15,
        layer: "top",
        start_pcb_port_id: "start",
      },
      ...[
        [0.75, 0.1438980579413864],
        [0.65625, 0.1377961158827728],
        [0.5625, 0.1316941738241592],
        [0.46875, 0.12559223176554563],
        [0.375, 0.11949028970693203],
        [0.28125, 0.11338834764831844],
        [0.1875, 0.10728640558970484],
        [0.09375, 0.10606601717798213],
        [0.075, 0.10606601717798213],
      ].map(([x, width]) => ({
        route_type: "wire" as const,
        x,
        y: 0,
        width,
        layer: "top" as const,
      })),
      {
        route_type: "wire",
        x: 0,
        y: 0,
        width: 0.15,
        layer: "top",
        end_pcb_port_id: "end",
      },
    ],
  },
  {
    type: "source_trace",
    source_trace_id: "manual",
    connected_source_port_ids: ["mcu_pin", "via_top"],
    connected_source_net_ids: ["PAIR"],
    display_name: "MCU PAIR pin to escape via",
  },
  {
    type: "pcb_port",
    pcb_port_id: "mcu_port",
    source_port_id: "mcu_pin",
    pcb_component_id: "mcu",
    x: -1.100047,
    y: -0.299937,
    layers: ["top"],
  },
  {
    type: "pcb_smtpad",
    pcb_smtpad_id: "mcu_pad",
    pcb_component_id: "mcu",
    pcb_port_id: "mcu_port",
    shape: "rect",
    x: -1.100047,
    y: -0.299937,
    width: 0.3,
    height: 0.3,
    layer: "top",
  },
  {
    type: "pcb_trace",
    pcb_trace_id: "stub",
    source_trace_id: "manual",
    route: [
      {
        route_type: "wire",
        x: -1.100047,
        y: -0.299937,
        width: 0.15,
        layer: "top",
        start_pcb_port_id: "mcu_port",
      },
      {
        route_type: "wire",
        x: 0,
        y: 0,
        width: 0.15,
        layer: "top",
        end_pcb_port_id: "end",
      },
    ],
  },
]

test("detects exposed copper below board min_trace_width beside an escape via (#587)", async () => {
  const control = structuredClone(clearMouseFixture())
  for (const record of control) {
    if (record.type !== "pcb_trace") continue
    for (const point of record.route) {
      if (point.route_type === "wire") point.width = 0.15
    }
  }
  expect(await runAllRoutingChecks(control)).toHaveLength(0)

  const circuitJson = clearMouseFixture()
  const direct = checkPcbTraceMinWidth(circuitJson)
  expect(direct).toHaveLength(1)
  expect(direct[0]).toMatchObject({
    type: "pcb_trace_warning",
    warning_type: "pcb_trace_warning",
    pcb_trace_id: "route",
    source_trace_id: "pair",
  })
  expect(direct[0].message).toContain("0.119mm")
  expect(direct[0].message).toContain("0.15mm")
  expect(direct[0].center!.x).toBeGreaterThan(0.3)
  expect(direct[0].center!.x).toBeLessThanOrEqual(0.375)
  expect(containsCircuitJsonId(direct[0].message)).toBe(false)

  const diagnostics = await runAllRoutingChecks(circuitJson)
  expect(
    diagnostics.some((diagnostic) =>
      /width|thickness/i.test(diagnostic.message),
    ),
  ).toBe(true)
  expect(
    diagnostics.filter(
      (d) => d.type === "pcb_trace_warning" && d.pcb_trace_id === "route",
    ),
  ).toHaveLength(1)
})

test("exempts narrow trace segments covered by connected pad, plated hole, via, or same-net copper pour", () => {
  const circuitJson: AnyCircuitElement[] = [
    {
      type: "pcb_board",
      pcb_board_id: "board",
      center: { x: 0, y: 0 },
      width: 20,
      height: 10,
      thickness: 1.6,
      num_layers: 2,
      material: "fr4",
      min_trace_width: 0.15,
    },
    {
      type: "pcb_port",
      pcb_port_id: "p1",
      source_port_id: "sp1",
      pcb_component_id: "c1",
      x: 0,
      y: 0,
      layers: ["top"],
    },
    {
      type: "pcb_port",
      pcb_port_id: "p2",
      source_port_id: "sp2",
      pcb_component_id: "c2",
      x: 5,
      y: 0,
      layers: ["top"],
    },
    {
      type: "pcb_smtpad",
      pcb_smtpad_id: "pad1",
      pcb_component_id: "c1",
      pcb_port_id: "p1",
      shape: "rect",
      x: 0,
      y: 0,
      width: 1,
      height: 1,
      layer: "top",
    },
    {
      type: "pcb_plated_hole",
      pcb_plated_hole_id: "hole2",
      pcb_component_id: "c2",
      pcb_port_id: "p2",
      shape: "circle",
      x: 5,
      y: 0,
      outer_diameter: 1.2,
      hole_diameter: 0.6,
      layers: ["top", "bottom"],
    },
    {
      type: "pcb_via",
      pcb_via_id: "via1",
      x: 2.5,
      y: 0,
      outer_diameter: 1.0,
      hole_diameter: 0.4,
      layers: ["top", "bottom"],
      source_net_id: "net1",
    },
    {
      type: "pcb_copper_pour",
      pcb_copper_pour_id: "pour1",
      shape: "rect",
      layer: "top",
      covered_with_solder_mask: true,
      center: { x: 2.5, y: 0 },
      width: 4.5,
      height: 1.0,
      source_net_id: "net1",
    },
    {
      type: "source_trace",
      source_trace_id: "st1",
      connected_source_port_ids: ["sp1", "sp2"],
      connected_source_net_ids: ["net1"],
    },
    {
      type: "pcb_trace",
      pcb_trace_id: "tr1",
      source_trace_id: "st1",
      route: [
        {
          route_type: "wire",
          x: 0,
          y: 0,
          width: 0.08,
          layer: "top",
          start_pcb_port_id: "p1",
        },
        {
          route_type: "wire",
          x: 2.5,
          y: 0,
          width: 0.08,
          layer: "top",
        },
        {
          route_type: "wire",
          x: 5,
          y: 0,
          width: 0.08,
          layer: "top",
          end_pcb_port_id: "p2",
        },
      ],
    },
  ]

  expect(checkPcbTraceMinWidth(circuitJson)).toEqual([])
})

test("foreign-net copper does not shield an undersized trace", () => {
  const circuitJson: AnyCircuitElement[] = [
    {
      type: "pcb_board",
      pcb_board_id: "board",
      center: { x: 0, y: 0 },
      width: 10,
      height: 10,
      thickness: 1.6,
      num_layers: 2,
      material: "fr4",
      min_trace_width: 0.15,
    },
    {
      type: "pcb_port",
      pcb_port_id: "p1",
      source_port_id: "sp1",
      pcb_component_id: "c1",
      x: 0,
      y: 0,
      layers: ["top"],
    },
    {
      type: "pcb_port",
      pcb_port_id: "p2",
      source_port_id: "sp2",
      pcb_component_id: "c2",
      x: 4,
      y: 0,
      layers: ["top"],
    },
    {
      type: "pcb_copper_pour",
      pcb_copper_pour_id: "foreign_pour",
      shape: "rect",
      layer: "top",
      covered_with_solder_mask: true,
      center: { x: 2, y: 0 },
      width: 4,
      height: 2,
      source_net_id: "NET_B",
    },
    {
      type: "source_trace",
      source_trace_id: "st1",
      connected_source_port_ids: ["sp1", "sp2"],
      connected_source_net_ids: ["NET_A"],
    },
    {
      type: "pcb_trace",
      pcb_trace_id: "tr1",
      source_trace_id: "st1",
      route: [
        {
          route_type: "wire",
          x: 0,
          y: 0,
          width: 0.1,
          layer: "top",
          start_pcb_port_id: "p1",
        },
        {
          route_type: "wire",
          x: 4,
          y: 0,
          width: 0.1,
          layer: "top",
          end_pcb_port_id: "p2",
        },
      ],
    },
  ]

  const errors = checkPcbTraceMinWidth(circuitJson)
  expect(errors).toHaveLength(1)
  expect(errors[0].pcb_trace_id).toBe("tr1")
})

test("handles interpolated widths, per-segment tapers, per-board rules, and readable fallbacks", () => {
  const circuitJson: AnyCircuitElement[] = [
    {
      type: "pcb_board",
      pcb_board_id: "board_a",
      center: { x: 0, y: 0 },
      width: 20,
      height: 10,
      thickness: 1.6,
      num_layers: 2,
      material: "fr4",
      min_trace_width: 0.2,
      subcircuit_id: "sub_a",
    },
    {
      type: "pcb_board",
      pcb_board_id: "board_b",
      center: { x: 40, y: 0 },
      width: 20,
      height: 10,
      thickness: 1.6,
      num_layers: 2,
      material: "fr4",
      min_trace_width: 0.12,
      subcircuit_id: "sub_b",
    },
    {
      type: "pcb_trace",
      pcb_trace_id: "pcb_trace_interpolated_a",
      subcircuit_id: "sub_a",
      route_thickness_mode: "interpolated",
      route: [
        { route_type: "wire", x: 0, y: 0, width: 0.3, layer: "top" },
        { route_type: "wire", x: 4, y: 0, width: 0.1, layer: "top" },
      ],
    },
    {
      type: "pcb_trace",
      pcb_trace_id: "pcb_trace_ok_b",
      subcircuit_id: "sub_b",
      route: [
        {
          route_type: "wire",
          x: 35,
          y: 0,
          width: 0.15,
          start_width: 0.15,
          end_width: 0.12,
          layer: "top",
        },
        { route_type: "wire", x: 45, y: 0, width: 0.15, layer: "top" },
      ],
    },
  ]

  const errors = checkPcbTraceMinWidth(circuitJson)
  expect(errors).toHaveLength(1)
  expect(errors[0].pcb_trace_id).toBe("pcb_trace_interpolated_a")
  expect(errors[0].center!.x).toBeGreaterThan(2)
  expect(errors[0].center!.x).toBeLessThanOrEqual(4)
  expect(containsCircuitJsonId(errors[0].message)).toBe(false)

  expect(checkPcbTraceMinWidth(circuitJson, { minTraceWidth: 0.08 })).toEqual(
    [],
  )
  for (const invalid of [0, -0.1, Number.NaN, Number.POSITIVE_INFINITY]) {
    expect(() =>
      checkPcbTraceMinWidth(circuitJson, { minTraceWidth: invalid }),
    ).toThrow()
  }
})
