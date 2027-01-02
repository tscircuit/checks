import { expect, test } from "bun:test"
import type { AnyCircuitElement, SourceBus, PcbTrace } from "circuit-json"
import { checkPcbRoutingConstraints } from "../../lib/check-pcb-routing-constraints"
import { checkPcbBusLengthSkew } from "../../lib/check-pcb-bus-length-skew"
import {
  capsuleIntervals,
  segmentSeparation,
} from "../../lib/util/check-route-spacing"
import { measureRoute } from "../../lib/util/measure-route"

function fixture() {
  const circuit: AnyCircuitElement[] = []
  const add = (name: string, y: number, length = 20, width = 0.1) => {
    const id = `trace_${name}`
    circuit.push({
      type: "source_trace",
      source_trace_id: id,
      name,
      connected_source_port_ids: [`${id}_a`, `${id}_b`],
      connected_source_net_ids: [],
    })
    for (const [port, x] of [
      [`${id}_a`, 0],
      [`${id}_b`, 20],
    ] as const)
      circuit.push({
        type: "pcb_port",
        pcb_port_id: `pcb_${port}`,
        source_port_id: port,
        x,
        y,
        layers: ["inner1"],
      })
    const points =
      length === 20
        ? [
            [0, y],
            [20, y],
          ]
        : [
            [0, y],
            [0, y + (length - 20) / 2],
            [20, y + (length - 20) / 2],
            [20, y],
          ]
    const trace: PcbTrace = {
      type: "pcb_trace",
      pcb_trace_id: `pcb_${id}`,
      source_trace_id: id,
      trace_length: 9999,
      route: points.map(([x, y]) => ({
        route_type: "wire",
        x: x!,
        y: y!,
        width,
        layer: "inner1",
      })),
    }
    circuit.push(trace)
    return { id, trace }
  }
  const a = add("DATA0", 0),
    b = add("DATA1", 1),
    strobe = add("STROBE", 10)
  const bus: SourceBus = {
    type: "source_bus",
    source_bus_id: "bus_data",
    name: "DATA",
    source_trace_ids: [a.id, b.id],
    length_match_source_trace_ids: [strobe.id],
    max_length_skew: 0.635,
    max_length: { reference: "longest_manhattan" },
  }
  circuit.push(bus)
  return { circuit, add, a, b, strobe, bus }
}
const violations = (circuit: AnyCircuitElement[]) =>
  checkPcbRoutingConstraints(circuit).filter(
    (e) => e.type === "pcb_bus_routing_constraint_error",
  )

