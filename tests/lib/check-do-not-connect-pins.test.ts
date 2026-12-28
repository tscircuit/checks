import { expect, test } from "bun:test"
import {
  type AnyCircuitElement,
  type SourcePort,
  type SourceTrace,
  source_component_misconfigured_error,
} from "circuit-json"
import { checkDoNotConnectPins, runAllNetlistChecks } from "../.."
import { containsCircuitJsonId } from "lib/util/get-readable-names"

const chip = {
  type: "source_component",
  ftype: "simple_chip",
  source_component_id: "source_component_a",
  name: "U1",
} as const

const marked: SourcePort = {
  type: "source_port",
  source_component_id: chip.source_component_id,
  source_port_id: "source_port_unused",
  name: "GPIO5",
  do_not_connect: true,
}
const other: SourcePort = {
  type: "source_port",
  source_port_id: "source_port_io",
  source_component_id: chip.source_component_id,
  name: "GPIO6",
}

const wire = (ports: string[], nets: string[] = []): SourceTrace => ({
  type: "source_trace",
  source_trace_id: "source_trace_test",
  connected_source_port_ids: ports,
  connected_source_net_ids: nets,
})

test("reports a marked pin wired to another pin through the netlist entry point", async () => {
  const circuit: AnyCircuitElement[] = [
    wire([marked.source_port_id, other.source_port_id]),
    other,
    marked,
    chip,
  ]
  const before = structuredClone(circuit)
  const errors = await runAllNetlistChecks(circuit)
  expect(errors).toHaveLength(1)
  const error = source_component_misconfigured_error.parse(errors[0])
  expect(error.source_component_ids).toEqual([chip.source_component_id])
  expect(error.source_port_ids).toEqual([marked.source_port_id])
  expect(error.message).toContain("U1.GPIO5")
  expect(error.message).toContain("no-connect")
  expect(circuit).toEqual(before)
})

test("a single pin wired to a net is connected, even without a second pin", () => {
  const circuit: AnyCircuitElement[] = [
    chip,
    marked,
    {
      type: "source_net",
      source_net_id: "source_net_v",
      name: "VCC",
      member_source_group_ids: [],
    },
    wire([marked.source_port_id], ["source_net_v"]),
  ]
  expect(checkDoNotConnectPins(circuit)).toHaveLength(1)
})

test("reports each marked pin once, regardless of endpoint and trace order", () => {
  const circuit: AnyCircuitElement[] = [
    chip,
    marked,
    { ...other, do_not_connect: true },
    wire([marked.source_port_id, other.source_port_id, marked.source_port_id]),
    {
      ...wire([other.source_port_id, marked.source_port_id]),
      source_trace_id: "source_trace_second",
    },
  ]
  for (const rows of [circuit, [...circuit].reverse()]) {
    const errors = checkDoNotConnectPins(rows)
    expect(errors).toHaveLength(2)
    expect(errors.flatMap((e) => e.source_port_ids).sort()).toEqual(
      [marked.source_port_id, other.source_port_id].sort(),
    )
  }
})

test("ignores unmarked pins, one-ended stubs and component-internal links", () => {
  const rows: AnyCircuitElement[] = [
    {
      ...chip,
      internally_connected_source_port_ids: [
        [marked.source_port_id, other.source_port_id],
      ],
    },
    marked,
    { ...other, name: "NC", do_not_connect: false },
    wire([other.source_port_id], ["source_net_gnd"]),
    {
      ...wire([marked.source_port_id, marked.source_port_id]),
      source_trace_id: "source_trace_stub",
    },
  ]
  expect(checkDoNotConnectPins(rows)).toHaveLength(0)
  expect(checkDoNotConnectPins([chip, marked])).toHaveLength(0)
  expect(
    checkDoNotConnectPins([marked, wire([marked.source_port_id])]),
  ).toHaveLength(0)
  expect(
    checkDoNotConnectPins([
      chip,
      other,
      wire([other.source_port_id], ["source_net_gnd"]),
    ]),
  ).toHaveLength(0)
})

test("fallbacks are readable when the component or pin has no usable name", () => {
  for (const useIds of [false, true]) {
    const errors = checkDoNotConnectPins([
      { ...chip, name: useIds ? chip.source_component_id : "" },
      { ...marked, name: useIds ? marked.source_port_id : "" },
      wire([marked.source_port_id], ["source_net_private"]),
    ])
    expect(errors).toHaveLength(1)
    expect(errors[0].message).toContain("unnamed component.unnamed pin")
    expect(containsCircuitJsonId(errors[0].message)).toBe(false)
    expect(errors[0].source_port_ids).toEqual([marked.source_port_id])
  }
})

test("group ports without a parent component keep their own references", () => {
  const port: SourcePort = {
    type: "source_port",
    source_group_id: "source_group_board",
    source_port_id: "source_port_external",
    name: "TEST",
    do_not_connect: true,
  }
  const errors = checkDoNotConnectPins([
    port,
    wire([port.source_port_id], ["source_net_gnd"]),
  ])
  expect(errors).toHaveLength(1)
  expect(errors[0].source_component_ids).toEqual([])
  expect(errors[0].source_port_ids).toEqual([port.source_port_id])
  expect(errors[0].message).toContain("unnamed component.TEST")
  expect(containsCircuitJsonId(errors[0].message)).toBe(false)
})
