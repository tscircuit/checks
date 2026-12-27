import { expect, test } from "bun:test"
import { convertCircuitJsonToSchematicSvg } from "circuit-to-svg"
import { checkSchematicComponentExcessiveVerticalPadding } from "lib/check-schematic-component-excessive-vertical-padding"
import { Circuit } from "tscircuit"

test("does not warn about padding inside a library symbol", async () => {
  const circuit = new Circuit()
  circuit.add(
    <board width="30mm" height="20mm">
      <pinheader name="J1" pinCount={4} pcbX={-8} />
      <mosfet
        name="Q1"
        channelType="n"
        mosfetMode="enhancement"
        footprint="sot23"
      />
      <trace from=".J1 > .pin3" to=".Q1 > .gate" />
    </board>,
  )
  await circuit.renderUntilSettled()
  const circuitJson = circuit.getCircuitJson()

  // Layout picks the vertical MOSFET symbol, whose gate enters from the top.
  expect(
    circuitJson.find(
      (element) =>
        element.type === "schematic_component" &&
        element.symbol_name === "n_channel_e_mosfet_transistor_vert",
    ),
  ).toBeDefined()
  expect(checkSchematicComponentExcessiveVerticalPadding(circuitJson)).toEqual(
    [],
  )
  expect(
    convertCircuitJsonToSchematicSvg(circuitJson, { grid: true }),
  ).toMatchSvgSnapshot(import.meta.path, "vertical-mosfet-symbol")
})