test("matching adds strobe lengths without altering bus electrical membership", () => {
  const { circuit, bus, a, b, strobe } = fixture()
  strobe.trace.route.splice(
    1,
    0,
    { route_type: "wire", x: 0, y: 11, layer: "inner1", width: 0.1 },
    { route_type: "wire", x: 20, y: 11, layer: "inner1", width: 0.1 },
  )
  expect(violations(circuit).map((e) => e.routing_rule)).toContain(
    "length_skew",
  )
  expect(bus.source_trace_ids).toEqual([a.id, b.id])
  expect(checkPcbBusLengthSkew(circuit)).toEqual([]) // No duplicate legacy diagnostic.
})
test("absolute and relative lengths use copper geometry instead of cached lengths", () => {
  const { circuit, bus } = fixture()
  expect(violations(circuit)).toEqual([])
  bus.max_length = 19
  expect(
    violations(circuit).filter((e) => e.routing_rule === "max_length"),
  ).toHaveLength(2)
  bus.max_length = { reference: "longest_manhattan", offset: -1 }
  expect(
    violations(circuit).find((e) => e.routing_rule === "max_length")
      ?.maximum_trace_length,
  ).toBe(19)
})
test("explicit Manhattan references and target tolerance apply independently of skew", () => {
  const { circuit, bus, add } = fixture()
  const reference = add("CLOCK", 15)
  const port = circuit.find(
    (e) => e.type === "pcb_port" && e.source_port_id === `${reference.id}_b`,
  )!
  if (port.type === "pcb_port") port.x = 25
  const end = reference.trace.route.at(-1)!
  if (end.route_type === "wire") end.x = 25
  bus.max_length = undefined
  bus.target_length = {
    reference: "longest_manhattan",
    source_trace_ids: [reference.id],
    offset: 2,
  }
  bus.length_tolerance = 1
  const errors = violations(circuit).filter(
    (e) => e.routing_rule === "target_length",
  )
  expect(errors).toHaveLength(2)
  expect(errors[0]!.target_trace_length).toBe(27)
  expect(errors[0]!.length_tolerance).toBe(1)
})
test("missing or disconnected geometry is unverified, never zero length", () => {
  const { circuit, a, bus } = fixture()
  circuit.splice(circuit.indexOf(a.trace), 1)
  bus.pcb_spacing_to_other_signals = { width_multiplier: 4 }
  const warnings = checkPcbRoutingConstraints(circuit).filter(
    (e) => e.type === "pcb_bus_routing_constraint_warning",
  )
  expect(
    warnings.some(
      (e) =>
        e.routing_rule === "route_geometry" &&
        e.source_trace_ids.includes(a.id) &&
        e.pcb_trace_ids.length === 0,
    ),
  ).toBe(true)
  expect(violations(circuit)).toEqual([])
})
test("an unresolved explicit reference warns without suppressing independent rules", () => {
  const { circuit, bus } = fixture()
  bus.min_length = 21
  bus.max_length = {
    reference: "longest_manhattan",
    source_trace_ids: ["missing_reference"],
  }
  expect(
    checkPcbRoutingConstraints(circuit).some(
      (e) =>
        e.type === "pcb_bus_routing_constraint_warning" &&
        e.routing_rule === "reference_geometry",
    ),
  ).toBe(true)
  expect(
    violations(circuit).filter((e) => e.routing_rule === "min_length"),
  ).toHaveLength(2)
})
test("external spacing includes partial, unrelated copper without a declared bus", () => {
  const { circuit, bus, add } = fixture()
  const other = add("UNRELATED", 0.25)
  const start = other.trace.route[0]!
  if (start.route_type === "wire") start.x = 5 // It is incomplete but still an obstacle.
  bus.pcb_spacing_to_other_signals = { width_multiplier: 4 }
  expect(
    violations(circuit).some(
      (e) => e.routing_rule === "pcb_spacing_to_other_signals",
    ),
  ).toBe(true)
})
test("centerline spacing uses the larger local width and includes equality", () => {
  const { circuit, bus, b } = fixture()
  bus.pcb_trace_spacing = { width_multiplier: 3 }
  b.trace.route.forEach((p) => {
    if (p.route_type === "wire") {
      p.y = 0.6
      p.width = 0.2
    }
  })
  circuit.forEach((p) => {
    if (p.type === "pcb_port" && p.source_port_id?.startsWith(b.id)) p.y = 0.6
  })
  expect(violations(circuit)).toEqual([])
  b.trace.route.forEach((p) => {
    if (p.route_type === "wire") p.y = 0.59
  })
  circuit.forEach((p) => {
    if (p.type === "pcb_port" && p.source_port_id?.startsWith(b.id)) p.y = 0.59
  })
  expect(
    violations(circuit).filter((e) => e.routing_rule === "pcb_trace_spacing"),
  ).toHaveLength(2)
})
test("a later widening cannot change spacing along a narrow bus segment", () => {
  const { circuit, a, b, bus } = fixture()
  bus.max_length_skew = undefined
  bus.max_length = undefined
  bus.pcb_trace_spacing = { width_multiplier: 3 }
  const end = circuit.find(
    (p) => p.type === "pcb_port" && p.source_port_id === `${b.id}_b`,
  )!
  if (end.type === "pcb_port") end.x = 30
  const wire = (x: number, width: number) =>
    ({ route_type: "wire", x, y: 1, layer: "inner1", width }) as const

  // DATA0 ends at x=20. DATA1 is narrow until x=25, well past DATA0.
  b.trace.route = [wire(0, 0.1), wire(25, 0.6), wire(30, 0.6)]
  expect(checkPcbRoutingConstraints(circuit)).toEqual([])
  b.trace.route.splice(1, 0, wire(23, 0.1))
  expect(checkPcbRoutingConstraints(circuit)).toEqual([])

  // A genuinely wide parallel section must fail in both directions.
  b.trace.route[0] = wire(0, 0.6)
  const errors = violations(circuit)
  expect(errors).toHaveLength(2)
  for (const [member, other] of [
    [a, b],
    [b, a],
  ] as const) {
    expect(
      errors.find((e) => e.source_trace_ids[0] === member.id),
    ).toMatchObject({
      routing_rule: "pcb_trace_spacing",
      other_source_trace_id: other.id,
      actual_centerline_spacing: expect.closeTo(1, 8),
      minimum_centerline_spacing: expect.closeTo(1.8, 8),
    })
  }
})
test("external spacing uses a taper only on its own outgoing segment", () => {
  const { circuit, bus } = fixture()
  bus.pcb_spacing_to_other_signals = { width_multiplier: 3 }
  const start = {
    route_type: "via",
    x: 0,
    y: -1,
    from_layer: "top",
    to_layer: "inner1",
  } as const
  const taper = {
    route_type: "wire",
    x: 25,
    y: -1,
    layer: "inner1",
    width: 0.1,
    start_width: 0.1,
    end_width: 0.6,
    width_interpolation_mode: "linear",
  } as const
  const other: PcbTrace = {
    type: "pcb_trace",
    pcb_trace_id: "other",
    route: [
      start,
      taper,
      { route_type: "wire", x: 30, y: -1, layer: "inner1", width: 0.6 },
    ],
  }
  circuit.push(other)
  expect(checkPcbRoutingConstraints(circuit)).toEqual([])
  other.route[1] = { ...taper, x: 5 }
  // At x=20 the local width is 0.4 mm. The 0.6 mm end is 10 mm away.
  const errors = violations(circuit)
  expect(errors).toHaveLength(1)
  expect(errors[0]).toMatchObject({
    routing_rule: "pcb_spacing_to_other_signals",
    other_pcb_trace_id: "other",
    actual_centerline_spacing: expect.closeTo(1, 8),
    minimum_centerline_spacing: expect.closeTo(1.2, 8),
  })
})
test("interpolated wire endpoints contribute in both routing directions", () => {
  const { circuit, bus, a, b } = fixture()
  bus.pcb_trace_spacing = { width_multiplier: 3 }
  b.trace.route_thickness_mode = "interpolated"
  b.trace.route = [
    { route_type: "wire", x: 0, y: 1, layer: "inner1", width: 0.1 },
    { route_type: "wire", x: 20, y: 1, layer: "inner1", width: 0.6 },
  ]
  for (let i = 0; i < 2; i++) {
    const errors = violations(circuit)
    expect(errors).toHaveLength(2)
    expect(errors.map((e) => e.source_trace_ids[0]).sort()).toEqual([
      a.id,
      b.id,
    ])
    for (const e of errors)
      expect(e).toMatchObject({
        routing_rule: "pcb_trace_spacing",
        minimum_centerline_spacing: expect.closeTo(1.8, 8),
      })
    b.trace.route.reverse()
  }
})
test("external spacing includes the approach and exit of a through-pad", () => {
  const { circuit, bus } = fixture()
  bus.pcb_spacing_to_other_signals = { width_multiplier: 3 }
  const pad = {
    route_type: "through_pad",
    start: { x: 24, y: -1 },
    end: { x: 25, y: -1 },
    start_layer: "inner1",
    end_layer: "bottom",
    width: 0.6,
  } as const
  const wire = {
    route_type: "wire",
    x: 5,
    y: -1,
    layer: "inner1",
    width: 0.1,
  } as const
  const other: PcbTrace = {
    type: "pcb_trace",
    pcb_trace_id: "other",
    route: [
      { route_type: "via", x: 0, y: -1, from_layer: "top", to_layer: "inner1" },
      {
        ...wire,
        start_width: 0.1,
        end_width: 0.6,
        width_interpolation_mode: "linear",
      },
      pad,
    ],
  }
  circuit.push(other)
  const checkWide = (minimum: number) => {
    const errors = violations(circuit)
    expect(errors).toHaveLength(1)
    expect(errors[0]).toMatchObject({
      routing_rule: "pcb_spacing_to_other_signals",
      other_pcb_trace_id: "other",
      actual_centerline_spacing: expect.closeTo(1, 8),
      minimum_centerline_spacing: expect.closeTo(minimum, 8),
    })
  }
  checkWide(3 * (0.1 + (0.5 * 15) / 19))
  // The wide pad is not itself a wire on either layer.
  other.route = [wire, pad]
  expect(checkPcbRoutingConstraints(circuit)).toEqual([])
  other.route = [pad, { ...wire, layer: "bottom", width: 0.6 }]
  expect(checkPcbRoutingConstraints(circuit)).toEqual([])
  other.route = [
    {
      ...pad,
      start: pad.end,
      end: pad.start,
      start_layer: "bottom",
      end_layer: "inner1",
    },
    { ...wire, width: 0.6 },
  ]
  checkWide(1.8)
})
test("interpolated spacing is local and invariant under a collinear split", () => {
  const { circuit, b, bus } = fixture()
  bus.max_length_skew = undefined
  bus.max_length = undefined
  bus.pcb_trace_spacing = { width_multiplier: 3 }
  for (const p of circuit)
    if (p.type === "pcb_port" && p.source_port_id === `${b.id}_b`) p.x = 100
  const wire = (x: number) =>
    ({
      route_type: "wire",
      x,
      y: 1,
      layer: "inner1",
      width: 0.1 + x / 200,
    }) as const
  b.trace.route_thickness_mode = "interpolated"
  // The neighbouring trace ends at 20, where the requirement is only 0.6.
  for (const xs of [
    [0, 100],
    [100, 0],
    [0, 25, 100],
    [100, 25, 0],
  ]) {
    b.trace.route = xs.map(wire)
    expect(checkPcbRoutingConstraints(circuit)).toEqual([])
  }
})

