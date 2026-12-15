import { expect, test } from "bun:test"
import { checkFirmwareCompatibility } from "../../index"
import {
  addReferenceCapacitor,
  firmwareCompatibilityFixture,
} from "../fixtures/firmware-compatibility"

test("firmware rules follow transitive nets and internal aliases without crossing unconnected nets", () => {
  const circuitJson = firmwareCompatibilityFixture()
  addReferenceCapacitor(circuitJson)
  circuitJson.push(
    {
      type: "source_port",
      source_port_id: "source_port_vref_alias",
      source_component_id: "source_component_mcu",
      name: "VREF_ALIAS",
    },
    {
      type: "source_component_internal_connection",
      source_component_internal_connection_id:
        "source_component_internal_connection_vref",
      source_component_id: "source_component_mcu",
      source_port_ids: ["source_port_vref", "source_port_vref_alias"],
    },
    {
      type: "source_net",
      source_net_id: "source_net_reference",
      name: "REFERENCE",
      member_source_group_ids: [],
    },
    {
      type: "source_trace",
      source_trace_id: "source_trace_reference_branch",
      connected_source_port_ids: ["source_port_vref_alias"],
      connected_source_net_ids: ["source_net_reference"],
    },
  )
  for (const elm of circuitJson)
    if (
      elm.type === "source_trace" &&
      elm.source_trace_id === "source_trace_cap_positive"
    ) {
      elm.connected_source_port_ids = ["source_port_cap_positive"]
      elm.connected_source_net_ids = ["source_net_reference"]
    }
  expect(checkFirmwareCompatibility(circuitJson)).toEqual([])
  circuitJson.pop()
  expect(
    checkFirmwareCompatibility(circuitJson).map((warning) => warning.rule),
  ).toEqual(["required_capacitor_missing"])
})
