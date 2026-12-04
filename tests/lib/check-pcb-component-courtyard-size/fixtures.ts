import { pcb_component, pcb_courtyard_rect } from "circuit-json"

// SMAJ16A maximum molded body: 4.50 x 3.00 mm. Old NEMA8 lands are only
// 1.620012 mm high, and the old courtyard was 1.7202 mm high.
export const bodyOutline = [
  { x: -2.25, y: -1.5 },
  { x: 2.25, y: -1.5 },
  { x: 2.25, y: 1.5 },
  { x: -2.25, y: 1.5 },
]
export const component = pcb_component.parse({
  type: "pcb_component",
  pcb_component_id: "pcb_component_1",
  source_component_id: "source_component_1",
  center: { x: 0, y: 0 },
  layer: "bottom",
  rotation: 0,
  width: 6.3847,
  height: 1.620012,
  body_outline: bodyOutline,
})
export const courtyard = pcb_courtyard_rect.parse({
  type: "pcb_courtyard_rect",
  pcb_courtyard_rect_id: "pcb_courtyard_rect_1",
  pcb_component_id: component.pcb_component_id,
  center: { x: 0, y: 0 },
  layer: "bottom",
  width: 6.4848,
  height: 1.7202,
})
export const source = {
  type: "source_component" as const,
  source_component_id: component.source_component_id,
  ftype: "simple_chip" as const,
  name: "D_VM_TVS",
}
