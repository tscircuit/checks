import { expect, test } from "bun:test"
import { checkTracesAreContiguous, runAllRoutingChecks } from "../../index"
import { containsCircuitJsonId } from "lib/util/get-readable-names"
import { camera04, camera10, driveArm04 } from "../fixtures/farm-gantry-copper"

for (const check of [checkTracesAreContiguous, runAllRoutingChecks]) {
  test(`${check.name} catches the isolated CAM1_CS pull-up on farm route 04`, async () => {
    const errors = await check(structuredClone(camera04))
    expect(errors).toHaveLength(1)
    expect(errors[0]).toMatchObject({
      type: "pcb_trace_error",
      pcb_trace_id: "source_net_24_mst0_0",
      pcb_trace_error_id: "disconnected_copper_source_net_24_mst0_0_5",
      pcb_port_ids: ["pcb_port_142", "pcb_port_153", "pcb_port_163"],
      center: { x: -46.310001799999995, y: -7.715498399999999 },
    })
    const { message } = errors[0]
    expect(message).toContain("CAM1_CS")
    expect(message).toContain("inner2")
    expect(message).toContain("top")
    expect(message).toContain("J102.GP17, J103.nCS | R101.pin1")
    expect(containsCircuitJsonId(message)).toBe(false)
  })

  test(`${check.name} accepts J103.6 and the rerouted pull-up on farm route 10`, async () => {
    expect(await check(structuredClone(camera10))).toEqual([])
  })

  test(`${check.name} follows the alternate DRIVE_ARM path on farm route 04`, async () => {
    expect(await check(structuredClone(driveArm04))).toEqual([])
  })
}
