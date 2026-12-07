import { expect, test } from "bun:test"
import type { AnyCircuitElement } from "circuit-json"
import { convertCircuitJsonToPcbSvg } from "circuit-to-svg"
import { checkConnectorAccessibleOrientation } from "lib/check-connector-accessible-orientation"
import { Circuit } from "tscircuit"

/**
 * Land pattern of the top-entry 3-pin JST SH header BM03B-SRSS-TB, copied from
 * tscircuit's standard JST package (@tsci/tscircuit.standard-jst-programmer),
 * where it carries no insertionDirection. Only the part-name text is left out:
 * it sits where the warning label is drawn.
 */
const Bm03bSrssTbFootprint = (props: {
  insertionDirection?: "from_bottom"
}) => (
  <footprint {...props}>
    <smtpad
      portHints={[]}
      pcbX="-2.299843mm"
      pcbY="-1.2000103mm"
      width="1.1999976mm"
      height="1.7999964mm"
      shape="rect"
    />
    <smtpad
      portHints={[]}
      pcbX="2.299843mm"
      pcbY="-1.1997563mm"
      width="1.1999976mm"
      height="1.7999964mm"
      shape="rect"
    />
    <smtpad
      portHints={["pin1"]}
      pcbX="1.000125mm"
      pcbY="1.3250037mm"
      width="0.5999988mm"
      height="1.5500096mm"
      shape="rect"
    />
    <smtpad
      portHints={["pin2"]}
      pcbX="0.000127mm"
      pcbY="1.3250037mm"
      width="0.5999988mm"
      height="1.5500096mm"
      shape="rect"
    />
    <smtpad
      portHints={["pin3"]}
      pcbX="-0.999871mm"
      pcbY="1.3250037mm"
      width="0.5999988mm"
      height="1.5500096mm"
      shape="rect"
    />
    <silkscreenpath
      route={[
        { x: -1.500251, y: 2.026044 },
        { x: -2.800756, y: 2.026044 },
        { x: -2.799817, y: -0.037528 },
      ]}
    />
    <silkscreenpath
      route={[
        { x: -2.800756, y: -2.274151 },
        { x: 2.801137, y: -2.274151 },
      ]}
    />
    <silkscreenpath
      route={[
        { x: 1.500124, y: 2.062518 },
        { x: 2.800147, y: 2.062518 },
        { x: 2.800147, y: -0.037528 },
      ]}
    />
    <silkscreencircle pcbX="1.524mm" pcbY="2.3484967mm" radius="0.127mm" />
    <courtyardoutline
      outline={[
        { x: -3.159443, y: 2.73299 },
        { x: 3.131757, y: 2.73299 },
        { x: 3.131757, y: -2.51681 },
        { x: -3.159443, y: -2.51681 },
        { x: -3.159443, y: 2.73299 },
      ]}
    />
  </footprint>
)

/**
 * JST headers are made in a top-entry and a side-entry version. J1 and J2 are
 * top-entry headers that do not declare an insertionDirection: J1 uses the
 * stock footprint, J2 is the BM03B-SRSS-TB connector exactly as the standard
 * JST package defines it, which is how it sits on the board where this was
 * found. Each is warned about with a side-entry direction inferred from its
 * pads, although its cable plugs in from above the board.
 *
 * J3 is the control: the same land pattern declaring a side direction, so its
 * warning is real.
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
        manufacturerPartNumber="BM03B-SRSS-TB(LF)(SN)"
        supplierPartNumbers={{ jlcpcb: ["C160389"] }}
        footprint={<Bm03bSrssTbFootprint />}
        pcbX={0}
        pcbY={12}
      />
      <connector
        name="J3"
        standard="jst_sh"
        pinCount={3}
        footprint={<Bm03bSrssTbFootprint insertionDirection="from_bottom" />}
        pcbX={0}
        pcbY={0}
      />
      <pcbnotetext
        pcbX={0}
        pcbY={-16.6}
        text="J1 stock jst3_sh footprint"
        fontSize={0.8}
        anchorAlignment="center"
      />
      <pcbnotetext
        pcbX={0}
        pcbY={8.4}
        text="J2 BM03B-SRSS-TB, as on the board"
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
