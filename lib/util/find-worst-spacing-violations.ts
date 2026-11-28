import type {
  PcbTrace,
  SourceBus,
  SourceBusTraceSpacing,
  SourceTrace,
} from "circuit-json"
import type Flatbush from "flatbush"
import { capsuleIntervals, segmentSeparation } from "./check-route-spacing"
import type { RouteSegment } from "./measure-route"

const EPS = 1e-8

type SourceTraceId = SourceTrace["source_trace_id"]
type SpacingRule = "pcb_trace_spacing" | "pcb_spacing_to_other_signals"

export interface SpacingSearchInput {
  id: SourceTraceId
  segments: RouteSegment[]
  bus: SourceBus
  members: SourceTraceId[]
  copper: Array<{ trace: PcbTrace; segment: RouteSegment }>
  index: Flatbush | undefined
  maxWidth: number
  pairPartners: Set<string>
  sources: Map<SourceTraceId, SourceTrace>
}

export interface WorstSpacingViolation {
  routing_rule: SpacingRule
  other_pcb_trace_id: string
  other_source_trace_id: SourceTraceId | undefined
  actual_centerline_spacing: number
  minimum_centerline_spacing: number
}

export function findWorstSpacingViolations(
  input: SpacingSearchInput,
): WorstSpacingViolation[] {
  const {
    id,
    segments,
    bus,
    members,
    copper,
    index,
    maxWidth,
    pairPartners,
    sources,
  } = input
  if (!index) return []

  const worstByRule = new Map<SpacingRule, WorstSpacingViolation>()

  for (const a of segments) {
    const rawMargins: number[] = []
    for (const candidate of [
      bus.pcb_trace_spacing,
      bus.pcb_spacing_to_other_signals,
    ]) {
      if (candidate !== undefined) {
        const refWidth = Math.max(a.width, maxWidth)
        rawMargins.push(
          typeof candidate === "number"
            ? candidate
            : candidate.width_multiplier * refWidth,
        )
      }
    }
    if (rawMargins.length === 0) continue
    const margin = Math.max(...rawMargins)

    const hits = index.search(
      Math.min(a.a.x, a.b.x) - margin,
      Math.min(a.a.y, a.b.y) - margin,
      Math.max(a.a.x, a.b.x) + margin,
      Math.max(a.a.y, a.b.y) + margin,
    )

    for (const k of hits) {
      const entry = copper[k]
      if (!entry) continue
      const { trace, segment: b } = entry
      const otherId = trace.source_trace_id
      if (
        id === otherId ||
        a.layer !== b.layer ||
        (otherId && pairPartners.has([id, otherId].sort().join("|")))
      ) {
        continue
      }
      if (
        otherId &&
        sources
          .get(id)
          ?.connected_source_net_ids.some((net) =>
            sources.get(otherId)?.connected_source_net_ids.includes(net),
          )
      ) {
        continue
      }

      const internal = otherId !== undefined && members.includes(otherId)
      const spacing: SourceBusTraceSpacing | undefined = internal
        ? bus.pcb_trace_spacing
        : bus.pcb_spacing_to_other_signals
      if (spacing === undefined) continue

      const localWidth = Math.max(a.width, b.width)
      const required =
        typeof spacing === "number"
          ? spacing
          : spacing.width_multiplier * localWidth

      if (capsuleIntervals(a, b, required - EPS).length === 0) continue

      const actual = segmentSeparation(a, b)
      const rule: SpacingRule = internal
        ? "pcb_trace_spacing"
        : "pcb_spacing_to_other_signals"
      const prev = worstByRule.get(rule)
      const isTighter =
        !prev ||
        actual < prev.actual_centerline_spacing - EPS ||
        (Math.abs(actual - prev.actual_centerline_spacing) <= EPS &&
          (required > prev.minimum_centerline_spacing + EPS ||
            (Math.abs(required - prev.minimum_centerline_spacing) <= EPS &&
              trace.pcb_trace_id < prev.other_pcb_trace_id)))

      if (isTighter) {
        worstByRule.set(rule, {
          routing_rule: rule,
          other_pcb_trace_id: trace.pcb_trace_id,
          other_source_trace_id: otherId,
          actual_centerline_spacing: actual,
          minimum_centerline_spacing: required,
        })
      }
    }
  }

  const ordered: WorstSpacingViolation[] = []
  for (const rule of [
    "pcb_trace_spacing",
    "pcb_spacing_to_other_signals",
  ] as const) {
    const found = worstByRule.get(rule)
    if (found) ordered.push(found)
  }
  return ordered
}
