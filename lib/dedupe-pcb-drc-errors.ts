import type { AnyCircuitElement } from "circuit-json"

type DrcRecord = AnyCircuitElement & Record<string, unknown>
type PcbPadPadClearanceErrorId = string

/** Deduplicates trace-obstacle overlap/clearance pairs and repeated pad clearance IDs. */
export const dedupePcbDrcErrors = <T extends AnyCircuitElement>(
  errors: T[],
): T[] => {
  const specificallyReportedPairIds = new Set<string>()
  const seenPadPadClearanceErrorIds = new Set<PcbPadPadClearanceErrorId>()

  for (const error of errors as DrcRecord[]) {
    if (
      error.type === "pcb_pad_trace_clearance_error" &&
      typeof error.pcb_trace_id === "string" &&
      typeof error.pcb_pad_id === "string"
    ) {
      specificallyReportedPairIds.add(
        `overlap_${error.pcb_trace_id}_${error.pcb_pad_id}`,
      )
    }

    if (
      error.type === "pcb_via_trace_clearance_error" &&
      typeof error.pcb_trace_id === "string" &&
      typeof error.pcb_via_id === "string"
    ) {
      specificallyReportedPairIds.add(
        `overlap_${error.pcb_trace_id}_${error.pcb_via_id}`,
      )
    }
  }

  return errors.filter((element) => {
    const error = element as DrcRecord
    if (
      error.type === "pcb_pad_pad_clearance_error" &&
      typeof error.pcb_pad_pad_clearance_error_id === "string"
    ) {
      if (
        seenPadPadClearanceErrorIds.has(error.pcb_pad_pad_clearance_error_id)
      ) {
        return false
      }
      seenPadPadClearanceErrorIds.add(error.pcb_pad_pad_clearance_error_id)
    }
    return !(
      error.type === "pcb_trace_error" &&
      typeof error.pcb_trace_error_id === "string" &&
      specificallyReportedPairIds.has(error.pcb_trace_error_id)
    )
  })
}