test("a distant taper end cannot inflate a narrow approach", () => {
  const { circuit, bus } = fixture()
  bus.pcb_spacing_to_other_signals = { width_multiplier: 3 }
  const wire = (x: number, width: number) =>
    ({ route_type: "wire", x, y: -1, layer: "inner1", width }) as const
  for (const mode of ["linear", "quadratic"] as const) {
    const other: PcbTrace = {
      type: "pcb_trace",
      pcb_trace_id: "other",
      route: [
        {
          ...wire(19, 0.1),
          start_width: 0.1,
          end_width: 0.6,
          width_interpolation_mode: mode,
        },
        wire(30, 0.6),
      ],
    }
    expect(checkPcbRoutingConstraints([...circuit, other])).toEqual([])
  }
})

test("a varying width can violate spacing between safe endpoints", () => {
  const { circuit, bus } = fixture()
  bus.pcb_spacing_to_other_signals = { width_multiplier: 3 }
  const wire = (x: number, width: number) =>
    ({ route_type: "wire", x, y: -1, layer: "inner1", width }) as const
  for (const [mode, x, small, large] of [
    ["linear", 20, 0.3, 0.7],
    ["quadratic", 19, 0.28, 0.73],
  ] as const) {
    for (const reverse of [false, true]) {
      const first = reverse ? wire(22, large) : wire(x, small)
      const last = reverse ? wire(x, small) : wire(22, large)
      const other: PcbTrace = {
        type: "pcb_trace",
        pcb_trace_id: "other",
        route: [
          {
            ...first,
            start_width: first.width,
            end_width: last.width,
            width_interpolation_mode: mode,
          },
          last,
        ],
      }
      const errors = violations([...circuit, other])
      expect(errors).toHaveLength(1)
      const e = errors[0]!
      if (e.routing_rule !== "pcb_spacing_to_other_signals")
        throw new Error("Expected an external spacing error")
      // Nearest projection on DATA0 is its endpoint at x=20. Recover
      // the horizontal offset from the diagnostic's Euclidean distance.
      const distance = e.actual_centerline_spacing
      expect(distance).toBeGreaterThan(1)
      expect(distance).toBeLessThan(Math.sqrt(5))
      const t = (20 + Math.sqrt(distance ** 2 - 1) - x) / (22 - x)
      const width = small + (large - small) * (mode === "linear" ? t : t * t)
      expect(distance).toBeLessThan(e.minimum_centerline_spacing)
      expect(e.minimum_centerline_spacing).toBeCloseTo(3 * width, 8)
    }
  }
})
test("a repeated route vertex is not a wide run beside a tapered wire", () => {
  const { circuit, bus, a } = fixture()
  bus.pcb_spacing_to_other_signals = { width_multiplier: 3 }
  a.trace.route_thickness_mode = "interpolated"
  a.trace.route = [
    { route_type: "wire", x: 0, y: 0, layer: "inner1", width: 0.1 },
    { route_type: "wire", x: 20, y: 0, layer: "inner1", width: 0.12 },
  ]
  const wire = (x: number, width: number) =>
    ({ route_type: "wire", x, y: -1, layer: "inner1", width }) as const
  const other: PcbTrace = {
    type: "pcb_trace",
    pcb_trace_id: "other",
    route: [wire(0, 0.6), wire(0, 0.1), wire(20, 0.1)],
  }
  expect(checkPcbRoutingConstraints([...circuit, other])).toEqual([])
  other.route[1] = wire(1, 0.1)
  expect(violations([...circuit, other])).toHaveLength(1)
})
test("spacing allows tangency at an interior taper point", () => {
  const { circuit, bus } = fixture()
  bus.pcb_spacing_to_other_signals = { width_multiplier: 3 }
  // With u=x-20, required²-u² reaches its maximum at u=0.84375 for
  // the linear taper and u=0.5 for the quadratic taper.
  for (const [mode, x, small, large, gap] of [
    ["linear", 20, 0.3, 0.7, 1.125],
    ["quadratic", 19, 0.95 / 3, 2.15 / 3, Math.sqrt(21) / 4],
  ] as const) {
    const at = (y: number): PcbTrace => ({
      type: "pcb_trace",
      pcb_trace_id: "other",
      route: [
        {
          route_type: "wire",
          x,
          y,
          layer: "inner1",
          width: small,
          start_width: small,
          end_width: large,
          width_interpolation_mode: mode,
        },
        { route_type: "wire", x: 22, y, layer: "inner1", width: large },
      ],
    })
    expect(checkPcbRoutingConstraints([...circuit, at(-gap)])).toEqual([])
    expect(violations([...circuit, at(-gap + 1e-6)])).toHaveLength(1)
  }
})
test("pair partners are excluded from internal and external bus spacing", () => {
  const { circuit, bus, a, b } = fixture()
  bus.pcb_trace_spacing = 2
  bus.pcb_spacing_to_other_signals = 2
  circuit.push({
    type: "source_bus",
    source_bus_id: "pair",
    source_trace_ids: [a.id, b.id],
    differential_pair: {
      positive_source_trace_id: a.id,
      negative_source_trace_id: b.id,
      trace_gap: 0.12,
    },
  })
  expect(violations(circuit)).toEqual([])
  bus.source_trace_ids = [a.id] // The partner remains excluded outside the bus too.
  expect(violations(circuit)).toEqual([])
})
test("different layers and same-net fragments do not violate signal spacing", () => {
  const { circuit, bus, add, a } = fixture()
  const other = add("OTHER_LAYER", 0)
  other.trace.route.forEach((p) => {
    if (p.route_type === "wire") p.layer = "inner2"
  })
  const same = add("SAME_NET", 0.1)
  for (const e of circuit)
    if (
      e.type === "source_trace" &&
      [a.id, same.id].includes(e.source_trace_id)
    )
      e.connected_source_net_ids = ["net_shared"]
  bus.pcb_spacing_to_other_signals = 0.4
  expect(violations(circuit)).toEqual([])
})
test("impedance bounds check intent while physical impedance remains unverified", () => {
  const { circuit, bus } = fixture()
  bus.target_impedance = 50
  bus.target_impedance_min = 25
  bus.target_impedance_max = 75
  expect(violations(circuit)).toEqual([])
  expect(
    checkPcbRoutingConstraints(circuit).some(
      (e) =>
        e.type === "pcb_bus_routing_constraint_warning" &&
        e.routing_rule === "physical_impedance",
    ),
  ).toBe(true)
  bus.target_impedance = 80
  expect(
    violations(circuit).find((e) => e.routing_rule === "impedance_target")
      ?.target_impedance,
  ).toBe(80)
})
test("named and unnamed diagnostics never expose reference IDs", () => {
  const { circuit, bus } = fixture()
  bus.min_length = 25
  expect(violations(circuit)[0]!.message).toContain("DATA")
  bus.name = undefined
  for (const e of violations(circuit)) {
    expect(e.message).not.toContain(bus.source_bus_id)
    expect(e.message).not.toContain(e.source_trace_ids[0]!)
  }
})
test("capsule intervals detect a brief diagonal crossing without sampling", () => {
  const a = {
    a: { x: 0, y: 0 },
    b: { x: 100, y: 0 },
    width: 0.1,
    layer: "inner1",
  }
  const b = {
    a: { x: 50, y: -1 },
    b: { x: 50, y: 1 },
    width: 0.1,
    layer: "inner1",
  }
  expect(capsuleIntervals(a, b, 0.01).length).toBeGreaterThan(0)
})
test("branched routes cannot be used as trustworthy timing measurements", () => {
  const { circuit, a } = fixture()
  const source = circuit.find(
    (e) => e.type === "source_trace" && e.source_trace_id === a.id,
  )!
  if (source.type !== "source_trace") throw new Error("fixture source missing")
  const branch: PcbTrace = {
    ...a.trace,
    pcb_trace_id: "branch",
    route: [
      { route_type: "wire", x: 0, y: 0, width: 0.1, layer: "inner1" },
      { route_type: "wire", x: 0, y: 2, width: 0.1, layer: "inner1" },
    ],
  }
  expect(measureRoute(source, [a.trace, branch], circuit)).toBeUndefined()
})

