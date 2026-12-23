import { expect, test } from "bun:test"
import type { AnyCircuitElement } from "circuit-json"
import { checkThroughPadLayerChanges } from "lib/check-through-pad-layer-changes"
import { runAllRoutingChecks } from "lib/run-all-checks"
import {
  createPad,
  createThroughPadTrace,
} from "../fixtures/through-pad-layer-change"

test("reports a layer change through a pad that has no plated barrel", async () => {
  const unnamedTrace: AnyCircuitElement[] = [
    createPad("top"),
    createThroughPadTrace(),
  ]
  const [unnamedError] = checkThroughPadLayerChanges(unnamedTrace)
  expect(unnamedError!.message).toBe(
    "Trace [unnamed trace] changes from top to inner2 at (0.000mm, 0.000mm) without a via or plated hole that connects both layers.",
  )

  const namedTrace: AnyCircuitElement[] = [
    {
      type: "source_trace",
      source_trace_id: "source_trace_gnd",
      display_name: "U1.VSS to GND",
      connected_source_port_ids: [],
      connected_source_net_ids: [],
    },
    ...unnamedTrace,
  ]
  const errors = checkThroughPadLayerChanges(namedTrace)
  expect(errors).toHaveLength(1)
  expect(errors[0]).toMatchObject({
    type: "pcb_trace_error",
    pcb_trace_id: "pcb_trace_gnd",
    center: { x: 0, y: 0 },
    message:
      "Trace [U1.VSS to GND] changes from top to inner2 at (0.000mm, 0.000mm) without a via or plated hole that connects both layers.",
  })
  expect(await runAllRoutingChecks(namedTrace)).toEqual(
    expect.arrayContaining(errors),
  )
})
