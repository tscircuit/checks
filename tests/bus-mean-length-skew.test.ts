import { expect, test } from "bun:test"
import type { AnyCircuitElement, SourceBus, PcbTrace } from "circuit-json"
import { checkPcbBusLengthSkew } from "../lib/check-pcb-bus-length-skew"
import { getBusLengthSkew } from "../lib/util/get-bus-length-skew"

test("measures mean skew only after every bus member is routed", () => {
  expect(getBusLengthSkew({ lengths: [10, 10, 20, 20] })).toBe(10)
  expect(
    getBusLengthSkew({ lengths: [10, 10, 20, 20], reference: "mean" }),
  ).toBe(5)
  const bus: SourceBus = {
    type: "source_bus",
    source_bus_id: "bus",
    name: "Data byte",
    source_trace_ids: ["a", "b", "c", "d"],
    max_length_skew: 6,
    length_skew_reference: "mean",
  }
  const traces: PcbTrace[] = [10, 10, 20, 20].map((length, index) => ({
    type: "pcb_trace",
    pcb_trace_id: `route${index}`,
    source_trace_id: bus.source_trace_ids[index],
    trace_length: length,
    route: [],
  }))
  const partial: AnyCircuitElement[] = [bus, ...traces.slice(0, 3)]
  expect(checkPcbBusLengthSkew(partial)).toEqual([])
  expect(checkPcbBusLengthSkew([bus, ...traces])).toEqual([])
  const [error] = checkPcbBusLengthSkew([
    { ...bus, length_skew_reference: "range" },
    ...traces,
  ])
  expect(error.actual_length_skew).toBe(10)
  expect(error.message).toContain("Data byte")
})
