import { expect, test } from "bun:test"
import { checkPcbRoutingConstraints } from "../../lib/check-pcb-routing-constraints"
import { ddrScenario } from "../fixtures/ddr-routing-constraint-visual"

test("reports minimum 0.200 mm centerline spacing across all violating segments independent of element order", () => {
  const forwardScenario = ddrScenario("pcb_trace_spacing")
  const reversedScenario = ddrScenario("pcb_trace_spacing")
  reversedScenario.changed.circuit.reverse()
  for (const trace of reversedScenario.changed.traces) {
    trace.route.reverse()
    for (const pt of trace.route) {
      if (pt.route_type === "via") {
        const prevFrom = pt.from_layer
        pt.from_layer = pt.to_layer
        pt.to_layer = prevFrom
      }
    }
  }

  const forwardErrors = checkPcbRoutingConstraints(
    forwardScenario.changed.circuit,
  ).filter(
    (e) =>
      e.type === "pcb_bus_routing_constraint_error" &&
      e.source_trace_ids.includes("signal_0"),
  )
  const reversedErrors = checkPcbRoutingConstraints(
    reversedScenario.changed.circuit,
  ).filter(
    (e) =>
      e.type === "pcb_bus_routing_constraint_error" &&
      e.source_trace_ids.includes("signal_0"),
  )

  expect(forwardErrors).toHaveLength(1)
  expect(reversedErrors).toHaveLength(1)

  const fwd = forwardErrors[0]
  const rev = reversedErrors[0]
  if (
    !fwd ||
    !rev ||
    fwd.type !== "pcb_bus_routing_constraint_error" ||
    rev.type !== "pcb_bus_routing_constraint_error" ||
    !("actual_centerline_spacing" in fwd) ||
    !("actual_centerline_spacing" in rev)
  ) {
    throw new Error("Expected spacing violation on signal_0")
  }

  expect(fwd.actual_centerline_spacing).toBeCloseTo(0.2, 6)
  expect(rev.actual_centerline_spacing).toBeCloseTo(0.2, 6)
  expect(fwd.other_pcb_trace_id).toBe("copper_1")
  expect(rev.other_pcb_trace_id).toBe("copper_1")
})
