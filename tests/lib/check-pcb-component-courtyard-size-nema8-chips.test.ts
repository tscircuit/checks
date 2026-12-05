import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { gunzipSync } from "node:zlib"
import type { AnyCircuitElement } from "circuit-json"
import { convertCircuitJsonToPcbSvg } from "circuit-to-svg"
import { applyToPoints, compose, scale, translate } from "transformation-matrix"
import { checkPcbComponentCourtyardSize } from "../../lib/check-pcb-component-courtyard-size"
import { runAllPlacementChecks } from "../../lib/run-all-checks"

// Independent package data, NOT dimensions inferred from the saved courtyards.
// Points are already in right-handed board-world mm (+X right, +Y top), viewed
// from above. The old bottom-side placements need no extra viewer reflection.
const chips = [
  {
    name: "U_DRV",
    // TMC2209 rev1.09 pp83-84: D=E=5.00 nominal, edge tolerance aaa=0.10.
    // Use a conservative 5.20 square (0.10 allowance at each edge), NOT a
    // claimed datasheet D/E maximum; the table has no D/E max entry.
    // https://www.analog.com/media/en/technical-documentation/data-sheets/TMC2209_Datasheet_rev1.09.pdf
    body: [
      { x: -2.6, y: -3.1 },
      { x: 2.6, y: -3.1 },
      { x: 2.6, y: 2.1 },
      { x: -2.6, y: 2.1 },
    ],
  },
  {
    name: "U_MCU",
    // WCH CH32X035 datasheet v2.2 section 4.5, PDF p39: QFN20 3.0 +/-0.1.
    // Manufacturer-authored original, hosted by LCSC:
    // https://datasheet.lcsc.com/datasheet/pdf/2de8c5fa0d5ee2f0b9ab06a046df6bd7.pdf
    body: [
      { x: 4.05, y: -1.55 },
      { x: 7.15, y: -1.55 },
      { x: 7.15, y: 1.55 },
      { x: 4.05, y: 1.55 },
    ],
  },
  {
    name: "U_TEMP",
    // TI TMP102, DRL0006A drawing 4223266/F: molded-body max 1.30 x 1.70.
    // These dimensioned body limits exclude the drawing's mold-flash allowance.
    // https://www.ti.com/lit/ds/symlink/tmp102.pdf
    body: [
      { x: -3.65, y: 2.65 },
      { x: -2.35, y: 2.65 },
      { x: -2.35, y: 4.35 },
      { x: -3.65, y: 4.35 },
    ],
  },
  {
    name: "U_ENC",
    // MagnTek MT6701 rev1.8 p35, QFN16 Dmax=Emax=3.10 (not the SOP8).
    // https://www.magntek.com.cn/upload/pdf/202407/MT6701_Rev.1.8.pdf
    body: [
      { x: -1.55, y: -1.55 },
      { x: 1.55, y: -1.55 },
      { x: 1.55, y: 1.55 },
      { x: -1.55, y: 1.55 },
    ],
  },
  {
    name: "U_USB_ESD",
    // ST USBLC6-2 DS4260 rev7 p12: Emax=1.75, Dmax=3.05.
    // Local body X=E, Y=D; bottom 90-degree placement makes world X=D, Y=E.
    // https://www.st.com/resource/en/datasheet/usblc6-2.pdf
    body: [
      { x: -1.525, y: 6.325 },
      { x: 1.525, y: 6.325 },
      { x: 1.525, y: 8.075 },
      { x: -1.525, y: 8.075 },
    ],
  },
  {
    name: "U_3V3",
    // HEERMICR HT75xx-1 v1.0 p11: SOT23-3 Dmax=3.10, E1max=1.50.
    // This is the board's HEERMICR part, not Holtek's SOT89 HT7533.
    // Local X=E1, Y=D; bottom 90 degrees makes world X=D, Y=E1.
    // https://jlc-prod-smt.oss-eu-central-1.aliyuncs.com/smtDataManualFile/8756404359351406592-C49374775.pdf
    body: [
      { x: 6.525, y: 2.87 },
      { x: 9.625, y: 2.87 },
      { x: 9.625, y: 4.37 },
      { x: 6.525, y: 4.37 },
    ],
  },
]

