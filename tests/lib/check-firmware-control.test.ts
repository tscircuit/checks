import { expect, test } from "bun:test"
import { checkFirmwareCompatibility } from "../../index"
import {
  addReferenceCapacitor,
  firmwareCompatibilityFixture,
} from "../fixtures/firmware-compatibility"

test("converter enable requires an explicit control mode and an output-capable GPIO", () => {
  for (const fault of [
    "unspecified",
    "unwired",
    "input_only",
    "input_with_bidirectional_capability",
    "fixed_supply",
    "wrong_supply_pin",
  ]) {
    const circuitJson = firmwareCompatibilityFixture()
    addReferenceCapacitor(circuitJson)
    for (const elm of circuitJson) {
      if (elm.type === "source_port" && elm.name === "EN") {
        if (fault === "unspecified") delete elm.firmware_control_mode
        if (fault === "wrong_supply_pin")
          elm.controlled_power_pins = ["MISSING"]
      }
      if (
        elm.type === "source_port" &&
        elm.name === "PA0" &&
        (fault === "input_only" ||
          fault === "input_with_bidirectional_capability")
      ) {
        elm.is_output = false
        elm.is_input = true
        if (fault === "input_with_bidirectional_capability")
          elm.is_bidirectional = true
      }
      if (
        elm.type === "source_trace" &&
        elm.source_trace_id === "source_trace_control"
      ) {
        if (fault === "unwired")
          elm.connected_source_port_ids = ["source_port_enable"]
        if (fault === "fixed_supply")
          elm.connected_source_port_ids.push("source_port_supply")
      }
    }
    expect(
      checkFirmwareCompatibility(circuitJson).map((warning) => warning.rule),
    ).toEqual([
      fault === "unspecified"
        ? "control_mode_unspecified"
        : fault === "wrong_supply_pin"
          ? "configuration_incomplete"
          : "control_connection_invalid",
    ])
  }
})
