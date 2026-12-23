import {
  getPlatedHolePolygon,
  getSmtPadPolygon,
} from "@tscircuit/circuit-json-util"
import type { PcbPlatedHole, PcbSmtPad } from "circuit-json"

export function getPadCopperPolygon(
  pad: PcbPlatedHole | PcbSmtPad,
  ccwRotationDegrees = 0,
) {
  if (pad.type === "pcb_smtpad") return getSmtPadPolygon(pad)
  // Centered offsets can be omitted or explicitly undefined in memory.
  const platedHole = {
    ...pad,
    hole_offset_x: "hole_offset_x" in pad ? (pad.hole_offset_x ?? 0) : 0,
    hole_offset_y: "hole_offset_y" in pad ? (pad.hole_offset_y ?? 0) : 0,
  }
  return getPlatedHolePolygon(platedHole, ccwRotationDegrees)
}
