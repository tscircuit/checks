import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { gunzipSync } from "node:zlib"
import type { AnyCircuitElement } from "circuit-json"
import { convertCircuitJsonToPcbSvg } from "circuit-to-svg"
import { checkPcbComponentCourtyardSize } from "../../lib/check-pcb-component-courtyard-size"
import { runAllPlacementChecks } from "../../lib/run-all-checks"

// Full v1.0.53 export of https://tscircuit.com/ShiboSoftwareDev/nema8-20mm-dual-usbc-stepper-controller
// Retain all original records; supplement only the independently verified body below.
test("the full NEMA8 fixture warns for the pad-only TVS courtyard and accepts its repair", async () => {
  const circuit = JSON.parse(
    gunzipSync(
      readFileSync(
        new URL(
          "../assets/nema8-courtyard-v1.0.53.circuit.json.gz",
          import.meta.url,
        ),
      ),
    ).toString(),
  ) as AnyCircuitElement[]
  const source = circuit.find(
    (element) =>
      element.type === "source_component" && element.name === "D_VM_TVS",
  )
  if (source?.type !== "source_component") throw new Error("Missing real TVS")
  const tvs = circuit.find(
    (element) =>
      element.type === "pcb_component" &&
      element.source_component_id === source.source_component_id,
  )
  if (tvs?.type !== "pcb_component")
    throw new Error("Missing real TVS placement")

  // The historical build contains no body metadata. Neither copper pads nor
  // an arbitrary supplier courtyard is a substitute for manufacturer limits.
  expect(checkPcbComponentCourtyardSize(circuit)).toEqual([])

  // FUXINSEMI SMAJ drawing p1: maximum molded body 4.50 x 3.00 mm.
  // https://atta.szlcsc.com/upload/public/pdf/source/20201023/C908195_37902766E86D5E1EA357B63C628FE5CE.pdf
  // This board-world envelope supplements the exact, otherwise unedited
  // full fixture at TVS center (-0.3, 3.5), bottom, 180 degrees.
  tvs.body_outline = [
    { x: -2.55, y: 2 },
    { x: 1.95, y: 2 },
    { x: 1.95, y: 5 },
    { x: -2.55, y: 5 },
  ]
  const warnings = checkPcbComponentCourtyardSize(circuit)
  expect(warnings).toHaveLength(1)
  expect(warnings[0].message).toContain("D_VM_TVS")
  expect(warnings[0].outside_area_mm2).toBeCloseTo(5.7591, 6)
  const placement = await runAllPlacementChecks(circuit)
  expect(
    placement.filter(
      (result) => result.type === "pcb_component_courtyard_size_warning",
    ),
  ).toHaveLength(1)

  // Draw the manufacturer's body as an annotation so the snapshot makes the
  // missing physical extent visible independently of the narrow courtyard.
  circuit.push({
    type: "pcb_fabrication_note_path",
    pcb_fabrication_note_path_id: "body",
    pcb_component_id: tvs.pcb_component_id,
    layer: "bottom",
    route: [...tvs.body_outline, tvs.body_outline[0]],
    stroke_width: 0.1,
  })
  expect(
    convertCircuitJsonToPcbSvg(circuit, {
      layer: "bottom",
      showCourtyards: true,
    }),
  ).toMatchSvgSnapshot(import.meta.path)

  // Correct stepped reserve, at the old center: body plus existing lands,
  // without requiring the empty corners of a large rectangular courtyard.
  const court = circuit.find(
    (element) =>
      element.type === "pcb_courtyard_outline" &&
      element.pcb_component_id === tvs.pcb_component_id,
  )
  if (court?.type !== "pcb_courtyard_outline")
    throw new Error("Missing TVS courtyard")
  court.outline = [
    { x: -2.65, y: 1.9 },
    { x: 2.05, y: 1.9 },
    { x: 2.05, y: 2.6399 },
    { x: 2.9424, y: 2.6399 },
    { x: 2.9424, y: 4.3601 },
    { x: 2.05, y: 4.3601 },
    { x: 2.05, y: 5.1 },
    { x: -2.65, y: 5.1 },
    { x: -2.65, y: 4.3601 },
    { x: -3.5424, y: 4.3601 },
    { x: -3.5424, y: 2.6399 },
    { x: -2.65, y: 2.6399 },
  ]
  expect(checkPcbComponentCourtyardSize(circuit)).toEqual([])
})
