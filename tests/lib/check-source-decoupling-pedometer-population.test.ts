import { expect, test } from "bun:test"
import type { CircuitJson } from "circuit-json"
import { checkSourceDecouplingCapacitors } from "../../index"

test("the real pedometer excludes an omitted C6 for both battery pins", async () => {
  const circuit: CircuitJson = await Bun.file(
    new URL(
      "../assets/pedometer-v1.1.3-missing-via.circuit.json",
      import.meta.url,
    ),
  ).json()
  const capacitor = circuit.find(
    (component) =>
      component.type === "source_component" && component.name === "C6",
  )
  if (capacitor?.type !== "source_component")
    throw new Error("Pedometer C6 is missing")
  expect(checkSourceDecouplingCapacitors(circuit)).toEqual([])
  capacitor.do_not_place = true
  expect(
    checkSourceDecouplingCapacitors(circuit).map((warning) => warning.message),
  ).toEqual([
    expect.stringContaining("U2.BAT_A should have a populated"),
    expect.stringContaining("U2.BAT_B should have a populated"),
  ])
  capacitor.do_not_place = false
  expect(checkSourceDecouplingCapacitors(circuit)).toEqual([])
  const pcbCapacitor = circuit.find(
    (component) =>
      component.type === "pcb_component" &&
      component.source_component_id === capacitor.source_component_id,
  )
  if (pcbCapacitor?.type !== "pcb_component")
    throw new Error("Pedometer C6 PCB population is missing")
  pcbCapacitor.do_not_place = true
  expect(checkSourceDecouplingCapacitors(circuit)).toHaveLength(2)
  pcbCapacitor.do_not_place = false
  expect(checkSourceDecouplingCapacitors(circuit)).toEqual([])
})
