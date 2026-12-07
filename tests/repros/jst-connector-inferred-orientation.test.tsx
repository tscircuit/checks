import { expect, test } from "bun:test"
import type { AnyCircuitElement, PcbComponent } from "circuit-json"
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
 */
test("repro: JST connectors without insertionDirection are warned about with an inferred side-entry direction", async () => {
  const circuit = new Circuit()
  circuit.add(
    <board width="30mm" height="16mm" routingDisabled>
      <connector
        name="J1"
        standard="jst_sh"
        pinCount={3}
        footprint="jst3_sh"
        pcbX={-9}
        pcbY={-4}
      />
      <connector
        name="J2"
        standard="jst_sh"
        pinCount={3}
        footprint={<JstSh3Footprint />}
        pcbX={0}
        pcbY={-4}
        pcbRotation={180}
      />
      <connector
        name="J3"
        standard="jst_sh"
        pinCount={3}
        footprint={<JstSh3Footprint insertionDirection="from_bottom" />}
        pcbX={9}
        pcbY={4}
      />
      <pcbnotetext
        pcbX={-9}
        pcbY={-7.2}
        text="J1 stock footprint"
        fontSize={0.7}
        anchorAlignment="center"
      />
      <pcbnotetext
        pcbX={0}
        pcbY={-7.2}
        text="J2 own land pattern"
        fontSize={0.7}
        anchorAlignment="center"
      />
      <pcbnotetext
        pcbX={9}
        pcbY={7.2}
        text="J3 declares from_bottom"
        fontSize={0.7}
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
      "J2 is inferred to face y+ from its cable insertion center because no explicit footprint insertionDirection is defined, but should face y- so the connector is accessible from the board edge. Set insertionDirection on the <footprint> to specify the actual direction in the footprint's unrotated orientation; for example, <footprint insertionDirection="from_above"> for a connector accessed from above the PCB (+Z).",
      "J3 is facing y- but should face y+ so the connector is accessible from the board edge",
    ]
  `)

  // circuit-to-svg does not draw this warning: mark every warned connector and
  // whether its direction was declared by the footprint or guessed.
  const warningMarkers = warnings.flatMap((warning): AnyCircuitElement[] => {
    const pcbComponent = circuitJson.find(
      (element): element is PcbComponent =>
        element.type === "pcb_component" &&
        element.pcb_component_id === warning.pcb_component_id,
    )!
    const textSide = pcbComponent.center.y < 0 ? 1 : -1
    return [
      {
        type: "pcb_note_rect",
        pcb_note_rect_id: `warned_rect_${warning.pcb_component_id}`,
        center: pcbComponent.center,
        width: pcbComponent.width + 1,
        height: pcbComponent.height + 1,
        layer: "top",
        stroke_width: 0.1,
        is_filled: false,
        has_stroke: true,
        is_stroke_dashed: true,
        color: "#ff9800",
      },
      {
        type: "pcb_note_text",
        pcb_note_text_id: `warned_text_${warning.pcb_component_id}`,
        font: "tscircuit2024",
        font_size: 0.6,
        text: `warned: ${pcbComponent.insertion_direction ? "declared" : "guessed"} ${warning.facing_direction}`,
        anchor_position: {
          x: pcbComponent.center.x,
          y: pcbComponent.center.y + textSide * 6.6,
        },
        anchor_alignment: "center",
        layer: "top",
        color: "#ff9800",
      },
    ]
  })

  expect(
    convertCircuitJsonToPcbSvg([...circuitJson, ...warningMarkers]),
  ).toMatchSvgSnapshot(import.meta.path)
})