test("reported centerline distances handle crossings, endpoints and disjoint collinear segments", () => {
  const segment = (x1: number, y1: number, x2: number, y2: number) => ({
    a: { x: x1, y: y1 },
    b: { x: x2, y: y2 },
    layer: "inner1",
    width: 0.1,
  })
  const horizontal = segment(0, 0, 2, 0)
  expect(segmentSeparation(horizontal, segment(1, -1, 1, 1))).toBe(0)
  expect(segmentSeparation(horizontal, segment(3, 1, 4, 1))).toBeCloseTo(
    Math.SQRT2,
    12,
  )
  expect(segmentSeparation(horizontal, segment(4, 0, 5, 0))).toBe(2)
  expect(segmentSeparation(horizontal, segment(1, 0.2, 3, 0.2))).toBeCloseTo(
    0.2,
    12,
  )
  const { circuit, bus, add } = fixture()
  const other = add("OTHER", 0.25)
  bus.pcb_spacing_to_other_signals = 0.4
  const error = violations(circuit).find(
    (e) => e.routing_rule === "pcb_spacing_to_other_signals",
  )!
  if (error.routing_rule !== "pcb_spacing_to_other_signals")
    throw new Error("Expected spacing rule")
  expect(error.actual_centerline_spacing).toBeCloseTo(0.25, 12)
  expect(error.minimum_centerline_spacing).toBe(0.4)
  expect(error.other_pcb_trace_id).toBe(other.trace.pcb_trace_id)
  expect(error.other_source_trace_id).toBe(other.id)
})
