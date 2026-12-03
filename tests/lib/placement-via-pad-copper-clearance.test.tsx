import { expect, test } from "bun:test"
import { cju } from "@tscircuit/circuit-json-util"
import { convertCircuitJsonToPcbSvg } from "circuit-to-svg"
import { Circuit } from "tscircuit"
import { checkViaPadClearance } from "../../lib/check-via-pad-clearance"
import { checkViasInPads } from "../../lib/check-vias-in-pads"
import { dedupePcbDrcErrors } from "../../lib/dedupe-pcb-drc-errors"
import {
  runAllChecks,
  runAllPlacementChecks,
  runAllRoutingChecks,
} from "../../lib/run-all-checks"
import { normalizeFixtureSourcePorts } from "../fixtures/normalize-fixture-source-ports"

const PlacementViaPadComparison = () => (
  <board width="22mm" height="10mm" layers={4} routingDisabled>
    <resistor
      name="R1"
      resistance="1k"
      footprint="0603"
      pcbX={-7}
      pcbY={0}
      pcbRotation={90}
    />
    <trace from=".R1 > .pin1" to="net.SIG1" />
    <trace from=".R1 > .pin2" to="net.GND" />
    <via
      name="V_DIFF_NET"
      pcbX={-6.5}
      pcbY={-1.4}
      fromLayer="top"
      toLayer="bottom"
      outerDiameter="0.6mm"
      holeDiameter="0.3mm"
      connectsTo="net.GND"
    />
    <pcbnotetext
      text="Diff-net corner overlap"
      fontSize="0.25mm"
      pcbX={-7}
      pcbY={3.2}
    />

    <resistor
      name="R2"
      resistance="1k"
      footprint="0603"
      pcbX={0}
      pcbY={0}
      pcbRotation={90}
    />
    <trace from=".R2 > .pin1" to="net.SIG2" />
    <trace from=".R2 > .pin2" to="net.GND" />
    <via
      name="V_SAME_NET"
      pcbX={0.5}
      pcbY={1.4}
      fromLayer="top"
      toLayer="bottom"
      outerDiameter="0.6mm"
      holeDiameter="0.3mm"
      connectsTo="net.GND"
    />
    <pcbnotetext
      text="Same-net corner overlap"
      fontSize="0.25mm"
      pcbX={0}
      pcbY={3.2}
    />

    <resistor
      name="R3"
      resistance="1k"
      footprint="0603"
      pcbX={7}
      pcbY={0}
      pcbRotation={90}
    />
    <trace from=".R3 > .pin1" to="net.SIG3" />
    <trace from=".R3 > .pin2" to="net.GND" />
    <via
      name="V_BLIND_INNER"
      pcbX={7.5}
      pcbY={-1.4}
      fromLayer="inner1"
      toLayer="bottom"
      outerDiameter="0.6mm"
      holeDiameter="0.3mm"
      connectsTo="net.GND"
    />
    <pcbnotetext
      text="Blind inner1-bottom via"
      fontSize="0.25mm"
      pcbX={7}
      pcbY={3.2}
    />
  </board>
)

test("placement checks catch different-net via copper overlap while allowing same-net and disjoint-layer vias", async () => {
  const circuit = new Circuit({
    platform: { placementDrcChecksDisabled: true },
  })
  circuit.add(<PlacementViaPadComparison />)
  await circuit.renderUntilSettled()

  const circuitJson = normalizeFixtureSourcePorts(circuit.getCircuitJson())
  expect(checkViasInPads(circuitJson)).toEqual([])

  const placementErrors = await runAllPlacementChecks(circuitJson)
  expect(placementErrors).toHaveLength(1)
  expect(placementErrors).toEqual(checkViaPadClearance(circuitJson))
  expect(placementErrors[0]).toMatchObject({
    type: "pcb_pad_pad_clearance_error",
    error_type: "pcb_pad_pad_clearance_error",
  })
  expect(placementErrors[0]?.message).toContain("R1.pin1")

  expect(
    convertCircuitJsonToPcbSvg([...circuitJson, ...placementErrors], {
      shouldDrawErrors: true,
      showErrorsInTextOverlay: true,
    }),
  ).toMatchSvgSnapshot(import.meta.path)
})

