import { expect, test } from "bun:test"
import { checkSourceDecouplingCapacitors } from "../../index"
import {
  decouplingCapacitorFixture,
  addDecouplingCapacitor,
} from "../fixtures/decoupling-capacitor"

test("source and legacy PCB population flags exclude inactive capacitors and requirements", () => {
  const circuit = decouplingCapacitorFixture()
  addDecouplingCapacitor(circuit)
  const sourceDnp = circuit.map((element) =>
    element.type === "source_component" &&
    element.source_component_id === "capacitor"
      ? { ...element, do_not_place: true }
      : element,
  )
  expect(checkSourceDecouplingCapacitors(sourceDnp)).toHaveLength(1)
  const legacyDnp = [
    ...circuit,
    {
      type: "pcb_component" as const,
      pcb_component_id: "legacy",
      source_component_id: "capacitor",
      center: { x: 0, y: 0 },
      width: 1,
      height: 1,
      layer: "top" as const,
      rotation: 0,
      obstructs_within_bounds: true,
      do_not_place: true,
    },
  ]
  expect(checkSourceDecouplingCapacitors(legacyDnp)).toHaveLength(1)
  const inactiveChip = sourceDnp.map((element) =>
    element.type === "source_component" &&
    element.source_component_id === "chip"
      ? { ...element, do_not_place: true }
      : element,
  )
  expect(checkSourceDecouplingCapacitors(inactiveChip)).toEqual([])
})
