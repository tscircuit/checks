import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { gunzipSync } from "node:zlib"
import type { AnyCircuitElement } from "circuit-json"
import { convertCircuitJsonToPcbSvg } from "circuit-to-svg"
import { checkPcbTraceSelfShorts } from "../../index"

test("DDR clock pair routed by tscircuit/core: CK_N_TRUNK bends into its own via", () => {
  const circuit = JSON.parse(
    gunzipSync(
      readFileSync(
        new URL("../assets/ddr-clock-pair.circuit.json.gz", import.meta.url),
      ),
    ).toString(),
  ) as AnyCircuitElement[]
  const errors = checkPcbTraceSelfShorts(circuit)
  const drawing = [...circuit, ...errors]
  // The whole cut, then the CK_N via near U4 where the rule reports the short.
  for (const [name, width, height, viewport] of [
    [
      "ddr-clock-pair-self-short",
      1400,
      700,
      { minX: -0.6, minY: -3.7, maxX: 14.4, maxY: 3.7 },
    ],
    [
      "ddr-clock-pair-ck-n-via",
      800,
      800,
      { minX: 12.4, minY: 1.6, maxX: 13.5, maxY: 2.7 },
    ],
  ] as const) {
    expect(
      convertCircuitJsonToPcbSvg(drawing, {
        width,
        height,
        shouldDrawErrors: true,
        showErrorsInTextOverlay: true,
        viewport,
      }),
    ).toMatchSvgSnapshot(import.meta.path, name)
  }
  // Reproduces the false positive on main: the bend is the via's own entry.
  expect(errors.map((error) => error.message)).toEqual([
    'PCB trace "CK_N_TRUNK" shorts to itself, bypassing part of its length-matched route',
  ])
})
