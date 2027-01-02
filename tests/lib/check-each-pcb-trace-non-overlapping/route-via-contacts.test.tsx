import { expect, test } from "bun:test"
import { RootCircuit } from "@tscircuit/core"
import type {
  AnyCircuitElement,
  PcbBoard,
  PcbTrace,
  PcbVia,
} from "circuit-json"
import {
  checkEachPcbTraceNonOverlapping as check,
  runAllRoutingChecks,
} from "../../../index"

const traces = (x = 0.42) =>
  [
    {
      type: "pcb_trace",
      pcb_trace_id: "pcb_trace_clock",
      route: [
        { route_type: "wire", layer: "top", width: 0.15, x: -3, y: 0 },
        {
          route_type: "via",
          from_layer: "top",
          to_layer: "bottom",
          x: 0,
          y: 0,
          hole_diameter: 0.3,
          outer_diameter: 0.8,
        },
        { route_type: "wire", layer: "bottom", width: 0.15, x: 3, y: 0 },
      ],
    },
    {
      type: "pcb_trace",
      pcb_trace_id: "pcb_trace_reset",
      route: [
        { route_type: "wire", layer: "top", width: 0.2, x, y: -3 },
        { route_type: "wire", layer: "top", width: 0.2, x, y: 3 },
      ],
    },
  ] satisfies [PcbTrace, PcbTrace]

test("routing detects a short to a via carried only by a pcbtrace", async () => {
  const circuit = new RootCircuit({
    platform: { routingDrcChecksDisabled: true },
  })
  const [clock, reset] = traces().map(({ route }, index) => ({
    source_trace_id: `source_trace_${index}`,
    route,
  }))
  circuit.add(
    <board width={12} height={12} routingDisabled schematicDisabled>
      {(
        [
          ["A1", -3, 0, "top"],
          ["A2", 3, 0, "bottom"],
          ["B1", 0.42, -3, "top"],
          ["B2", 0.42, 3, "top"],
        ] as const
      ).map(([name, x, y, layer]) => (
        <chip
          key={name}
          name={name}
          pcbX={x}
          pcbY={y}
          layer={layer}
          pinLabels={{ pin1: "IO" }}
          footprint={
            <smtpad
              width={0.55}
              height={0.55}
              shape="rect"
              portHints={["pin1"]}
            />
          }
        />
      ))}
      <trace
        name="CLOCK"
        from=".A1 > .pin1"
        to=".A2 > .pin1"
        thickness={0.15}
      />
      <trace name="RESET" from=".B1 > .pin1" to=".B2 > .pin1" thickness={0.2} />
      <pcbtrace {...clock} />
      <pcbtrace {...reset} />
    </board>,
  )
  await circuit.renderUntilSettled()
  const elements = circuit.getCircuitJson() as AnyCircuitElement[]
  expect(elements.some((e) => e.type === "pcb_via")).toBe(false)
  const errors = await runAllRoutingChecks(elements)
  expect(errors).toHaveLength(1)
  expect(errors[0]).toMatchObject({
    type: "pcb_trace_error",
    pcb_trace_id: "pcb_trace_1",
    source_trace_id: "source_trace_1",
  })
  expect(errors[0]!.message).toMatch(/B1.*via.*A1.*accidental contact/)
  expect(errors[0]!.message).not.toMatch(/pcb_trace_|pcb_via_|source_trace_/)
})

test("reports the tightest gap once, using only existing trace references", () => {
  const [owner, other]: [PcbTrace, PcbTrace] = traces(0.55)
  expect(check([other, owner])[0]?.message).toMatch(
    /unnamed trace.*via.*unnamed trace.*0\.050mm/,
  )
  expect(check(traces(0.55), { minClearance: 0.04 })).toEqual([])
  expect(check(traces(0.73))).toEqual([])
  other.route.splice(1, 0, {
    route_type: "wire",
    x: 0.55,
    y: 0,
    width: 0.2,
    layer: "top",
  })
  const errors = check([owner, other])
  expect(errors).toHaveLength(1)
  expect(errors[0]).toMatchObject({
    pcb_trace_id: other.pcb_trace_id,
    center: { x: 0, y: 0 },
  })
  // The second segment approaches the pad more closely than the first.
  other.route[2] = {
    route_type: "wire",
    x: 0.09,
    y: 0.3,
    width: 0.2,
    layer: "top",
  }
  for (const route of [other.route, [...other.route].reverse()]) {
    const hits = check([owner, { ...other, route }])
    expect(hits).toHaveLength(1)
    expect(hits[0]?.message).toContain("accidental contact")
  }
})

test("checks the full width of a trace across index cells on its own board", () => {
  const [owner, other]: [PcbTrace, PcbTrace] = traces(0.83)
  for (const p of other.route) if (p.route_type === "wire") p.width = 1
  const board = (id: string): PcbBoard => ({
    type: "pcb_board",
    pcb_board_id: id,
    subcircuit_id: id,
    width: 10,
    height: 10,
    center: { x: 0, y: 0 },
    num_layers: 2,
    thickness: 1.6,
    material: "fr4",
  })
  owner.subcircuit_id = "left"
  other.subcircuit_id = "right"
  const elements = [board("left"), board("right"), owner, other]
  expect(check(elements)).toEqual([])
  other.subcircuit_id = "left"
  expect(check(elements, { minClearance: 0 })[0]?.message).toContain(
    "accidental contact",
  )
})

test("skips connected copper, other layers and vias without a declared pad", () => {
  const [owner, other]: [PcbTrace, PcbTrace] = traces()
  const point = owner.route[1]!
  if (point.route_type !== "via") throw new Error("missing via")
  point.to_layer = "inner1"
  const end = owner.route[2]!
  if (end.route_type === "wire") end.layer = "inner1"
  for (const p of other.route) if (p.route_type === "wire") p.layer = "bottom"
  expect(check([owner, other])).toEqual([])
  for (const p of other.route) if (p.route_type === "wire") p.layer = "top"
  expect(check([owner, other])).toHaveLength(1)
  owner.source_trace_id = other.source_trace_id = "source_trace_shared"
  expect(check([owner, other])).toEqual([])
  other.source_trace_id = "source_trace_other"
  point.outer_diameter = undefined
  expect(check([owner, other])).toEqual([])
})

test("an owned physical via remains authoritative regardless of record order", () => {
  const [owner, other]: [PcbTrace, PcbTrace] = traces()
  const via: PcbVia = {
    type: "pcb_via",
    pcb_via_id: "pcb_via_real",
    pcb_trace_id: owner.pcb_trace_id,
    x: 0,
    y: 0,
    hole_diameter: 0.3,
    outer_diameter: 0.8,
    layers: ["top", "bottom"],
  }
  expect(check([owner, other, via])).toHaveLength(1)
  expect(check([via, other, owner])).toHaveLength(1)
  via.outer_diameter = 0.4
  expect(check([owner, other, via])).toEqual([])
})
