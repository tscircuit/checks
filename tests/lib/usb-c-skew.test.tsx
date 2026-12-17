import { expect, test } from "bun:test"
import { Circuit } from "@tscircuit/core"
import { convertCircuitJsonToPcbSvg } from "circuit-to-svg"
import { checkPcbBusLengthSkew } from "../../lib/check-pcb-bus-length-skew"

async function renderPair() {
  const circuit = new Circuit()
  circuit.add(
    <board width={28} height={14} routingDisabled schematicDisabled>
      <chip
        name="J1"
        pcbX={-5.826}
        pinLabels={{ pin1: "DP2", pin2: "DM1", pin3: "DP1", pin4: "DM2" }}
        footprint={
          <footprint>
            <smtpad
              shape="rect"
              width={1}
              height={0.25}
              pcbY={-0.75}
              portHints={["pin1"]}
            />
            <smtpad
              shape="rect"
              width={1}
              height={0.25}
              pcbY={-0.25}
              portHints={["pin2"]}
            />
            <smtpad
              shape="rect"
              width={1}
              height={0.25}
              pcbY={0.25}
              portHints={["pin3"]}
            />
            <smtpad
              shape="rect"
              width={1}
              height={0.25}
              pcbY={0.75}
              portHints={["pin4"]}
            />
          </footprint>
        }
      />
      <chip name="U1" doNotPlace footprint="soic8" pcbX={8} />
      <trace
        name="DP"
        path={["J1.DP1", "J1.DP2", "U1.pin3"]}
        thickness={0.18}
        pcbPathRelativeTo="J1.DP2"
        pcbPaths={[
          [
            "J1.DP2",
            { x: 0.766, y: -0.75 },
            { x: 1.016, y: -0.5 },
            { x: 1.016, y: 0.0 },
            { x: 0.766, y: 0.25 },
            "J1.DP1",
          ],
          [
            "J1.DP2",
            { x: 1.186, y: -0.75 },
            { x: 1.736, y: -0.2 },
            { x: 10.226, y: -0.2 },
            { x: 10.661, y: -0.635 },
            "U1.pin3",
          ],
        ]}
      />
      <trace
        name="DM"
        path={["J1.DM1", "J1.DM2", "U1.pin2"]}
        thickness={0.18}
        pcbPathRelativeTo="J1.DM2"
        pcbPaths={[
          [
            "J1.DM2",
            { x: -0.766, y: 0.75 },
            { x: -1.016, y: 0.5 },
            { x: -1.016, y: 0.0 },
            { x: -0.766, y: -0.25 },
            "J1.DM1",
          ],
          [
            "J1.DM2",
            { x: 1.186, y: 0.75 },
            { x: 1.736, y: 0.2 },
            { x: 10.226, y: 0.2 },
            { x: 10.661, y: 0.635 },
            "U1.pin2",
          ],
        ]}
      />
      <differentialpair
        name="USB"
        positiveConnection="DP"
        negativeConnection="DM"
        maxLengthSkew={0.05}
      />
    </board>,
  )
  await circuit.renderUntilSettled()
  const json = circuit.getCircuitJson()
  const bus = json.find((e) => e.type === "source_bus")!
  // Supply the ordered hop metadata until core serializes multipoint pairs.
  const [positive_source_trace_id, negative_source_trace_id] =
    bus.source_trace_ids
  Object.assign(bus, {
    differential_pair: {
      positive_source_trace_id,
      negative_source_trace_id,
      coupled_hop_index: 1,
    },
  })
  const traces = json.filter((e) => e.type === "pcb_trace")
  expect(traces).toHaveLength(4)
  expect(traces[0]!.trace_length).toBeCloseTo(traces[2]!.trace_length!, 6)
  expect(traces[1]!.trace_length).toBeCloseTo(traces[3]!.trace_length!, 6)
  expect(traces[0]!.route[1]).toMatchObject({ x: -5.06, y: -0.75 })
  expect(traces[1]!.route[1]).toMatchObject({ x: -4.64, y: -0.75 })
  return json
}

test("USB-C ties and runs have equal totals but share copper only on D+", async () => {
  const json = await renderPair()
  expect(convertCircuitJsonToPcbSvg(json)).toMatchSvgSnapshot(import.meta.path)
  // D+ branches 0.766 mm from DP2. The DP1 path skips that distance twice.
  const errors = checkPcbBusLengthSkew(json)
  expect(errors).toHaveLength(1)
  expect(errors[0]!.actual_length_skew).toBeCloseTo(1.532, 6)
})
