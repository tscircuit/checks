import { describe, expect, test } from "bun:test"
import type { AnyCircuitElement } from "circuit-json"
import { checkEachPcbTraceNonOverlapping } from "lib/check-each-pcb-trace-non-overlapping/check-each-pcb-trace-non-overlapping"
import { checkPadPadClearance } from "lib/check-pad-pad-clearance"
import { checkPadTraceClearance } from "lib/check-pad-trace-clearance"
import { checkViaTraceClearance } from "lib/check-via-trace-clearance"
import { runAllRoutingChecks } from "lib/run-all-checks"

type SourceNetWithClearance = Extract<
  AnyCircuitElement,
  { type: "source_net" }
> & {
  min_trace_clearance?: number
}

const makeBoard = (numLayers?: number): AnyCircuitElement =>
  ({
    type: "pcb_board",
    pcb_board_id: "pcb_board_0",
    center: { x: 0, y: 0 },
    width: 40,
    height: 20,
    thickness: 1.6,
    ...(numLayers !== undefined ? { num_layers: numLayers } : {}),
    material: "fr4",
    min_trace_to_pad_edge_clearance: 0.1,
    min_pad_edge_to_pad_edge_clearance: 0.1,
  }) as AnyCircuitElement

describe("source_net.min_trace_clearance enforcement", () => {
  test("trace-trace uses max(existing, netA, netB) and respects boundary", () => {
    const baseCircuit = (gapMm: number): AnyCircuitElement[] => [
      makeBoard(2),
      {
        type: "source_net",
        source_net_id: "sn_a",
        name: "NET_A",
        member_source_group_ids: [],
        min_trace_clearance: 0.15,
      } as SourceNetWithClearance,
      {
        type: "source_net",
        source_net_id: "sn_b",
        name: "NET_B",
        member_source_group_ids: [],
        min_trace_clearance: 0.25,
      } as SourceNetWithClearance,
      {
        type: "source_trace",
        source_trace_id: "st_a",
        connected_source_port_ids: [],
        connected_source_net_ids: ["sn_a"],
      },
      {
        type: "source_trace",
        source_trace_id: "st_b",
        connected_source_port_ids: [],
        connected_source_net_ids: ["sn_b"],
      },
      {
        type: "pcb_trace",
        pcb_trace_id: "pt_a",
        source_trace_id: "st_a",
        route: [
          { route_type: "wire", x: 0, y: 0, width: 0.2, layer: "top" },
          { route_type: "wire", x: 10, y: 0, width: 0.2, layer: "top" },
        ],
      },
      {
        type: "pcb_trace",
        pcb_trace_id: "pt_b",
        source_trace_id: "st_b",
        route: [
          {
            route_type: "wire",
            x: 0,
            y: 0.2 + gapMm,
            width: 0.2,
            layer: "top",
          },
          {
            route_type: "wire",
            x: 10,
            y: 0.2 + gapMm,
            width: 0.2,
            layer: "top",
          },
        ],
      },
    ]

    const failing = checkEachPcbTraceNonOverlapping(baseCircuit(0.2))
    expect(failing).toHaveLength(1)
    expect(failing[0]?.type).toBe("pcb_trace_error")
    expect(failing[0]?.message).not.toContain("pt_a")
    expect(failing[0]?.message).not.toContain("pt_b")

    const passing = checkEachPcbTraceNonOverlapping(baseCircuit(0.26))
    expect(passing).toHaveLength(0)
  })

  test("trace-pad applies clearance symmetrically for both SMT pads and plated holes", () => {
    // Case A: plain trace next to an SMT pad on HV net (0.25mm), gap = 0.20mm
    const circuitPadHv: AnyCircuitElement[] = [
      makeBoard(2),
      {
        type: "source_component",
        source_component_id: "sc1",
        name: "R1",
        ftype: "simple_resistor",
        resistance: 1000,
      },
      {
        type: "pcb_component",
        pcb_component_id: "pc1",
        source_component_id: "sc1",
        center: { x: 5, y: 0.8 },
        width: 1,
        height: 1,
        layer: "top",
        rotation: 0,
        obstructs_within_bounds: true,
      },
      {
        type: "source_port",
        source_port_id: "sp1",
        source_component_id: "sc1",
        name: "pin1",
      },
      {
        type: "pcb_port",
        pcb_port_id: "pp1",
        source_port_id: "sp1",
        pcb_component_id: "pc1",
        x: 5,
        y: 0.8,
        layers: ["top"],
      },
      {
        type: "pcb_smtpad",
        pcb_smtpad_id: "pad1",
        pcb_component_id: "pc1",
        pcb_port_id: "pp1",
        shape: "rect",
        x: 5,
        y: 0.8,
        width: 1,
        height: 1,
        layer: "top",
      },
      {
        type: "source_net",
        source_net_id: "sn_hv",
        name: "HV",
        member_source_group_ids: [],
        min_trace_clearance: 0.25,
      } as SourceNetWithClearance,
      {
        type: "source_trace",
        source_trace_id: "st_hv",
        connected_source_port_ids: ["sp1"],
        connected_source_net_ids: ["sn_hv"],
      },
      {
        type: "source_trace",
        source_trace_id: "st_plain",
        connected_source_port_ids: [],
        connected_source_net_ids: [],
      },
      {
        type: "pcb_trace",
        pcb_trace_id: "pt_plain",
        source_trace_id: "st_plain",
        route: [
          { route_type: "wire", x: 0, y: 0, width: 0.2, layer: "top" },
          { route_type: "wire", x: 10, y: 0, width: 0.2, layer: "top" },
        ],
      },
    ]

    const padErrors = checkPadTraceClearance(circuitPadHv)
    expect(padErrors).toHaveLength(1)
    expect(padErrors[0]?.minimum_clearance).toBeCloseTo(0.25, 6)
    expect(padErrors[0]?.actual_clearance).toBeCloseTo(0.2, 4)
    expect(padErrors[0]?.message).toContain("R1.pin1")
    expect(padErrors[0]?.message).not.toContain("pad1")
    expect(padErrors[0]?.message).not.toContain("pt_plain")

    // Case B: HV trace (0.25mm) next to a plain plated hole (outer_diameter = 1.0), gap = 0.20mm
    const circuitTraceHv: AnyCircuitElement[] = [
      makeBoard(2),
      {
        type: "source_component",
        source_component_id: "sc2",
        name: "J1",
        ftype: "simple_pin_header",
        pin_count: 1,
        gender: "male",
      },
      {
        type: "source_port",
        source_port_id: "sp2",
        source_component_id: "sc2",
        name: "pin1",
      },
      {
        type: "pcb_port",
        pcb_port_id: "pp2",
        source_port_id: "sp2",
        x: 5,
        y: 0.8,
        layers: ["top", "bottom"],
      },
      {
        type: "pcb_plated_hole",
        pcb_plated_hole_id: "ph1",
        pcb_port_id: "pp2",
        shape: "circle",
        x: 5,
        y: 0.8,
        hole_diameter: 0.5,
        outer_diameter: 1,
        layers: ["top", "bottom"],
      },
      {
        type: "source_net",
        source_net_id: "sn_hv",
        name: "HV",
        member_source_group_ids: [],
        min_trace_clearance: 0.25,
      } as SourceNetWithClearance,
      {
        type: "source_trace",
        source_trace_id: "st_hv",
        connected_source_port_ids: [],
        connected_source_net_ids: ["sn_hv"],
      },
      {
        type: "pcb_trace",
        pcb_trace_id: "pt_hv",
        source_trace_id: "st_hv",
        route: [
          { route_type: "wire", x: 0, y: 0, width: 0.2, layer: "bottom" },
          { route_type: "wire", x: 10, y: 0, width: 0.2, layer: "bottom" },
        ],
      },
    ]

    const platedErrors = checkPadTraceClearance(circuitTraceHv)
    expect(platedErrors).toHaveLength(1)
    expect(platedErrors[0]?.minimum_clearance).toBeCloseTo(0.25, 6)
    expect(platedErrors[0]?.actual_clearance).toBeCloseTo(0.2, 4)
    expect(platedErrors[0]?.message).toContain("J1.pin1")
    expect(platedErrors[0]?.message).not.toContain("ph1")
    expect(platedErrors[0]?.message).not.toContain("pt_hv")
  })

  test("trace-via applies clearance symmetrically across spanned inner layers and respects blind via spans", () => {
    const makeViaCircuit = ({
      viaFrom,
      viaTo,
      traceLayer,
      hvOnTrace = false,
      numLayers = 4,
    }: {
      viaFrom: "top" | "inner1"
      viaTo: "bottom" | "inner1"
      traceLayer: "inner1" | "bottom"
      hvOnTrace?: boolean
      numLayers?: number
    }): AnyCircuitElement[] => [
      makeBoard(numLayers),
      {
        type: "source_net",
        source_net_id: "sn_hv",
        name: "HV",
        member_source_group_ids: [],
        min_trace_clearance: 0.25,
      } as SourceNetWithClearance,
      {
        type: "pcb_via",
        pcb_via_id: "via_1",
        ...(hvOnTrace ? {} : { source_net_id: "sn_hv" }),
        x: 5,
        y: 0.6,
        outer_diameter: 0.6,
        hole_diameter: 0.3,
        layers: [viaFrom, viaTo],
        from_layer: viaFrom,
        to_layer: viaTo,
      } as AnyCircuitElement,
      {
        type: "source_trace",
        source_trace_id: "st_sig",
        connected_source_port_ids: [],
        connected_source_net_ids: hvOnTrace ? ["sn_hv"] : [],
      },
      {
        type: "pcb_trace",
        pcb_trace_id: "pt_sig",
        source_trace_id: "st_sig",
        route: [
          { route_type: "wire", x: 0, y: 0, width: 0.2, layer: traceLayer },
          { route_type: "wire", x: 10, y: 0, width: 0.2, layer: traceLayer },
        ],
      },
    ]

    // Through-hole via (top..bottom) on HV net spans inner1 on a 4-layer board.
    const spannedViaHv = checkViaTraceClearance(
      makeViaCircuit({
        viaFrom: "top",
        viaTo: "bottom",
        traceLayer: "inner1",
      }),
    )
    expect(spannedViaHv).toHaveLength(1)
    expect(spannedViaHv[0]?.minimum_clearance).toBeCloseTo(0.25, 6)
    expect(spannedViaHv[0]?.actual_clearance).toBeCloseTo(0.2, 4)
    expect(spannedViaHv[0]?.message).not.toContain("via_1")
    expect(spannedViaHv[0]?.message).not.toContain("pt_sig")

    // Reverse symmetry: trace carries HV net, via is plain, board omits num_layers.
    const spannedTraceHv = checkViaTraceClearance(
      makeViaCircuit({
        viaFrom: "top",
        viaTo: "bottom",
        traceLayer: "inner1",
        hvOnTrace: true,
        numLayers: undefined,
      }),
    )
    expect(spannedTraceHv).toHaveLength(1)
    expect(spannedTraceHv[0]?.minimum_clearance).toBeCloseTo(0.25, 6)

    // Blind via top..inner1 does NOT span bottom layer -> 0 errors.
    const blindErrors = checkViaTraceClearance(
      makeViaCircuit({
        viaFrom: "top",
        viaTo: "inner1",
        traceLayer: "bottom",
      }),
    )
    expect(blindErrors).toHaveLength(0)
  })

  test("takes largest min_trace_clearance across multiple source_nets on the same electrical net", async () => {
    const circuit: AnyCircuitElement[] = [
      makeBoard(2),
      {
        type: "source_net",
        source_net_id: "sn_1",
        name: "HV_LOW",
        member_source_group_ids: [],
        min_trace_clearance: 0.15,
      } as SourceNetWithClearance,
      {
        type: "source_net",
        source_net_id: "sn_2",
        name: "HV_HIGH",
        member_source_group_ids: [],
        min_trace_clearance: 0.3,
      } as SourceNetWithClearance,
      {
        type: "source_trace",
        source_trace_id: "st_bridge",
        connected_source_port_ids: [],
        connected_source_net_ids: ["sn_1", "sn_2"],
      },
      {
        type: "source_trace",
        source_trace_id: "st_a",
        connected_source_port_ids: [],
        connected_source_net_ids: ["sn_1"],
      },
      {
        type: "source_trace",
        source_trace_id: "st_b",
        connected_source_port_ids: [],
        connected_source_net_ids: [],
      },
      {
        type: "pcb_trace",
        pcb_trace_id: "pt_a",
        source_trace_id: "st_a",
        route: [
          { route_type: "wire", x: 0, y: 0, width: 0.2, layer: "top" },
          { route_type: "wire", x: 10, y: 0, width: 0.2, layer: "top" },
        ],
      },
      {
        type: "pcb_trace",
        pcb_trace_id: "pt_b",
        source_trace_id: "st_b",
        route: [
          { route_type: "wire", x: 0, y: 0.45, width: 0.2, layer: "top" },
          { route_type: "wire", x: 10, y: 0.45, width: 0.2, layer: "top" },
        ],
      },
    ]

    // Gap = 0.25mm > 0.15mm (sn_1) but < 0.30mm (merged sn_1+sn_2)
    const directErrors = checkEachPcbTraceNonOverlapping(circuit)
    expect(directErrors).toHaveLength(1)

    const routingErrors = await runAllRoutingChecks(circuit)
    expect(
      routingErrors.filter(
        (error) =>
          error.type === "pcb_trace_error" &&
          error.message.includes("too close"),
      ),
    ).toHaveLength(1)
  })

  test("explicit zero, negative/NaN values, keepouts, and pad-pad clearance keep existing rules", () => {
    const circuit: AnyCircuitElement[] = [
      makeBoard(2),
      {
        type: "source_net",
        source_net_id: "sn_zero",
        name: "ZERO",
        member_source_group_ids: [],
        min_trace_clearance: 0,
      } as SourceNetWithClearance,
      {
        type: "source_net",
        source_net_id: "sn_hv",
        name: "HV",
        member_source_group_ids: [],
        min_trace_clearance: 0.4,
      } as SourceNetWithClearance,
      {
        type: "source_net",
        source_net_id: "sn_bad",
        name: "BAD",
        member_source_group_ids: [],
        min_trace_clearance: Number.NaN,
      } as SourceNetWithClearance,
      {
        type: "source_component",
        source_component_id: "sc1",
        name: "R1",
        ftype: "simple_resistor",
        resistance: 1000,
      },
      {
        type: "source_component",
        source_component_id: "sc2",
        name: "R2",
        ftype: "simple_resistor",
        resistance: 1000,
      },
      {
        type: "source_port",
        source_port_id: "sp1",
        source_component_id: "sc1",
        name: "pin1",
      },
      {
        type: "source_port",
        source_port_id: "sp2",
        source_component_id: "sc2",
        name: "pin1",
      },
      {
        type: "pcb_port",
        pcb_port_id: "pp1",
        source_port_id: "sp1",
        x: 0,
        y: 5,
        layers: ["top"],
      },
      {
        type: "pcb_port",
        pcb_port_id: "pp2",
        source_port_id: "sp2",
        x: 1.2,
        y: 5,
        layers: ["top"],
      },
      {
        type: "pcb_smtpad",
        pcb_smtpad_id: "pad1",
        pcb_port_id: "pp1",
        shape: "rect",
        x: 0,
        y: 5,
        width: 1,
        height: 1,
        layer: "top",
      },
      {
        type: "pcb_smtpad",
        pcb_smtpad_id: "pad2",
        pcb_port_id: "pp2",
        shape: "rect",
        x: 1.2,
        y: 5,
        width: 1,
        height: 1,
        layer: "top",
      },
      {
        type: "source_trace",
        source_trace_id: "st_hv",
        connected_source_port_ids: ["sp1"],
        connected_source_net_ids: ["sn_hv"],
      },
      {
        type: "source_trace",
        source_trace_id: "st_zero",
        connected_source_port_ids: [],
        connected_source_net_ids: ["sn_zero"],
      },
      {
        type: "source_trace",
        source_trace_id: "st_bad",
        connected_source_port_ids: [],
        connected_source_net_ids: ["sn_bad"],
      },
      {
        type: "pcb_trace",
        pcb_trace_id: "pt_zero",
        source_trace_id: "st_zero",
        route: [
          { route_type: "wire", x: 0, y: 0, width: 0.2, layer: "top" },
          { route_type: "wire", x: 5, y: 0, width: 0.2, layer: "top" },
        ],
      },
      {
        type: "pcb_trace",
        pcb_trace_id: "pt_bad",
        source_trace_id: "st_bad",
        route: [
          { route_type: "wire", x: 0, y: 0.32, width: 0.2, layer: "top" },
          { route_type: "wire", x: 5, y: 0.32, width: 0.2, layer: "top" },
        ],
      },
      {
        type: "pcb_trace",
        pcb_trace_id: "pt_hv",
        source_trace_id: "st_hv",
        route: [
          { route_type: "wire", x: 0, y: -5, width: 0.2, layer: "top" },
          { route_type: "wire", x: 5, y: -5, width: 0.2, layer: "top" },
        ],
      },
      {
        type: "pcb_keepout",
        pcb_keepout_id: "ko_1",
        shape: "rect",
        center: { x: 2.5, y: -5.8 },
        width: 2,
        height: 1,
        layers: ["top"],
      } as AnyCircuitElement,
    ]

    // pt_zero <-> pt_bad gap = 0.12mm >= 0.10mm board minimum -> 0 errors.
    // pt_hv <-> ko_1 gap = 0.20mm >= 0.10mm board minimum -> keepout NOT inflated to 0.40mm.
    expect(checkEachPcbTraceNonOverlapping(circuit)).toHaveLength(0)
    // pad1 (HV 0.4mm) <-> pad2 gap = 0.20mm >= 0.10mm pad-pad min -> pad-pad NOT affected.
    expect(checkPadPadClearance(circuit)).toHaveLength(0)
  })
})
