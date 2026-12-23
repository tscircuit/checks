import { expect, test } from "bun:test"
import type { AnyCircuitElement, PcbCopperPour } from "circuit-json"
import { checkEachPcbPortConnectedToPcbTraces as check } from "lib/check-each-pcb-port-connected-to-pcb-trace"
import { runAllRoutingChecks } from "lib/run-all-checks"
import { containsCircuitJsonId } from "lib/util/get-readable-names"

// #664: each pin has its own port-to-net trace ending in a via. Both
// endpoints are legal even when no bottom copper connects the vias.
function board(xs = [-10, 10], name = "V3_3"): AnyCircuitElement[] {
  const elements: AnyCircuitElement[] = [
    {
      type: "source_net",
      source_net_id: "source_net_0",
      name,
      member_source_group_ids: [],
    },
  ]
  for (const [i, x] of xs.entries()) {
    const sourcePort = `source_port_${i}`
    const port = `pcb_port_${i}`
    const trace = `pcb_trace_${i}`
    const sourceTrace = `source_trace_${i}`
    elements.push(
      {
        type: "source_trace",
        source_trace_id: sourceTrace,
        connected_source_port_ids: [sourcePort],
        connected_source_net_ids: ["source_net_0"],
      },
      {
        type: "pcb_port",
        pcb_port_id: port,
        source_port_id: sourcePort,
        pcb_component_id: `pcb_component_${i}`,
        layers: ["top"],
        x,
        y: 0,
      },
      {
        type: "pcb_trace",
        pcb_trace_id: trace,
        source_trace_id: sourceTrace,
        route: [
          {
            route_type: "wire",
            start_pcb_port_id: port,
            x,
            y: 0,
            layer: "top",
            width: 0.1,
          },
          { route_type: "via", from_layer: "top", to_layer: "bottom", x, y: 2 },
        ],
      },
      {
        type: "pcb_via",
        pcb_via_id: `pcb_via_${i}`,
        pcb_trace_id: trace,
        x,
        y: 2,
        hole_diameter: 0.2,
        outer_diameter: 0.3,
        layers: ["top", "bottom"],
        from_layer: "top",
        to_layer: "bottom",
      },
    )
  }
  return elements
}

function pour(x: number, width: number): PcbCopperPour {
  return {
    type: "pcb_copper_pour",
    pcb_copper_pour_id: `pour_${x}`,
    source_net_id: "source_net_0",
    layer: "bottom",
    covered_with_solder_mask: true,
    shape: "rect",
    center: { x, y: 2 },
    width,
    height: 2,
    rotation: 0,
  }
}

test("routing reports a single open net between disconnected via stubs", async () => {
  const errors = await runAllRoutingChecks(board())
  expect(errors).toHaveLength(1)
  expect(errors[0]).toMatchObject({
    type: "pcb_port_not_connected_error",
    pcb_port_ids: ["pcb_port_0", "pcb_port_1"],
  })
  expect(errors[0]!.message).toContain("V3_3")
  expect(containsCircuitJsonId(errors[0]!.message)).toBe(false)
})

test("separate copper islands fail but a shared pour joins both vias", () => {
  expect(check([...board(), pour(-6, 10), pour(6, 10)])).toHaveLength(1)
  expect(check([...board(), pour(0, 22)])).toEqual([])
})

test("a third isolated terminal still breaks the net", () => {
  const errors = check([...board([-10, 0, 10]), pour(-5, 12)])
  expect(errors).toHaveLength(1)
  expect(errors[0]!.pcb_port_ids).toHaveLength(3)
})

test("an unnamed net never exposes internal identifiers", () => {
  const errors = check(board(undefined, "source_net_0"))
  expect(errors).toHaveLength(1)
  expect(errors[0]!.message).toContain("unnamed net")
  expect(containsCircuitJsonId(errors[0]!.message)).toBe(false)
})

test("do not combine distinct nets just because they share a name", () => {
  const elements = board()
  const second = elements.filter((e) => e.type === "source_trace")[1]!
  second.connected_source_net_ids = ["source_net_1"]
  elements.push({
    type: "source_net",
    source_net_id: "source_net_1",
    name: "V3_3",
    member_source_group_ids: [],
  })
  expect(check(elements)).toEqual([])
})

test("a missing trace gets the original port error only", () => {
  const errors = check(
    board().filter(
      (e) => e.type !== "pcb_trace" || e.pcb_trace_id !== "pcb_trace_1",
    ),
  )
  expect(errors).toHaveLength(1)
  expect(errors[0]!.pcb_port_ids).toEqual(["pcb_port_1"])
})

test("internal links can bridge islands without joining an unrelated pin", () => {
  const elements = board([-10, 0, 10])
  elements.push({
    type: "source_component_internal_connection",
    source_component_internal_connection_id: "link",
    source_component_id: "switch",
    source_port_ids: ["source_port_0", "source_port_1"],
  })
  expect(check(elements)).toHaveLength(1)
  elements.push({
    type: "source_component",
    source_component_id: "switch",
    ftype: "simple_chip",
    name: "SW1",
    supplier_part_numbers: {},
    internally_connected_source_port_ids: [["source_port_1", "source_port_2"]],
  })
  expect(check(elements)).toEqual([])
})

test("one multi-port source trace can have two isolated via stubs", async () => {
  const elements = board().filter(
    (e) => e.type !== "source_trace" || e.source_trace_id === "source_trace_0",
  )
  for (const e of elements) {
    if (e.type === "source_trace")
      e.connected_source_port_ids.push("source_port_1")
    if (e.type === "pcb_trace") e.source_trace_id = "source_trace_0"
  }

  const errors = await runAllRoutingChecks(elements)
  expect(errors).toHaveLength(1)
  expect(errors[0]).toMatchObject({
    type: "pcb_port_not_connected_error",
    pcb_port_ids: ["pcb_port_0", "pcb_port_1"],
  })
  expect(errors[0]!.message).toContain("V3_3")
  expect(check([...elements, pour(0, 22)])).toEqual([])
})

test("a net-to-net trace joins the logical net even without ports of its own", async () => {
  const elements = board()
  const second = elements.filter((e) => e.type === "source_trace")[1]!
  second.connected_source_net_ids = ["source_net_1"]
  elements.push(
    {
      type: "source_net",
      source_net_id: "source_net_1",
      name: "VCC",
      member_source_group_ids: [],
    },
    {
      type: "source_trace",
      source_trace_id: "source_trace_link",
      connected_source_port_ids: [],
      connected_source_net_ids: ["source_net_0", "source_net_1"],
    },
  )

  const errors = await runAllRoutingChecks(elements)
  expect(errors).toHaveLength(1)
  expect(errors[0]).toMatchObject({
    type: "pcb_port_not_connected_error",
    pcb_port_ids: ["pcb_port_0", "pcb_port_1"],
  })
  expect(containsCircuitJsonId(errors[0]!.message)).toBe(false)
  expect(check([...elements, pour(0, 22)])).toEqual([])
})

test("multiple aliases of an unnamed net yield just one diagnostic", () => {
  const elements = board(undefined, "source_net_0")
  for (const e of elements) {
    if (e.type === "source_trace")
      e.connected_source_net_ids.push("source_net_1")
  }
  const errors = check(elements)
  expect(errors).toHaveLength(1)
  expect(errors[0]!.message).toContain("unnamed net")
  expect(containsCircuitJsonId(errors[0]!.message)).toBe(false)
})
