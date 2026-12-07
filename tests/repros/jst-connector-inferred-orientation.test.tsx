import { expect, test } from "bun:test"
import type { AnyCircuitElement } from "circuit-json"
import { convertCircuitJsonToPcbSvg } from "circuit-to-svg"
import { checkConnectorAccessibleOrientation } from "lib/check-connector-accessible-orientation"
import { Circuit } from "tscircuit"

/** Land pattern of a 3-pin, 1 mm pitch JST SH header: three contacts and two mounting pads. */
const JstSh3Footprint = (props: { insertionDirection?: "from_bottom" }) => (
  <footprint {...props}>
    <smtpad
      portHints={["pin1"]}
      pcbX={1}
      pcbY={1.325}
      width={0.6}
      height={1.55}
      shape="rect"
    />
    <smtpad
      portHints={["pin2"]}
      pcbX={0}
      pcbY={1.325}
      width={0.6}
      height={1.55}
      shape="rect"
    />
    <smtpad
      portHints={["pin3"]}
      pcbX={-1}
      pcbY={1.325}
      width={0.6}
      height={1.55}
      shape="rect"
    />
    <smtpad
      portHints={[]}
      pcbX={-2.3}
      pcbY={-1.2}
      width={1.2}
      height={1.8}
      shape="rect"
    />
    <smtpad
      portHints={[]}
      pcbX={2.3}
      pcbY={-1.2}
      width={1.2}
      height={1.8}
      shape="rect"
    />
  </footprint>
)

/**
 * JST headers are made in a top-entry and a side-entry version. J1 and J2 are
 * top-entry headers that do not declare an insertionDirection: J1 uses the
 * stock footprint, J2 a part's own land pattern. Each is warned about with a
 * side-entry direction inferred from its pads, although its cable plugs in from
 * above the board.
 *
 * J3 is the control: it declares its direction, so its warning is real.
 *
 * The connectors are stacked so each warning label gets its own line.
 */
test("repro: JST connectors without insertionDirection are warned about with an inferred side-entry direction", async () => {
  const circuit = new Circuit()
  circuit.add(
    <board width="20mm" height="36mm" routingDisabled>
      <connector
        name="J1"
        standard="jst_sh"
        pinCount={3}
        footprint="jst3_sh"
        pcbX={0}
        pcbY={-13}
      />
      <connector
        name="J2"
        standard="jst_sh"
        pinCount={3}
        footprint={<JstSh3Footprint />}
        pcbX={0}
        pcbY={13}
      />
      <connector
        name="J3"
        standard="jst_sh"
        pinCount={3}
        footprint={<JstSh3Footprint insertionDirection="from_bottom" />}
        pcbX={0}
        pcbY={0}
      />
      <pcbnotetext
        pcbX={0}
        pcbY={-16.6}
        text="J1 stock footprint"
        fontSize={0.8}
        anchorAlignment="center"
      />
      <pcbnotetext
        pcbX={0}
        pcbY={9.4}
        text="J2 own land pattern"
        fontSize={0.8}
        anchorAlignment="center"
      />
      <pcbnotetext
        pcbX={0}
        pcbY={-3.6}
        text="J3 declares from_bottom"
        fontSize={0.8}
        anchorAlignment="center"
      />
    </board>,
  )

  await circuit.renderUntilSettled()
  // The rendered circuit already carries the warnings of the checks version
  // bundled with tscircuit. Drop them so only this repository's check is shown.
  const circuitJson = (circuit.getCircuitJson() as AnyCircuitElement[]).filter(
    (element) =>
      element.type !== "pcb_connector_not_in_accessible_orientation_warning",
  )

  const warnings = checkConnectorAccessibleOrientation(circuitJson)

  expect(warnings.map((warning) => warning.message)).toMatchInlineSnapshot(`
    [
      "J1 is inferred to face y+ from its cable insertion center because no explicit footprint insertionDirection is defined, but should face y- so the connector is accessible from the board edge. Set insertionDirection on the <footprint> to specify the actual direction in the footprint's unrotated orientation; for example, <footprint insertionDirection="from_above"> for a connector accessed from above the PCB (+Z).",
      "J2 is inferred to face y- from its cable insertion center because no explicit footprint insertionDirection is defined, but should face y+ so the connector is accessible from the board edge. Set insertionDirection on the <footprint> to specify the actual direction in the footprint's unrotated orientation; for example, <footprint insertionDirection="from_above"> for a connector accessed from above the PCB (+Z).",
      "J3 is facing y- but should face x- so the connector is accessible from the board edge",
    ]
  `)

  // Draw each warning with the short label the PCB viewer shows for it. The
  // full messages asserted above are longer than the image is wide.
  const warningsForDrawing = warnings.map((warning) => ({
    ...warning,
    message: `Connector faces ${warning.facing_direction}; expected ${warning.recommended_facing_direction}`,
  }))

  expect(
    convertCircuitJsonToPcbSvg([...circuitJson, ...warningsForDrawing], {
      shouldDrawErrors: true,
      shouldDrawWarnings: true,
    }),
  ).toMatchSvgSnapshot(import.meta.path)
})
