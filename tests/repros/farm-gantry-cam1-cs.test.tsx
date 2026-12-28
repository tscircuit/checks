import { expect, test } from "bun:test"
import { Circuit } from "@tscircuit/core"
import { convertCircuitJsonToPcbSvg } from "circuit-to-svg"
import { checkTracesAreContiguous } from "lib/check-traces-are-contiguous/check-traces-are-contiguous"
import { runAllRoutingChecks } from "lib/run-all-checks"
import FarmGantryCam1Cs from "../fixtures/farm-gantry-cam1-cs"

async function render(connected: boolean) {
  // Test the local checkout, independent of the checks bundled with core.
  const circuit = new Circuit({ platform: { routingDrcChecksDisabled: true } })
  circuit.add(<FarmGantryCam1Cs connected={connected} />)
  await circuit.renderUntilSettled()
  const json = circuit.getCircuitJson()
  const board = json.find((e) => e.type === "pcb_board")!
  expect(board.num_layers).toBe(4)
  expect(json.filter((e) => e.type === "pcb_trace")).toHaveLength(2)
  const handoff = json
    .filter((e) => e.type === "pcb_trace")
    .flatMap((t) => t.route)
    .find((p) => p.route_type === "through_pad")!
  expect(handoff).toMatchObject({
    start_layer: "inner2",
    end_layer: "top",
    width: 0.15,
  })
  const pad = json.find((e) => e.type === "pcb_plated_hole" && e.x < 0)
  if (pad?.type !== "pcb_plated_hole" || pad.shape !== "circle")
    throw new Error("Missing J102.19")
  const gap =
    Math.hypot(handoff.end.x - pad.x, handoff.end.y - pad.y) -
    (pad.outer_diameter + handoff.width) / 2
  const errors = await runAllRoutingChecks(json)
  const svg = convertCircuitJsonToPcbSvg(json, {
    width: 540,
    height: 360,
    drawPaddingOutsideBoard: false,
    showCourtyards: false,
    shouldDrawErrors: false,
    shouldDrawRatsNest: false,
    includeVersion: false,
  })
  return { errors, svg, gap, board, handoff, json }
}

test("CAM1_CS reports the isolated pull-up at the inner2 to top transition", async () => {
  const open = await render(false)
  expect(open.errors).toEqual([
    expect.objectContaining({
      type: "pcb_trace_error",
      pcb_trace_id: "pcb_trace_camera",
      center: open.handoff.end,
      message: expect.stringContaining(
        "Net [CAM1_CS] has disconnected copper at the inner2 to top transition",
      ),
    }),
  ])
  expect(open.errors[0].message).toContain("J102.GP17, J103.nCS | R101.pin1")
})

test("an unnamed through-pad open does not expose internal IDs", async () => {
  const { json } = await render(false)
  const traces = json.filter((e) => e.type === "pcb_trace")
  const errors = checkTracesAreContiguous(traces)
  expect(errors.map((error) => error.message)).toContain(
    "Trace [unnamed trace] has disconnected copper at the inner2 to top transition.",
  )
})

test("CAM1_CS through-pad gap and connected control", async () => {
  const open = await render(false)
  const closed = await render(true)
  expect(open.gap).toBeCloseTo(0.174756, 6)
  expect(closed.gap).toBeLessThan(0)
  expect(closed.errors).toEqual([])

  // The default trace overlay marks the midpoint of the first two ports.
  // Both are on the connected side, so mark the reported break instead.
  const [error] = open.errors
  if (error?.type !== "pcb_trace_error" || !error.center)
    throw new Error("Missing through-pad error location")
  if (!open.board.width || !open.board.height)
    throw new Error("Missing PCB dimensions")
  const x =
    270 + (540 * (error.center.x - open.board.center.x)) / open.board.width
  const y =
    180 - (360 * (error.center.y - open.board.center.y)) / open.board.height
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1140" height="538" viewBox="0 0 1140 538">
    <rect width="1140" height="538" fill="#10151e"/>
    <g font-family="sans-serif" fill="#eef2f7">
      <text x="20" y="34" font-size="24" font-weight="bold">CAM1_CS · Through-pad connectivity</text>
      <g font-size="16" font-weight="bold">
        <text x="20" y="72" fill="#ff997f">${open.errors.length} DRC error · R101 pin 1 isolated</text>
        <text x="580" y="72" fill="#54d6a1">${closed.errors.length} DRC errors · Connected at J102 pin 19</text>
      </g>
      <g transform="translate(20 88)">
        ${open.svg}
        <circle cx="${x}" cy="${y}" r="22" fill="none" stroke="#ff806a" stroke-width="3"/>
        <path d="M ${x - 16} ${y + 16} l -46 46 H 24" fill="none" stroke="#ff806a" stroke-width="2"/>
        <text x="24" y="${y + 86}" fill="#ff997f" font-size="17" font-weight="bold">Copper break</text>
      </g>
      <g transform="translate(580 88)">${closed.svg}</g>
      <g font-size="16" fill="#cad4df">
        <text x="20" y="478">${open.gap.toFixed(3)} mm gap at the layer change</text>
        <text x="580" y="478">Both layers touch the plated ring</text>
      </g>
      <rect x="20" y="494" width="1100" height="32" rx="5" fill="#392327"/>
      <text x="32" y="516" font-size="16" fill="#ffb5a6">${Bun.escapeHTML(error.message)}</text>
      <g font-size="16">
        <rect x="900" y="21" width="22" height="8" fill="rgb(200,50,50)"/>
        <text x="932" y="31">Top</text>
        <rect x="1010" y="21" width="22" height="8" fill="gold"/>
        <text x="1042" y="31">Inner 2</text>
      </g>
    </g>
  </svg>`
  expect(svg).toMatchSvgSnapshot(import.meta.path)
})
