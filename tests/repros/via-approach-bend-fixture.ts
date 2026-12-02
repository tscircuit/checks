import type { AnyCircuitElement, PcbTraceRoutePoint } from "circuit-json"

/** Board-world mm, +X right, +Y up. */
function wire(x: number, y: number, layer: string): PcbTraceRoutePoint {
  return {
    route_type: "wire",
    x,
    y,
    width: 0.0889,
    layer,
  } as PcbTraceRoutePoint
}

/**
 * The end of a DDR CK_N clock trunk as tscircuit/core routes it on a
 * six-layer board: the lane comes down on inner3, turns 90 degrees on a
 * 0.1 mm arc and runs 0.074 mm into its own through via, then leaves on top.
 */
export function ddrClockViaApproach(): AnyCircuitElement[] {
  return [
    {
      type: "pcb_board",
      pcb_board_id: "board",
      center: { x: 0, y: 0 },
      width: 40,
      height: 30,
      num_layers: 6,
      thickness: 1.6,
      material: "fr4",
    },
    {
      type: "source_bus",
      source_bus_id: "ck_pair",
      source_trace_ids: ["ck_n_trunk"],
      max_length_skew: 0.1,
    },
    {
      type: "source_trace",
      source_trace_id: "ck_n_trunk",
      name: "CK_N_TRUNK",
      connected_source_port_ids: [],
      connected_source_net_ids: [],
    },
    {
      type: "pcb_trace",
      pcb_trace_id: "ck_n_trunk_copper",
      source_trace_id: "ck_n_trunk",
      route: [
        wire(12.74494787525707, 2.541750451412708, "inner3"),
        wire(12.749245199902417, 2.533495367575206, "inner3"),
        wire(12.752806693966786, 2.5248971603026904, "inner3"),
        wire(12.755605252329865, 2.5160212671442452, "inner3"),
        wire(12.757619576272688, 2.506935239006216, "inner3"),
        wire(12.758834335573773, 2.497708226049028, "inner3"),
        wire(12.759240285181345, 2.488410451412708, "inner3"),
        wire(12.759240285181345, 2.2566799999999994, "inner3"),
        wire(12.759646234788919, 2.2473822253636793, "inner3"),
        wire(12.760860994090004, 2.2381552124064914, "inner3"),
        wire(12.762875318032828, 2.2290691842684627, "inner3"),
        wire(12.765673876395905, 2.220193291110017, "inner3"),
        wire(12.769235370460276, 2.211595083837502, "inner3"),
        wire(12.773532695105622, 2.2033399999999994, "inner3"),
        wire(12.778533145096596, 2.19549086577007, "inner3"),
        wire(12.784198663989415, 2.1881074177986393, "inner3"),
        wire(12.790486133764364, 2.1812458485830186, "inner3"),
        wire(12.797347702979986, 2.174958378808067, "inner3"),
        wire(12.804731150951417, 2.1692928599152497, "inner3"),
        wire(12.812580285181346, 2.1642924099242755, "inner3"),
        wire(12.820835369018848, 2.1599950852789296, "inner3"),
        wire(12.829433576291365, 2.156433591214559, "inner3"),
        wire(12.83830946944981, 2.1536350328514815, "inner3"),
        wire(12.847395497587838, 2.151620708908657, "inner3"),
        wire(12.856622510545026, 2.1504059496075723, "inner3"),
        wire(12.865920285181346, 2.1499999999999995, "inner3"),
        wire(12.94, 2.1499999999999995, "inner3"),
        {
          route_type: "via",
          x: 12.94,
          y: 2.1499999999999995,
          from_layer: "inner3",
          to_layer: "top",
        },
        wire(12.94, 2.1499999999999995, "top"),
        wire(13.339999999999998, 1.7499999999999831, "top"),
      ],
    },
    {
      type: "pcb_via",
      pcb_via_id: "ck_n_via",
      pcb_trace_id: "ck_n_trunk_copper",
      x: 12.94,
      y: 2.1499999999999995,
      outer_diameter: 0.28,
      hole_diameter: 0.15,
      layers: ["top", "inner1", "inner2", "inner3", "inner4", "bottom"],
    },
  ] as AnyCircuitElement[]
}
