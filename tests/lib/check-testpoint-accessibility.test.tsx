import type { AnyCircuitElement, PcbCourtyardPill } from "circuit-json"
import { normalizeFixtureSourcePorts } from "../fixtures/normalize-fixture-source-ports"
import { expect, test } from "bun:test"
import { convertCircuitJsonToPcbSvg } from "circuit-to-svg"
import { Circuit } from "tscircuit"
import { checkTestPointAccessibility } from "lib/check-testpoint-accessibility"
import { runAllPlacementChecks } from "lib/run-all-checks"

const componentWithCourtyard = (
  <chip
    name="U1"
    pcbX={0}
    pcbY={0}
    footprint={
      <footprint>
        <smtpad
          portHints={["pin1"]}
          shape="rect"
          pcbX={0}
          pcbY={0}
          width="1mm"
          height="1mm"
        />
        <courtyardrect width="6mm" height="4mm" />
      </footprint>
    }
    pinLabels={{ 1: ["A"] }}
  />
)

test("reports a test point inside another component's courtyard", async () => {
  const circuit = new Circuit({
    platform: { placementDrcChecksDisabled: true },
  })
  circuit.add(
    <board width="20mm" height="20mm" routingDisabled>
      {componentWithCourtyard}
      <testpoint
        name="TP1"
        footprintVariant="pad"
        padDiameter="1.2mm"
        pcbX={1}
        pcbY={0}
      />
    </board>,
  )

  await circuit.renderUntilSettled()
  const circuitJson = normalizeFixtureSourcePorts(circuit.getCircuitJson())
  const errors = checkTestPointAccessibility(circuitJson)

  expect(errors).toHaveLength(1)
  expect(errors[0]).toMatchObject({
    type: "pcb_placement_error",
    error_type: "pcb_placement_error",
    message:
      "Test point TP1 is not accessible because it is inside the courtyard of U1",
  })
  expect(
    convertCircuitJsonToPcbSvg([...circuitJson, ...errors], {
      shouldDrawErrors: true,
      showCourtyards: true,
    }),
  ).toMatchSvgSnapshot(import.meta.path)

  expect(
    (await runAllPlacementChecks(circuitJson)).some(
      (result) => result.message === errors[0].message,
    ),
  ).toBe(true)
})

test("allows a test point outside component courtyards", async () => {
  const circuit = new Circuit({
    platform: { placementDrcChecksDisabled: true },
  })
  circuit.add(
    <board width="20mm" height="20mm" routingDisabled>
      {componentWithCourtyard}
      <testpoint
        name="TP1"
        footprintVariant="pad"
        padDiameter="1.2mm"
        pcbX={4}
        pcbY={0}
      />
    </board>,
  )

  await circuit.renderUntilSettled()

  expect(
    checkTestPointAccessibility(
      normalizeFixtureSourcePorts(circuit.getCircuitJson()),
    ),
  ).toHaveLength(0)
})

test("allows a test point on the opposite PCB side", async () => {
  const circuit = new Circuit({
    platform: { placementDrcChecksDisabled: true },
  })
  circuit.add(
    <board width="20mm" height="20mm" routingDisabled>
      {componentWithCourtyard}
      <testpoint
        name="TP1"
        footprintVariant="pad"
        padDiameter="1.2mm"
        pcbX={1}
        pcbY={0}
        layer="bottom"
      />
    </board>,
  )

  await circuit.renderUntilSettled()

  expect(
    checkTestPointAccessibility(
      normalizeFixtureSourcePorts(circuit.getCircuitJson()),
    ),
  ).toHaveLength(0)
})

