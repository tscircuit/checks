import { expect, test } from "bun:test"
import { Circuit } from "@tscircuit/core"
import { convertCircuitJsonToPcbSvg } from "circuit-to-svg"
import { checkDanglingTraces } from "lib/check-dangling-traces/check-dangling-traces"
import { checkTracesAreContiguous } from "lib/check-traces-are-contiguous/check-traces-are-contiguous"
import { runAllRoutingChecks } from "lib/run-all-checks"
import { DisconnectedPcbNet } from "../fixtures/disconnected-pcb-net"

test("two disconnected net islands have contiguous traces and no dangling ends", async () => {
  const circuit = new Circuit()
  circuit.add(<DisconnectedPcbNet />)
  await circuit.renderUntilSettled()
  const circuitJson = circuit.getCircuitJson()

  expect(checkTracesAreContiguous(circuitJson)).toEqual([])
  expect(checkDanglingTraces(circuitJson)).toEqual([])

  const errors = await runAllRoutingChecks(circuitJson)
  const status = errors.length ? "DETECTED" : "FAILING"
  const svg = convertCircuitJsonToPcbSvg([...circuitJson, ...errors], {
    shouldDrawErrors: true,
    showErrorsInTextOverlay: true,
  }).replace(
    "</svg>",
    `<text x="50%" y="24" text-anchor="middle" fill="#fbbf24" font-family="sans-serif" font-size="16">Disconnected GND net · ${status}</text></svg>`,
  )
  expect(svg).toMatchSvgSnapshot(import.meta.path)
})

test("aggregate routing detects disconnected copper within one named net", async () => {
  const circuit = new Circuit()
  circuit.add(<DisconnectedPcbNet />)
  await circuit.renderUntilSettled()
  const circuitJson = circuit.getCircuitJson()
  const errors = await runAllRoutingChecks(circuitJson)

  expect(errors).toEqual([
    expect.objectContaining({
      error_type: "pcb_port_not_connected_error",
      pcb_port_ids: ["pcb_port_0", "pcb_port_1", "pcb_port_2", "pcb_port_3"],
      message:
        "Net [GND] has disconnected PCB copper: A.pin1, B.pin1 | C.pin1, D.pin1.",
    }),
  ])
})

test("a named net can reach terminals through intermediate source traces", async () => {
  const circuit = new Circuit()
  circuit.add(<DisconnectedPcbNet />)
  await circuit.renderUntilSettled()
  const elements = circuit
    .getCircuitJson()
    .filter(
      (e) =>
        e.type !== "source_trace" ||
        !["source_trace_1", "source_trace_2", "source_trace_3"].includes(
          e.source_trace_id,
        ),
    )
  // Only A names GND. Logical A-B, B-C and C-D still require one island.
  elements.push({
    type: "source_trace",
    source_trace_id: "source_trace_bridge",
    connected_source_port_ids: ["source_port_1", "source_port_2"],
    connected_source_net_ids: [],
  })
  const errors = await runAllRoutingChecks(elements)
  expect(errors.map((e) => e.message)).toContain(
    "Net [GND] has disconnected PCB copper: A.pin1, B.pin1 | C.pin1, D.pin1.",
  )
})
