import type {
  PcbComponent,
  PcbHole,
  PcbPlatedHole,
  AnySourceComponent,
} from "circuit-json"

export const polygonPadFixture = () => {
  const source: AnySourceComponent = {
    type: "source_component",
    source_component_id: "connector_source",
    name: "J1",
    ftype: "simple_chip",
  }
  const component: PcbComponent = {
    type: "pcb_component",
    pcb_component_id: "connector_component",
    source_component_id: source.source_component_id,
    center: { x: 3, y: 4 },
    width: 4,
    height: 0.4,
    rotation: 90,
    layer: "top",
    obstructs_within_bounds: true,
  }
  const pad: PcbPlatedHole = {
    type: "pcb_plated_hole",
    pcb_plated_hole_id: "polygon_pad",
    pcb_component_id: component.pcb_component_id,
    shape: "hole_with_polygon_pad",
    hole_shape: "circle",
    hole_diameter: 0.1,
    hole_offset_x: 0,
    hole_offset_y: 0,
    x: 3,
    y: 4,
    layers: ["top", "bottom"],
    pad_outline: [
      { x: -2, y: -0.2 },
      { x: 2, y: -0.2 },
      { x: 2, y: 0.2 },
      { x: -2, y: 0.2 },
    ],
  }
  const hole: PcbHole = {
    type: "pcb_hole",
    pcb_hole_id: "mechanical_hole",
    hole_shape: "circle",
    hole_diameter: 0.2,
    x: 3,
    y: 5,
  }
  return { source, component, pad, hole }
}