test("unrouted manual via connected through via port trace is treated as same-net", async () => {
  const sameNetCircuit = new Circuit({
    platform: { placementDrcChecksDisabled: true },
  })
  sameNetCircuit.add(
    <board width="10mm" height="10mm" routingDisabled>
      <resistor
        name="R1"
        resistance="1k"
        footprint="0603"
        pcbX={0}
        pcbY={0}
        pcbRotation={90}
      />
      <trace from=".R1 > .pin1" to="net.SIG" />
      <trace from=".R1 > .pin2" to="net.GND" />
      <via
        name="V_GND_PORT"
        pcbX={0.5}
        pcbY={1.4}
        fromLayer="top"
        toLayer="bottom"
        outerDiameter="0.6mm"
        holeDiameter="0.3mm"
      />
      <trace from=".V_GND_PORT > .top" to="net.GND" />
    </board>,
  )
  await sameNetCircuit.renderUntilSettled()
  const sameNetJson = normalizeFixtureSourcePorts(
    sameNetCircuit.getCircuitJson(),
  )
  expect(await runAllPlacementChecks(sameNetJson)).toEqual([])

  const diffNetCircuit = new Circuit({
    platform: { placementDrcChecksDisabled: true },
  })
  diffNetCircuit.add(
    <board width="10mm" height="10mm" routingDisabled isViaInPadAllowed>
      <resistor
        name="R1"
        resistance="1k"
        footprint="0603"
        pcbX={0}
        pcbY={0}
        pcbRotation={90}
      />
      <trace from=".R1 > .pin1" to="net.SIG" />
      <trace from=".R1 > .pin2" to="net.GND" />
      <via
        name="V_GND_PORT"
        pcbX={0.5}
        pcbY={-1.4}
        fromLayer="top"
        toLayer="bottom"
        outerDiameter="0.6mm"
        holeDiameter="0.3mm"
      />
      <trace from=".V_GND_PORT > .top" to="net.GND" />
    </board>,
  )
  await diffNetCircuit.renderUntilSettled()
  const diffNetJson = normalizeFixtureSourcePorts(
    diffNetCircuit.getCircuitJson(),
  )
  expect(checkViasInPads(diffNetJson)).toEqual([])
  const diffNetErrors = await runAllPlacementChecks(diffNetJson)
  expect(diffNetErrors).toHaveLength(1)
  expect(diffNetErrors[0]?.message).toContain("R1.pin1")
})

test("blind top-to-inner1 via still flags top SMD pad conflict", async () => {
  const circuit = new Circuit({
    platform: { placementDrcChecksDisabled: true },
  })
  circuit.add(
    <board width="10mm" height="10mm" layers={4} routingDisabled>
      <resistor
        name="R1"
        resistance="1k"
        footprint="0603"
        pcbX={0}
        pcbY={0}
        pcbRotation={90}
      />
      <trace from=".R1 > .pin1" to="net.SIG" />
      <trace from=".R1 > .pin2" to="net.GND" />
      <via
        name="V_BLIND_TOP"
        pcbX={0.5}
        pcbY={-1.4}
        fromLayer="top"
        toLayer="inner1"
        outerDiameter="0.6mm"
        holeDiameter="0.3mm"
        connectsTo="net.GND"
      />
    </board>,
  )
  await circuit.renderUntilSettled()
  const circuitJson = normalizeFixtureSourcePorts(circuit.getCircuitJson())
  const placementErrors = await runAllPlacementChecks(circuitJson)
  expect(placementErrors).toHaveLength(1)
  expect(placementErrors[0]?.message).toContain("R1.pin1")
})

test("runAllChecks and dedupePcbDrcErrors deduplicate via-pad clearance without dropping distinct conflicts", async () => {
  const circuit = new Circuit({
    platform: { placementDrcChecksDisabled: true },
  })
  circuit.add(
    <board width="10mm" height="10mm" routingDisabled>
      <resistor
        name="R1"
        resistance="1k"
        footprint="0603"
        pcbX={0}
        pcbY={0}
        pcbRotation={90}
      />
      <trace from=".R1 > .pin1" to="net.SIG" />
      <trace from=".R1 > .pin2" to="net.GND" />
      <via
        name="V_RIGHT"
        pcbX={0.5}
        pcbY={-1.4}
        fromLayer="top"
        toLayer="bottom"
        outerDiameter="0.6mm"
        holeDiameter="0.3mm"
        connectsTo="net.GND"
      />
      <via
        name="V_LEFT"
        pcbX={-0.5}
        pcbY={-1.4}
        fromLayer="top"
        toLayer="bottom"
        outerDiameter="0.6mm"
        holeDiameter="0.3mm"
        connectsTo="net.GND"
      />
    </board>,
  )
  await circuit.renderUntilSettled()
  const circuitJson = normalizeFixtureSourcePorts(circuit.getCircuitJson())

  const placementErrors = await runAllPlacementChecks(circuitJson)
  const routingErrors = await runAllRoutingChecks(circuitJson)
  const allErrors = await runAllChecks(circuitJson)
  const combinedDeduped = dedupePcbDrcErrors([
    ...placementErrors,
    ...routingErrors,
  ])

  const expectedClearanceErrors = checkViaPadClearance(circuitJson)
  expect(expectedClearanceErrors).toHaveLength(2)
  expect(placementErrors).toEqual(expectedClearanceErrors)
  expect(cju(allErrors).pcb_pad_pad_clearance_error.list()).toEqual(
    expectedClearanceErrors,
  )
  expect(cju(combinedDeduped).pcb_pad_pad_clearance_error.list()).toEqual(
    expectedClearanceErrors,
  )
})