const createPillFixture = ({
  testPointCenter,
  testPointLayer = "top",
  pillWidth = 6,
  pillHeight = 4,
  pillRadius = 2,
  obstructorDoNotPlace = false,
}: {
  testPointCenter: { x: number; y: number }
  testPointLayer?: "top" | "bottom"
  pillWidth?: number
  pillHeight?: number
  pillRadius?: number
  obstructorDoNotPlace?: boolean
}): AnyCircuitElement[] => [
  {
    type: "source_component",
    source_component_id: "src_u1",
    name: "U1",
    ftype: "simple_chip",
  },
  {
    type: "pcb_component",
    pcb_component_id: "pcb_u1",
    source_component_id: "src_u1",
    center: { x: 0, y: 0 },
    width: pillWidth,
    height: pillHeight,
    layer: "top",
    rotation: 0,
    obstructs_within_bounds: true,
    ...(obstructorDoNotPlace ? { do_not_place: true } : {}),
  },
  {
    type: "pcb_courtyard_pill",
    pcb_courtyard_pill_id: "pill_u1",
    pcb_component_id: "pcb_u1",
    center: { x: 0, y: 0 },
    width: pillWidth,
    height: pillHeight,
    radius: pillRadius,
    layer: "top",
  } satisfies PcbCourtyardPill,
  {
    type: "source_component",
    source_component_id: "src_tp1",
    name: "TP1",
    ftype: "simple_test_point",
  },
  {
    type: "pcb_component",
    pcb_component_id: "pcb_tp1",
    source_component_id: "src_tp1",
    center: testPointCenter,
    width: 1.2,
    height: 1.2,
    layer: testPointLayer,
    rotation: 0,
    obstructs_within_bounds: true,
  },
]

test("reports a test point inside a horizontal pcb_courtyard_pill", async () => {
  const circuitJson = createPillFixture({ testPointCenter: { x: 2.2, y: 0 } })
  const errors = checkTestPointAccessibility(circuitJson)

  expect(errors).toHaveLength(1)
  expect(errors[0]).toMatchObject({
    type: "pcb_placement_error",
    pcb_placement_error_id: "testpoint_in_courtyard_pcb_tp1_pcb_u1",
    error_type: "pcb_placement_error",
    message:
      "Test point TP1 is not accessible because it is inside the courtyard of U1",
  })
  expect(
    (await runAllPlacementChecks(circuitJson)).some(
      (result) => result.message === errors[0]!.message,
    ),
  ).toBe(true)
})

test("reports a test point inside a vertical pcb_courtyard_pill", () => {
  const circuitJson = createPillFixture({
    testPointCenter: { x: 0, y: 2.2 },
    pillWidth: 4,
    pillHeight: 6,
    pillRadius: 2,
  })
  const errors = checkTestPointAccessibility(circuitJson)

  expect(errors).toHaveLength(1)
  expect(errors[0]!.pcb_placement_error_id).toBe(
    "testpoint_in_courtyard_pcb_tp1_pcb_u1",
  )
})

test("allows a test point in the empty corner outside a pcb_courtyard_pill arc", () => {
  // For width=6, height=4, radius=2: AABB corner is (3, 2), arc center is (1, 0).
  // Point (2.7, 1.7) is inside the AABB but distance to (1, 0) is sqrt(1.7^2 + 1.7^2) ~= 2.404 > 2.
  const circuitJson = createPillFixture({
    testPointCenter: { x: 2.7, y: 1.7 },
    pillWidth: 6,
    pillHeight: 4,
    pillRadius: 2,
  })

  expect(checkTestPointAccessibility(circuitJson)).toHaveLength(0)
})

test("allows a test point on the opposite layer of a pcb_courtyard_pill", () => {
  const circuitJson = createPillFixture({
    testPointCenter: { x: 1, y: 0 },
    testPointLayer: "bottom",
  })

  expect(checkTestPointAccessibility(circuitJson)).toHaveLength(0)
})

test("ignores courtyards belonging to do-not-place components", () => {
  const dnpPill = createPillFixture({
    testPointCenter: { x: 1, y: 0 },
    obstructorDoNotPlace: true,
  })
  expect(checkTestPointAccessibility(dnpPill)).toHaveLength(0)

  const populatedPill = createPillFixture({
    testPointCenter: { x: 1, y: 0 },
    obstructorDoNotPlace: false,
  })
  expect(checkTestPointAccessibility(populatedPill)).toHaveLength(1)

  const dnpRect: AnyCircuitElement[] = [
    ...dnpPill.filter((el) => el.type !== "pcb_courtyard_pill"),
    {
      type: "pcb_courtyard_rect",
      pcb_courtyard_rect_id: "rect_u1",
      pcb_component_id: "pcb_u1",
      center: { x: 0, y: 0 },
      width: 6,
      height: 4,
      ccw_rotation: 0,
      layer: "top",
    },
  ]
  expect(checkTestPointAccessibility(dnpRect)).toHaveLength(0)
})