test("six real NEMA8 chips detect undersized imported courtyards and accept containing courtyards", async () => {
  // Use the entire original v1.0.53 board, including all pads, nets and routes.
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
  const placements = chips.map(({ name, body }) => {
    const source = circuit.find(
      (element) => element.type === "source_component" && element.name === name,
    )
    if (source?.type !== "source_component") throw new Error(`Missing ${name}`)
    const chip = circuit.find(
      (element) =>
        element.type === "pcb_component" &&
        element.source_component_id === source.source_component_id,
    )
    if (chip?.type !== "pcb_component") throw new Error(`Missing ${name} PCB`)
    const courtyard = circuit.find(
      (element) =>
        element.type === "pcb_courtyard_outline" &&
        element.pcb_component_id === chip.pcb_component_id,
    )
    if (courtyard?.type !== "pcb_courtyard_outline")
      throw new Error(`Missing ${name} courtyard`)
    chip.body_outline = body
    circuit.push({
      type: "pcb_fabrication_note_path",
      pcb_fabrication_note_path_id: `body_${name}`,
      pcb_component_id: chip.pcb_component_id,
      layer: chip.layer,
      route: [...body, body[0]],
      stroke_width: 0.08,
    })
    return { name, body, chip, courtyard }
  })

  // The old regulator and ESD courtyards are genuinely too narrow; the other
  // four contain their independent bodies despite different rotations/sides.
  const warnings = checkPcbComponentCourtyardSize(circuit)
  expect(warnings.map((warning) => warning.message)).toEqual([
    expect.stringContaining("U_USB_ESD"),
    expect.stringContaining("U_3V3"),
  ])
  expect(warnings[0].outside_area_mm2).toBeCloseTo(1.0815, 6)
  expect(warnings[1].outside_area_mm2).toBeCloseTo(0.1974, 6)
  const placementWarnings = await runAllPlacementChecks(circuit)
  expect(
    placementWarnings.filter(
      (warning) => warning.type === "pcb_component_courtyard_size_warning",
    ),
  ).toEqual(warnings)
  expect(
    convertCircuitJsonToPcbSvg(circuit, {
      layer: "bottom",
      showCourtyards: true,
    }),
  ).toMatchSvgSnapshot(
    import.meta.path,
    "check-pcb-component-courtyard-size-nema8-chips-original-bottom",
  )

  // Test-only courtyard repairs contain the body AND existing lands. This is
  // size validation, not a placement-clearance approval for this old layout.
  const esd = placements.find(({ name }) => name === "U_USB_ESD")!
  esd.courtyard.outline = [
    { x: -1.625, y: 5.4149 },
    { x: 1.625, y: 5.4149 },
    { x: 1.625, y: 8.9851 },
    { x: -1.625, y: 8.9851 },
  ]
  const regulator = placements.find(({ name }) => name === "U_3V3")!
  regulator.courtyard.outline = [
    { x: 6.425, y: 2.02 },
    { x: 9.725, y: 2.02 },
    { x: 9.725, y: 5.22 },
    { x: 6.425, y: 5.22 },
  ]
  expect(checkPcbComponentCourtyardSize(circuit)).toEqual([])
  expect(
    convertCircuitJsonToPcbSvg(circuit, {
      layer: "bottom",
      showCourtyards: true,
    }),
  ).toMatchSvgSnapshot(
    import.meta.path,
    "check-pcb-component-courtyard-size-nema8-chips-repaired-bottom",
  )

  // Positive controls: each of the six chips must warn when its own courtyard
  // is deliberately reduced to 90% of the declared body's width and height.
  // Otherwise an ignored package/placement could make the passing cases vacuous.
  for (const { name, body, chip, courtyard } of placements) {
    const containingOutline = courtyard.outline
    const boardToInsetCourtyardTransform = compose(
      translate(chip.center.x, chip.center.y),
      scale(0.9),
      translate(-chip.center.x, -chip.center.y),
    )
    courtyard.outline = applyToPoints(boardToInsetCourtyardTransform, body)
    const undersizedWarnings = checkPcbComponentCourtyardSize(circuit)
    expect(undersizedWarnings).toHaveLength(1)
    expect(undersizedWarnings[0].message).toContain(name)
    expect(undersizedWarnings[0].outside_area_mm2).toBeGreaterThan(0.01)
    courtyard.outline = containingOutline
  }
  expect(checkPcbComponentCourtyardSize(circuit)).toEqual([])
})
