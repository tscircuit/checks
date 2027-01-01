import { expect, test } from "bun:test"
import { Circuit } from "@tscircuit/core"
import { pcb_port_not_connected_error } from "circuit-json"
import { convertCircuitJsonToPcbSvg } from "circuit-to-svg"
import { runAllRoutingChecks } from "lib/run-all-checks"
import { getReadableNameForPort } from "lib/util/get-readable-names"

function groundPour(left: number, right: number) {
  return (
    <copperpour
      layer="bottom"
      connectsTo="net.GND"
      useThermalReliefs={false}
      outline={[
        { x: left, y: -3 },
        { x: right, y: -3 },
        { x: right, y: 3 },
        { x: left, y: 3 },
      ]}
    />
  )
}

type GroundBoardProps = { split?: boolean; viaOnly?: boolean }

export default function GroundBoard({
  split = true,
  viaOnly = false,
}: GroundBoardProps) {
  return (
    <board width={18} height={8} routeRemaining={false} schematicDisabled>
      <net name="GND" isGroundNet />
      <jumper name="J1" footprint="pinrow3" pcbX={-4} />
      <trace from="J1.1" to="net.GND" />
      <trace from="J1.2" to="net.GND" />
      <capacitor name="C15" capacitance="220nF" footprint="0603" pcbX={3} />
      <trace name="VCC" from="J1.3" to="C15.1" pcbStraightLine />
      {!viaOnly && <trace from="C15.2" to="net.GND" />}
      <via
        name="V1"
        pcbX={6}
        pcbY={0}
        outerDiameter={0.6}
        holeDiameter={0.3}
        connectsTo="net.GND"
      />
      <trace from="C15.2" to=".V1 > .top" pcbStraightLine />
      {groundPour(-8, split ? 0 : 8)}
      {split && groundPour(1, 8)}
      <pcbnotetext
        text="VCC"
        pcbX={0.4}
        pcbY={0.5}
        fontSize={0.3}
        color="#ffc0c0"
      />
      <pcbnotetext
        text="J1.1 + J1.2 GND"
        pcbX={-4}
        pcbY={-1.9}
        color="#71e2c0"
        fontSize={0.41}
      />
      {split && (
        <pcbnotetext
          text="C15.2 isolated GND"
          pcbX={4.5}
          pcbY={-1.9}
          color="#ffd16b"
          fontSize={0.41}
        />
      )}
    </board>
  )
}

async function render(props: GroundBoardProps = {}) {
  // Run the local checks once, independently of the version bundled with core.
  const circuit = new Circuit({ platform: { routingDrcChecksDisabled: true } })
  circuit.add(<GroundBoard {...props} />)
  await circuit.renderUntilSettled()
  const json = circuit.getCircuitJson()
  return { json, errors: await runAllRoutingChecks(json) }
}

test("one continuous bottom GND pour connects J1 to C15 through V1", async () => {
  const { errors } = await render({ split: false })
  expect(errors).toEqual([])
})

test("split GND pour with a trace from C15 to an isolated via", async () => {
  const { json, errors } = await render()
  expect(json.filter((e) => e.type === "pcb_copper_pour")).toHaveLength(2)
  expect(json.filter((e) => e.type === "pcb_via")).toHaveLength(1)
  expect(json.filter((e) => e.type === "pcb_trace")).toHaveLength(2)
  expect(
    convertCircuitJsonToPcbSvg([...json, ...errors], {
      width: 960,
      height: 500,
      showPcbNotes: true,
      showCourtyards: false,
      shouldDrawRatsNest: false,
      shouldDrawErrors: true,
      showErrorsInTextOverlay: true,
      includeVersion: false,
    }),
  ).toMatchSvgSnapshot(import.meta.path)
})

test("the split GND diagnostic identifies only C15.pin2", async () => {
  const { json, errors } = await render()
  expect(errors).toHaveLength(1)
  const error = pcb_port_not_connected_error.parse(errors[0])
  expect(
    error.pcb_port_ids.map((id) => getReadableNameForPort(json, id)),
  ).toEqual(["C15.pin2"])
  expect(error.message).toBe(
    "Port [C15.pin2] is on a disconnected copper pour for net [GND].",
  )
})

test("a pin assigned to GND only through the via is checked once", async () => {
  const { errors } = await render({ viaOnly: true })
  expect(errors).toHaveLength(1)
  expect(errors[0].message).toContain("C15.pin2")
  expect((await render({ split: false, viaOnly: true })).errors).toEqual([])
})
