import { expect, test } from "bun:test"
import { Circuit } from "tscircuit"
import { checkPcbComponentsOutOfBoard } from "lib/check-pcb-components-out-of-board/checkPcbComponentsOutOfBoard"
import { checkCopperToBoardEdgeClearance } from "lib/check-copper-to-board-edge-clearance"

test("interior, near-edge and exterior pads on a notched board", async () => {
  const circuit = new Circuit()
  circuit.add(
    <board
      outline={[
        { x: -6, y: -4 },
        { x: 6, y: -4 },
        { x: 6, y: 0 },
        { x: 1, y: 0 },
        { x: 1, y: 4 },
        { x: -6, y: 4 },
      ]}
      minBoardEdgeClearance="0.3mm"
      routingDisabled
    >
      {[-3, 0.4, 3].map((x, i) => (
        <chip
          key={x}
          name={`J${i + 1}`}
          pcbX={x}
          pcbY={2}
          footprint={
            <footprint>
              <smtpad shape="rect" width={1} height={1} portHints={["1"]} />
            </footprint>
          }
        />
      ))}
    </board>,
  )
  await circuit.renderUntilSettled()
  const json = circuit.getCircuitJson()
  expect(checkPcbComponentsOutOfBoard(json)).toMatchObject([
    { component_center: { x: 3, y: 2 } },
  ])
  expect(checkCopperToBoardEdgeClearance(json)).toMatchObject([
    { message: expect.stringContaining("measured 0.100mm") },
    { message: expect.stringContaining("measured 0.000mm") },
  ])
})
