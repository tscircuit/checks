import { expect, test } from "bun:test"
import {
  type AnyCircuitElement,
  type SourceNet,
  type SourcePort,
  type SourceTrace,
  source_component_misconfigured_error,
} from "circuit-json"
import { checkInputOnlyNets, runAllNetlistChecks } from "../.."
import { containsCircuitJsonId } from "../../lib/util/get-readable-names"

const chip = (name: string): AnyCircuitElement => ({
  type: "source_component",
  ftype: "simple_chip",
  source_component_id: `source_component_${name}`,
  name,
})

const pin = (name: string, props: Partial<SourcePort> = {}): SourcePort => ({
  type: "source_port",
  source_component_id: `source_component_${name}`,
  source_port_id: `source_port_${name}`,
  name: "DIN",
  is_input: true,
  must_be_connected: true,
  ...props,
})

const wire = (
  id: string,
  pins: string[],
  nets: string[] = [],
): SourceTrace => ({
  type: "source_trace",
  source_trace_id: `source_trace_${id}`,
  connected_source_port_ids: pins.map((p) => `source_port_${p}`),
  connected_source_net_ids: nets.map((n) => `source_net_${n}`),
})

const signal: SourceNet = {
  type: "source_net",
  source_net_id: "source_net_data",
  member_source_group_ids: [],
  name: "DATA",
}

const pair = (): AnyCircuitElement[] => [
  chip("U1"),
  chip("U2"),
  pin("U1"),
  pin("U2"),
  wire("1", ["U1", "U2"]),
]

test("a trace can connect two required inputs without providing a driver", async () => {
  const circuit = pair()
  const original = structuredClone(circuit)
  const results = await runAllNetlistChecks(circuit)
  expect(results).toHaveLength(1)
  const error = source_component_misconfigured_error.parse(results[0])
  expect(error.is_fatal).toBe(false)
  expect(error.message).toContain("U1.DIN")
  expect(error.message).toContain("U2.DIN")
  expect(error.message).toContain("driver")
  expect(containsCircuitJsonId(error.message)).toBe(false)
  expect(error.source_component_ids.sort()).toEqual([
    "source_component_U1",
    "source_component_U2",
  ])
  expect(error.source_port_ids?.sort()).toEqual([
    "source_port_U1",
    "source_port_U2",
  ])
  expect(circuit).toEqual(original)
})

test("one finding per island, including a repeated connection and a named signal", () => {
  const circuit: AnyCircuitElement[] = [
    ...pair(),
    chip("U3"),
    pin("U3"),
    signal,
    wire("2", ["U2"], ["data"]),
    wire("3", ["U3"], ["data"]),
    wire("4", ["U1", "U2"]),
  ]
  for (const order of [circuit, [...circuit].reverse()]) {
    const errors = checkInputOnlyNets(order)
    expect(errors).toHaveLength(1)
    expect(errors[0]!.source_port_ids?.sort()).toEqual([
      "source_port_U1",
      "source_port_U2",
      "source_port_U3",
    ])
    expect(
      checkInputOnlyNets([
        ...order,
        chip("U4"),
        pin("U4", { is_input: false, is_output: true }),
        wire("5", ["U4"], ["data"]),
      ]),
    ).toHaveLength(0)
  }
})

test("a source connected internally counts in both supported representations", () => {
  for (const kind of ["record", "component"]) {
    const circuit = pair()
    const component = circuit[0]!
    if (component.type !== "source_component") throw new Error("fixture")
    const joined = ["source_port_U1", "source_port_out"]
    if (kind === "component")
      component.internally_connected_source_port_ids = [joined]
    else
      circuit.push({
        type: "source_component_internal_connection",
        source_component_internal_connection_id:
          "source_component_internal_connection_link",
        source_component_id: component.source_component_id,
        source_port_ids: joined,
      })
    circuit.push(
      pin("U1", {
        source_port_id: "source_port_out",
        is_input: false,
        is_output: true,
      }),
    )
    expect(checkInputOnlyNets(circuit)).toEqual([])
  }
})

