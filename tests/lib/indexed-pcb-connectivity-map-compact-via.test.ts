import { expect, test } from "bun:test"
import { cju } from "@tscircuit/circuit-json-util"
import type { PcbTrace } from "circuit-json"
import { createIndexedPcbConnectivityMap } from "../../lib/util/create-indexed-pcb-connectivity-map"
import { renderCompactViaContinuity } from "../fixtures/compact-via-continuity"

test("createIndexedPcbConnectivityMap indexes planar wire-to-via and via-to-wire segments on compact routes", async () => {
  const compact = await renderCompactViaContinuity()
  const [trunk] = cju(compact).pcb_trace.list()
  expect(trunk).toBeDefined()
  if (!trunk) return

  const topBranch: PcbTrace = {
    type: "pcb_trace",
    pcb_trace_id: "pcb_trace_top_branch",
    route: [
      { route_type: "wire", x: -1, y: -0.5, width: 0.2, layer: "top" },
      { route_type: "wire", x: 0, y: -0.5, width: 0.2, layer: "top" },
    ],
  }
  const bottomBranch: PcbTrace = {
    type: "pcb_trace",
    pcb_trace_id: "pcb_trace_bottom_branch",
    route: [
      { route_type: "wire", x: 1, y: 0, width: 0.2, layer: "bottom" },
      { route_type: "wire", x: 1, y: 1, width: 0.2, layer: "bottom" },
    ],
  }

  const map = createIndexedPcbConnectivityMap([
    ...compact,
    topBranch,
    bottomBranch,
  ])
  expect(
    map.areTracesConnected(trunk.pcb_trace_id, "pcb_trace_top_branch"),
  ).toBe(true)
  expect(
    map.areTracesConnected(trunk.pcb_trace_id, "pcb_trace_bottom_branch"),
  ).toBe(true)
})
