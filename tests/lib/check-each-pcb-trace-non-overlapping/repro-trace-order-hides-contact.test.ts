import { expect, test } from "bun:test"
import type { AnyCircuitElement } from "circuit-json"
import { convertCircuitJsonToPcbSvg } from "circuit-to-svg"
import { checkEachPcbTraceNonOverlapping } from "lib/check-each-pcb-trace-non-overlapping/check-each-pcb-trace-non-overlapping"

const wire = (x: number, y: number) =>
  ({ route_type: "wire", x, y, width: 0.15, layer: "bottom" }) as const

test("repro: reversing a trace changes a clearance error into accidental contact", async () => {
  // Cropped from a rejected R10 trial of https://tscircuit.com/gokul/pocket-audio-player.
  // V1V8 (U4.DVdd to U5.Vout), original route points 77–81.
  const power = [
    wire(19.092602049050402, 6.557874357050604),
    wire(19.275103180972692, 6.71945465472635),
    wire(19.45760431289498, 6.8810349524020955),
    wire(19.64010544481727, 7.042615250077842),
    wire(19.791891445223776, 6.915686050867763),
  ]
  // I2C_SDA (U4.SDA to R44.pin2), original route points 6–8.
  const sda = [
    wire(21.08939990492413, 9.200271499325282),
    wire(19.51439990492413, 6.575271499325282),
    wire(19.36439990492413, 6.425271499325282),
  ]

  for (const direction of ["forward", "reverse"] as const) {
    const circuit: AnyCircuitElement[] = [
      ...["1.8 V", "SDA"].map((name, i) => ({
        type: "source_trace" as const,
        source_trace_id: `source_trace_${i}`,
        display_name: name,
        connected_source_port_ids: [],
        connected_source_net_ids: [],
      })),
      {
        type: "pcb_trace",
        pcb_trace_id: "source_net_6_0",
        source_trace_id: "source_trace_0",
        route: direction === "forward" ? power : [...power].reverse(),
      },
      {
        type: "pcb_trace",
        pcb_trace_id: "source_net_50_mst0_0",
        source_trace_id: "source_trace_1",
        route: sda,
      },
    ]
    const errors = checkEachPcbTraceNonOverlapping(circuit, {
      minClearance: 0.15,
    })
    expect(errors).toHaveLength(1)
    const [error] = errors
    // Both directions should report contact. Record the current discrepancy.
    expect(error.message).toContain(
      direction === "forward" ? "gap: 0.129mm" : "accidental contact",
    )
    if (!error.center) throw new Error("Expected a DRC marker")

    const notes: AnyCircuitElement[] = [
      {
        type: "pcb_board",
        pcb_board_id: "pcb_board_0",
        center: { x: 0, y: 0 },
        width: 60,
        height: 75,
        thickness: 1.6,
        num_layers: 2,
        material: "fr4",
      },
      // Mark the actual diagnostic center without printing the message over the copper.
      {
        type: "pcb_note_line",
        pcb_note_line_id: "marker",
        layer: "bottom",
        x1: error.center.x,
        y1: error.center.y,
        x2: error.center.x,
        y2: error.center.y,
        stroke_width: 0.04,
        color: "#ff3333",
      },
      {
        type: "pcb_note_line",
        pcb_note_line_id: "crossing",
        layer: "bottom",
        x1: 20.02,
        y1: 6.82,
        x2: 19.78,
        y2: 6.94,
        stroke_width: 0.009,
        color: "#65dcff",
      },
      ...[
        { text: "1.8 V", x: 19.25, y: 6.97 },
        { text: "SDA", x: 20.15, y: 7.23 },
        { text: "Crossing", x: 20.2, y: 6.81 },
        {
          text: error.message.includes("accidental contact")
            ? "Contact detected"
            : "Only a gap reported",
          x: 19.96,
          y: 6.41,
        },
      ].map(({ text, x, y }) => ({
        type: "pcb_note_text" as const,
        pcb_note_text_id: text,
        text,
        anchor_position: { x, y },
        anchor_alignment: "center" as const,
        layer: "bottom" as const,
        font: "tscircuit2024" as const,
        font_size: 0.068,
        color: "#ffffff",
      })),
    ]
    await expect(
      convertCircuitJsonToPcbSvg([...circuit, ...notes, ...errors], {
        layer: "bottom",
        width: 780,
        height: 620,
        viewport: { minX: 18.92, maxX: 20.48, minY: 6.22, maxY: 7.46 },
        showPcbNotes: true,
        showErrorsInTextOverlay: true,
        shouldDrawRatsNest: false,
        includeVersion: false,
      }),
    ).toMatchSvgSnapshot(
      import.meta.path,
      `repro-trace-order-hides-contact-${direction}`,
    )
  }
})
