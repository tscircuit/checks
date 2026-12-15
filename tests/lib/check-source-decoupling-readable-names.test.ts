import { expect, test } from "bun:test"
import { checkSourceDecouplingCapacitors } from "../../index"
import { decouplingCapacitorFixture } from "../fixtures/decoupling-capacitor"

test("decoupling warnings do not expose generated IDs in names", () => {
  const circuit = decouplingCapacitorFixture().map((element) =>
    element.type === "source_component"
      ? { ...element, name: "source_component_generated" }
      : element.type === "source_port"
        ? { ...element, name: "source_port_generated" }
        : element,
  )
  const [warning] = checkSourceDecouplingCapacitors(circuit)
  expect(warning?.message).toContain("unnamed component.unnamed pin")
  expect(warning?.message).not.toContain("source_")
})
