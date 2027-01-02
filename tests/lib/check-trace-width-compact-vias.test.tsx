import { expect, test } from "bun:test"
import { Circuit } from "@tscircuit/core"
import { checkSourceTracesMatchPcbTraceThickness as check } from "lib/check-source-traces-match-pcb-trace-thickness"
import { runAllRoutingChecks } from "lib/run-all-checks"
import { renderMixedWidthNetWarnings } from "../fixtures/mixed-width-net"

async function compactViaFixture() {
  const circuit = new Circuit({ platform: { routingDrcChecksDisabled: true } })
  circuit.add(
    <board width={16} height={10} routingDisabled schematicDisabled>
      {(["top", "bottom"] as const).map((layer, i) => (
        <chip
          key={layer}
          name={i === 0 ? "TX" : "RX"}
          pcbX={i === 0 ? -5 : 5}
          layer={layer}
          pinLabels={{ pin1: "DATA" }}
          footprint={
            <footprint>
              <smtpad
                pcbX={0}
                pcbY={0}
                portHints={["pin1"]}
                width={1}
                height={1}
                shape="rect"
              />
            </footprint>
          }
        />
      ))}
      <trace
        from=".TX > .pin1"
        to=".RX > .pin1"
        thickness={0.5}
        pcbPathRelativeTo=".TX > .pin1"
        pcbPath={[
          { x: 5, y: 0, via: true, fromLayer: "top", toLayer: "bottom" },
        ]}
      />
    </board>,
  )
  await circuit.renderUntilSettled()
  const circuitJson = circuit.getCircuitJson()
  const trace = circuitJson.find((e) => e.type === "pcb_trace")!
  const [start, via, end] = trace.route
  if (
    start.route_type !== "wire" ||
    via.route_type !== "via" ||
    end.route_type !== "wire"
  ) {
    throw new Error("Expected a single via between two pads")
  }
  return { circuitJson, trace, start, via, end }
}

test("compact and explicit via endpoints give the same width warning", async () => {
  const { circuitJson, trace, start, via, end } = await compactViaFixture()
  expect(check(circuitJson)).toEqual([])
  start.width = 0.2
  end.width = 0.3
  const original = structuredClone(trace.route)
  const warnings = check(circuitJson)
  expect(trace.route).toEqual(original)
  expect(warnings).toHaveLength(1)
  expect(warnings[0].center).toEqual({ x: -2, y: 0 })
  expect(warnings[0].message).toContain("requested: 0.5mm, actual: 0.2mm")
  const routing = await runAllRoutingChecks(circuitJson)
  expect(routing.filter((e) => e.type === "pcb_trace_warning")).toEqual(
    warnings,
  )
  trace.route = [
    start,
    {
      route_type: "wire",
      x: via.x,
      y: via.y,
      layer: start.layer,
      width: start.width,
    },
    via,
    {
      route_type: "wire",
      x: via.x,
      y: via.y,
      layer: end.layer,
      width: end.width,
    },
    end,
  ]
  expect(check(circuitJson)).toEqual(warnings)
  expect(renderMixedWidthNetWarnings(circuitJson, warnings)).toMatchSvgSnapshot(
    import.meta.path,
  )
})

test("the outgoing segment uses the bottom wire width and end pad allowance", async () => {
  const { circuitJson, via, end } = await compactViaFixture()
  end.width = 0.2
  expect(check(circuitJson).map((w) => w.center)).toEqual([{ x: 2, y: 0 }])
  // 0.8 mm to the endpoint: 0.5 mm in the pad and 0.3 mm of escape.
  via.x = 4.2
  expect(check(circuitJson)).toEqual([])
  expect(check(circuitJson, { maxPadNeckdownLength: 0 })).toHaveLength(1)
})

test("no width is inferred for zero-length or off-layer via contacts", async () => {
  const { circuitJson, start, via, end } = await compactViaFixture()
  start.width = 0.2
  end.width = 0.2
  via.x = start.x
  via.to_layer = "top"
  expect(check(circuitJson, { maxPadNeckdownLength: 0 })).toEqual([])
})
