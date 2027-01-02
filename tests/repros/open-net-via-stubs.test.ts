import { describe, expect, test } from "bun:test"
import type { AnyCircuitElement } from "circuit-json"
import { checkEachPcbPortConnectedToPcbTraces } from "lib/check-each-pcb-port-connected-to-pcb-trace"

describe("issue #664: open net with disconnected via stubs", () => {
  const buildTwoViaStubsFixture = (
    joinViasOnBottom: boolean,
  ): AnyCircuitElement[] => {
    const elements: AnyCircuitElement[] = [
      {
        type: "source_net",
        source_net_id: "source_net_v3_3",
        name: "V3_3",
        member_source_group_ids: [],
        is_power: true,
      },
      {
        type: "source_component",
        source_component_id: "sc_r1",
        ftype: "simple_resistor",
        name: "R1",
        resistance: 1000,
        supplier_part_numbers: {},
      },
      {
        type: "source_component",
        source_component_id: "sc_r2",
        ftype: "simple_resistor",
        name: "R2",
        resistance: 1000,
        supplier_part_numbers: {},
      },
      {
        type: "source_port",
        source_port_id: "sp_r1_1",
        source_component_id: "sc_r1",
        name: "pin1",
        pin_number: 1,
        port_hints: ["1"],
      },
      {
        type: "source_port",
        source_port_id: "sp_r2_1",
        source_component_id: "sc_r2",
        name: "pin1",
        pin_number: 1,
        port_hints: ["1"],
      },
      {
        type: "source_trace",
        source_trace_id: "st_r1_v3_3",
        connected_source_port_ids: ["sp_r1_1"],
        connected_source_net_ids: ["source_net_v3_3"],
      },
      {
        type: "source_trace",
        source_trace_id: "st_r2_v3_3",
        connected_source_port_ids: ["sp_r2_1"],
        connected_source_net_ids: ["source_net_v3_3"],
      },
      {
        type: "pcb_component",
        pcb_component_id: "pc_r1",
        source_component_id: "sc_r1",
        center: { x: -10, y: 0 },
        width: 1.6,
        height: 0.8,
        layer: "top",
        rotation: 0,
        obstructs_within_bounds: true,
      },
      {
        type: "pcb_component",
        pcb_component_id: "pc_r2",
        source_component_id: "sc_r2",
        center: { x: 10, y: 0 },
        width: 1.6,
        height: 0.8,
        layer: "top",
        rotation: 0,
        obstructs_within_bounds: true,
      },
      {
        type: "pcb_port",
        pcb_port_id: "pp_r1_1",
        source_port_id: "sp_r1_1",
        pcb_component_id: "pc_r1",
        x: -10.5,
        y: 0,
        layers: ["top"],
      },
      {
        type: "pcb_port",
        pcb_port_id: "pp_r2_1",
        source_port_id: "sp_r2_1",
        pcb_component_id: "pc_r2",
        x: 9.5,
        y: 0,
        layers: ["top"],
      },
      {
        type: "pcb_trace",
        pcb_trace_id: "pt_r1",
        source_trace_id: "st_r1_v3_3",
        route: [
          {
            route_type: "wire",
            x: -10.5,
            y: 0,
            width: 0.15,
            layer: "top",
            start_pcb_port_id: "pp_r1_1",
          },
          { route_type: "wire", x: -10.5, y: 2, width: 0.15, layer: "top" },
          {
            route_type: "via",
            x: -10.5,
            y: 2,
            from_layer: "top",
            to_layer: "bottom",
          },
        ],
      },
      {
        type: "pcb_via",
        pcb_via_id: "via_r1",
        pcb_trace_id: "pt_r1",
        x: -10.5,
        y: 2,
        hole_diameter: 0.3,
        outer_diameter: 0.6,
        layers: ["top", "bottom"],
      },
      {
        type: "pcb_trace",
        pcb_trace_id: "pt_r2",
        source_trace_id: "st_r2_v3_3",
        route: [
          {
            route_type: "wire",
            x: 9.5,
            y: 0,
            width: 0.15,
            layer: "top",
            start_pcb_port_id: "pp_r2_1",
          },
          { route_type: "wire", x: 9.5, y: 2, width: 0.15, layer: "top" },
          {
            route_type: "via",
            x: 9.5,
            y: 2,
            from_layer: "top",
            to_layer: "bottom",
          },
        ],
      },
      {
        type: "pcb_via",
        pcb_via_id: "via_r2",
        pcb_trace_id: "pt_r2",
        x: 9.5,
        y: 2,
        hole_diameter: 0.3,
        outer_diameter: 0.6,
        layers: ["top", "bottom"],
      },
    ]

    if (joinViasOnBottom) {
      elements.push({
        type: "pcb_trace",
        pcb_trace_id: "pt_bridge_bottom",
        source_trace_id: "st_r1_v3_3",
        route: [
          { route_type: "wire", x: -10.5, y: 2, width: 0.2, layer: "bottom" },
          { route_type: "wire", x: 9.5, y: 2, width: 0.2, layer: "bottom" },
        ],
      })
    }

    return elements
  }

  test("reports open net error when two pins on V3_3 only have disconnected via stubs", () => {
    const errors = checkEachPcbPortConnectedToPcbTraces(
      buildTwoViaStubsFixture(false),
    )
    expect(errors).toHaveLength(1)
    expect(errors[0]!.pcb_port_not_connected_error_id).toBe(
      "pcb_port_not_connected_error_net_source_net_v3_3",
    )
    expect(errors[0]!.message).toContain("V3_3")
    expect(errors[0]!.pcb_port_ids).toEqual(["pp_r1_1", "pp_r2_1"])
  })

  test("passes when the two via stubs are physically joined on the bottom layer", () => {
    const errors = checkEachPcbPortConnectedToPcbTraces(
      buildTwoViaStubsFixture(true),
    )
    expect(errors).toHaveLength(0)
  })

  test("reports open trace when a direct 2-port trace only has disconnected via stubs", () => {
    const elements: AnyCircuitElement[] = buildTwoViaStubsFixture(false)
      .filter((el) => el.type !== "source_net" && el.type !== "source_trace")
      .map((el) =>
        el.type === "pcb_trace"
          ? { ...el, source_trace_id: "st_direct_r1_r2" }
          : el,
      )
    elements.push({
      type: "source_trace",
      source_trace_id: "st_direct_r1_r2",
      connected_source_port_ids: ["sp_r1_1", "sp_r2_1"],
      connected_source_net_ids: [],
    })
    const errors = checkEachPcbPortConnectedToPcbTraces(elements)
    expect(errors).toHaveLength(1)
    expect(errors[0]!.pcb_port_not_connected_error_id).toBe(
      "pcb_port_not_connected_error_trace_st_direct_r1_r2",
    )
    expect(errors[0]!.pcb_port_ids).toEqual(["pp_r1_1", "pp_r2_1"])
  })

  test("passes when two net stubs are bridged through internally_connected_source_port_ids", () => {
    const elements: AnyCircuitElement[] = [
      ...buildTwoViaStubsFixture(false),
      {
        type: "source_component",
        source_component_id: "sc_j1",
        ftype: "simple_chip",
        name: "J1",
        supplier_part_numbers: {},
        internally_connected_source_port_ids: [["sp_j1_1", "sp_j1_2"]],
      } as AnyCircuitElement,
      {
        type: "source_port",
        source_port_id: "sp_j1_1",
        source_component_id: "sc_j1",
        name: "pin1",
        pin_number: 1,
        port_hints: ["1"],
      },
      {
        type: "source_port",
        source_port_id: "sp_j1_2",
        source_component_id: "sc_j1",
        name: "pin2",
        pin_number: 2,
        port_hints: ["2"],
      },
      {
        type: "source_trace",
        source_trace_id: "st_j1_1_v3_3",
        connected_source_port_ids: ["sp_j1_1"],
        connected_source_net_ids: ["source_net_v3_3"],
      },
      {
        type: "source_trace",
        source_trace_id: "st_j1_2_v3_3",
        connected_source_port_ids: ["sp_j1_2"],
        connected_source_net_ids: ["source_net_v3_3"],
      },
      {
        type: "pcb_component",
        pcb_component_id: "pc_j1",
        source_component_id: "sc_j1",
        center: { x: 0, y: 2 },
        width: 4,
        height: 2,
        layer: "top",
        rotation: 0,
        obstructs_within_bounds: true,
      },
      {
        type: "pcb_port",
        pcb_port_id: "pp_j1_1",
        source_port_id: "sp_j1_1",
        pcb_component_id: "pc_j1",
        x: -2,
        y: 2,
        layers: ["top"],
      },
      {
        type: "pcb_port",
        pcb_port_id: "pp_j1_2",
        source_port_id: "sp_j1_2",
        pcb_component_id: "pc_j1",
        x: 2,
        y: 2,
        layers: ["top"],
      },
      {
        type: "pcb_trace",
        pcb_trace_id: "pt_bridge_left",
        source_trace_id: "st_j1_1_v3_3",
        route: [
          {
            route_type: "wire",
            x: -10.5,
            y: 2,
            width: 0.2,
            layer: "top",
          },
          {
            route_type: "wire",
            x: -2,
            y: 2,
            width: 0.2,
            layer: "top",
            end_pcb_port_id: "pp_j1_1",
          },
        ],
      },
      {
        type: "pcb_trace",
        pcb_trace_id: "pt_bridge_right",
        source_trace_id: "st_j1_2_v3_3",
        route: [
          {
            route_type: "wire",
            x: 2,
            y: 2,
            width: 0.2,
            layer: "top",
            start_pcb_port_id: "pp_j1_2",
          },
          {
            route_type: "wire",
            x: 9.5,
            y: 2,
            width: 0.2,
            layer: "top",
          },
        ],
      },
    ]
    const errors = checkEachPcbPortConnectedToPcbTraces(elements)
    expect(errors).toHaveLength(0)
  })
})
