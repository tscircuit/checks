import { expect, test } from "bun:test"
import { checkFirmwareCompatibility } from "../../index"
import {
  addReferenceCapacitor,
  firmwareCompatibilityFixture,
} from "../fixtures/firmware-compatibility"

test("standby cannot silently remove its controller supply; deliberate shutdown is explicit", () => {
  const circuitJson = firmwareCompatibilityFixture()
  addReferenceCapacitor(circuitJson)
  circuitJson.push({
    type: "source_trace",
    source_trace_id: "source_trace_mcu_power",
    connected_source_port_ids: ["source_port_supply", "source_port_vdd"],
    connected_source_net_ids: [],
  })
  expect(
    checkFirmwareCompatibility(circuitJson).map((warning) => warning.rule),
  ).toEqual(["controller_power_removed"])
  for (const elm of circuitJson)
    if (elm.type === "source_port" && elm.name === "EN")
      elm.firmware_control_mode = "firmware_shutdown"
  expect(checkFirmwareCompatibility(circuitJson)).toEqual([])
})