test("possible sources, bias and incomplete declarations prevent a diagnostic", () => {
  const cases: Partial<SourcePort>[] = [
    { is_input: undefined },
    { is_input: false },
    { is_output: true },
    { is_bidirectional: true },
    { is_passive: true },
    { is_using_internal_pullup: true },
    { is_using_internal_pulldown: true },
    { provides_voltage: 0 },
    { provides_ground: true },
    { requires_power: true },
    { include_in_board_pinout: true },
    { do_not_connect: true },
    { is_using_open_drain: true },
    { is_configured_for_i2c_sda: true },
    { is_configured_for_i2c_scl: true },
    { is_configured_for_uart_tx: true },
    { source_component_id: undefined },
  ]
  for (const attrs of cases) {
    expect(
      checkInputOnlyNets([
        ...pair(),
        chip("U3"),
        pin("U3", attrs),
        wire("2", ["U1", "U3"]),
      ]),
    ).toEqual([])
  }
  expect(
    checkInputOnlyNets([...pair(), wire("extra", ["U2", "missing"])]),
  ).toEqual([])
  expect(
    checkInputOnlyNets([...pair(), wire("extra", ["U2"], ["missing"])]),
  ).toEqual([])
})

test("skip rail and analog net declarations", () => {
  for (const attrs of [
    { is_power: true },
    { is_ground: true },
    { is_positive_voltage_source: true },
    { is_analog_signal: true },
  ]) {
    expect(
      checkInputOnlyNets([
        ...pair(),
        { ...signal, ...attrs },
        wire("extra", ["U1"], ["data"]),
      ]),
    ).toEqual([])
  }
})

test("singletons, same-chip connections and unconnected inputs are out of scope", () => {
  expect(checkInputOnlyNets(pair().slice(0, 4))).toEqual([])
  expect(
    checkInputOnlyNets([
      chip("U1"),
      pin("U1"),
      pin("U1", { source_port_id: "source_port_second" }),
      wire("pair", ["U1", "second"]),
    ]),
  ).toEqual([])
  expect(
    checkInputOnlyNets([
      chip("U1"),
      pin("U1"),
      wire("one", ["U1"], ["data"]),
      signal,
    ]),
  ).toEqual([])
})

test("a connector may bring in a signal even if its pin is labeled as an input", () => {
  const connector: AnyCircuitElement = {
    type: "source_component",
    ftype: "simple_connector",
    source_component_id: "source_component_J1",
    name: "J1",
  }
  expect(
    checkInputOnlyNets([
      ...pair(),
      connector,
      pin("J1"),
      wire("2", ["U1", "J1"]),
    ]),
  ).toEqual([])
})

test("two distinct islands remain independent when their signal labels match", () => {
  const errors = checkInputOnlyNets([
    ...pair(),
    signal,
    wire("2", ["U1"], ["data"]),
    chip("U3"),
    chip("U4"),
    pin("U3", { can_use_internal_pullup: true }),
    pin("U4"),
    { ...signal, source_net_id: "source_net_other" },
    wire("3", ["U3", "U4"], ["other"]),
  ])
  expect(errors.map((e) => e.source_port_ids?.sort())).toEqual([
    ["source_port_U1", "source_port_U2"],
    ["source_port_U3", "source_port_U4"],
  ])
})

test("unnamed chips and pins use readable fallback labels", () => {
  for (const idNames of [false, true]) {
    const circuit = pair()
    for (const el of circuit) {
      if (el.type === "source_component")
        el.name = idNames ? el.source_component_id : ""
      if (el.type === "source_port") el.name = idNames ? el.source_port_id : ""
    }
    const [error] = checkInputOnlyNets(circuit)
    expect(error!.message).toContain("unnamed component.unnamed pin")
    expect(containsCircuitJsonId(error!.message)).toBe(false)
  }
})
