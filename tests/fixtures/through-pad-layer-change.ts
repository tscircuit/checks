import type { LayerRef, PcbSmtPad, PcbTrace, PcbVia } from "circuit-json"

/** A trace that reaches the origin on top and leaves it on `endLayer`. */
export const createThroughPadTrace = (
  endLayer: LayerRef = "inner2",
): PcbTrace => ({
  type: "pcb_trace",
  pcb_trace_id: "pcb_trace_gnd",
  source_trace_id: "source_trace_gnd",
  route: [
    { route_type: "wire", x: -2, y: 0, width: 0.1, layer: "top" },
    { route_type: "wire", x: 0, y: 0, width: 0.1, layer: "top" },
    {
      route_type: "through_pad",
      start: { x: 0, y: 0 },
      end: { x: 0, y: 0 },
      start_layer: "top",
      end_layer: endLayer,
      width: 0.1,
    },
    { route_type: "wire", x: 0, y: 0, width: 0.1, layer: endLayer },
    { route_type: "wire", x: 2, y: 0, width: 0.1, layer: endLayer },
  ],
})

export const createVia = (via: Partial<PcbVia> = {}): PcbVia => ({
  type: "pcb_via",
  pcb_via_id: "pcb_via_gnd",
  x: 0,
  y: 0,
  hole_diameter: 0.15,
  outer_diameter: 0.35,
  layers: ["top", "inner1", "inner2", "bottom"],
  ...via,
})

/** Covers the origin and reaches x = 0.9 mm. */
export const createPad = (layer: "top" | "bottom"): PcbSmtPad => ({
  type: "pcb_smtpad",
  pcb_smtpad_id: `pcb_smtpad_${layer}`,
  shape: "rect",
  x: 0.4,
  y: 0,
  width: 1,
  height: 0.4,
  layer,
})
