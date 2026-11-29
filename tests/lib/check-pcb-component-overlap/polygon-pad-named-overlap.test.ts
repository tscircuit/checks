import { expect, test } from "bun:test"
import type { PcbPort, SourcePort } from "circuit-json"
import { checkPcbComponentOverlap } from "lib/check-pcb-components-overlap/checkPcbComponentOverlap"
import { polygonPadFixture } from "../../fixtures/polygon-pad-overlap"

test("rotated polygon overlap diagnostics use component and pin names", () => {
  const { source, component, pad, hole } = polygonPadFixture()
  const sourcePort: SourcePort = {
    type: "source_port",
    source_port_id: "connector_signal",
    source_component_id: source.source_component_id,
    name: "SIG",
    pin_number: 1,
  }
  const pcbPort: PcbPort = {
    type: "pcb_port",
    pcb_port_id: "connector_pcb_port",
    pcb_component_id: component.pcb_component_id,
    source_port_id: sourcePort.source_port_id,
    x: 3,
    y: 4,
    layers: ["top", "bottom"],
  }
  const errors = checkPcbComponentOverlap([
    source,
    component,
    sourcePort,
    pcbPort,
    { ...pad, pcb_port_id: pcbPort.pcb_port_id },
    hole,
  ])
  expect(errors).toHaveLength(1)
  expect(errors[0].message).toContain("J1.SIG")
  expect(errors[0].message).not.toContain(sourcePort.source_port_id)
  expect(errors[0].message).not.toContain(pcbPort.pcb_port_id)
})
