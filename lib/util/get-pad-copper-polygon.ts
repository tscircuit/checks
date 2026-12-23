import {
  getPlatedHolePolygon,
  getSmtPadPolygon,
} from "@tscircuit/circuit-json-util"
import type { AnyCircuitElement } from "circuit-json"
import { createCopperPolygonContactTester } from "../copper-pour-connectivity/create-copper-polygon-contact-tester"
import type { PcbPad } from "./route-point-touches-pad"

// The connectivity graph and individual wire contacts use the same precision.
export function createCopperContactContext(circuitJson: AnyCircuitElement[]) {
  const scale = 1e6
  const tolerance = 1e-7 * scale
  const components = new Map(
    circuitJson
      .filter((e) => e.type === "pcb_component")
      .map((e) => [e.pcb_component_id, e]),
  )
  return {
    scale,
    tolerance,
    components,
    touches: createCopperPolygonContactTester(tolerance),
  }
}

export function getPadCopperPolygon(
  pad: PcbPad,
  { components }: ReturnType<typeof createCopperContactContext>,
) {
  if (pad.type === "pcb_smtpad") return getSmtPadPolygon(pad)
  // Centered offsets can be omitted or explicitly undefined in memory.
  const platedHole = {
    ...pad,
    hole_offset_x: "hole_offset_x" in pad ? (pad.hole_offset_x ?? 0) : 0,
    hole_offset_y: "hole_offset_y" in pad ? (pad.hole_offset_y ?? 0) : 0,
  }
  return getPlatedHolePolygon(
    platedHole,
    pad.pcb_component_id ? components.get(pad.pcb_component_id)?.rotation : 0,
  )
}
