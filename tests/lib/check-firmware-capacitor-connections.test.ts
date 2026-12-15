import { expect, test } from "bun:test"
import { checkFirmwareCompatibility } from "../../index"
import {
  addReferenceCapacitor,
  firmwareCompatibilityFixture,
} from "../fixtures/firmware-compatibility"

test("reference capacitors must be populated and span the reference and return nets", () => {
  for (const fault of ["dnp", "wrong_return", "shorted", "small", "large"]) {
    const circuitJson = firmwareCompatibilityFixture()
    addReferenceCapacitor(circuitJson)
    for (const elm of circuitJson) {
      if (elm.type === "source_component" && elm.ftype === "simple_capacitor") {
        if (fault === "dnp") elm.do_not_place = true
        if (fault === "small") elm.capacitance = 0.1e-6
        if (fault === "large") elm.capacitance = 10e-6
      }
      if (
        elm.type === "source_trace" &&
        elm.source_trace_id === "source_trace_cap_negative"
      ) {
        if (fault === "wrong_return")
          elm.connected_source_port_ids = [
            "source_port_vdd",
            "source_port_cap_negative",
          ]
        if (fault === "shorted")
          elm.connected_source_port_ids = [
            "source_port_vref",
            "source_port_cap_negative",
          ]
      }
    }
    expect(
      checkFirmwareCompatibility(circuitJson).map((warning) => warning.rule),
    ).toEqual([
      fault === "small" || fault === "large"
        ? "decoupling_capacitance_out_of_range"
        : "required_capacitor_missing",
    ])
  }
})
