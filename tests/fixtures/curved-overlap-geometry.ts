import type { PcbHole, PcbPlatedHole, PcbSmtPad } from "circuit-json"

export const fiducial = {
  type: "pcb_smtpad",
  pcb_smtpad_id: "fiducial",
  shape: "circle",
  x: 11.938,
  y: -11.938,
  radius: 0.35,
  layer: "top",
} satisfies PcbSmtPad
export const mountingHole = {
  type: "pcb_hole",
  pcb_hole_id: "mounting_hole",
  hole_shape: "circle",
  x: 10.16,
  y: -10.16,
  hole_diameter: 3.2,
} satisfies PcbHole
export const shimFiducial = {
  ...fiducial,
  x: 0,
  y: 6.3754,
  radius: 0.3175,
} satisfies PcbSmtPad
export const headerSlot = {
  type: "pcb_plated_hole",
  pcb_plated_hole_id: "header_slot",
  shape: "pill",
  x: -1.2573,
  y: 5.5296,
  outer_width: 2.286,
  outer_height: 1.27,
  hole_width: 2.032,
  hole_height: 1.016,
  ccw_rotation: 0,
  layers: ["top", "bottom"],
} satisfies PcbPlatedHole
