import { expect, test } from "bun:test"
import { checkFirmwareCompatibility } from "../../index"
import {
  addReferenceCapacitor,
  firmwareCompatibilityFixture,
} from "../fixtures/firmware-compatibility"

test("intentional fixed levels are valid only when the actual net has the selected level", () => {
  for (const mode of ["fixed_high", "fixed_low"] as const) {
    const circuitJson = firmwareCompatibilityFixture()
    addReferenceCapacitor(circuitJson)
    for (const elm of circuitJson) {
      if (elm.type === "source_port" && elm.name === "EN")
        elm.firmware_control_mode = mode
      if (
        elm.type === "source_trace" &&
        elm.source_trace_id === "source_trace_control"
      )
        elm.connected_source_port_ids = [
          "source_port_enable",
          mode === "fixed_high" ? "source_port_supply" : "source_port_ground",
        ]
    }
    expect(checkFirmwareCompatibility(circuitJson)).toEqual([])
  }
})
