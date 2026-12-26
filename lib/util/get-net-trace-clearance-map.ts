import {
  all_layers,
  type AnyCircuitElement,
  type PcbBoard,
  type PcbTrace,
  type PcbVia,
  type SourceNet,
} from "circuit-json"
import type { ConnectivityMap } from "circuit-json-to-connectivity-map"

type SourceNetWithMinTraceClearance = SourceNet & {
  min_trace_clearance?: number
}

type PcbViaWithSourceNet = PcbVia & {
  source_net_id?: string
}

export type NetTraceClearanceLookup = {
  connMap: Pick<ConnectivityMap, "getNetConnectedToId">
  clearanceBySourceNetId: Map<string, number>
  maxClearanceByConnectivityNetId: Map<string, number>
  sourceNetIdByViaId: Map<string, string>
  maxDeclaredClearance: number
}

const getValidMinTraceClearance = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : undefined

const mergeMax = (
  current: number | undefined,
  next: number | undefined,
): number | undefined => {
  if (next === undefined) return current
  if (current === undefined) return next
  return Math.max(current, next)
}

/**
 * Builds an electrical-net lookup of `source_net.min_trace_clearance` values
 * in mm. When multiple `source_net` records share an electrical net, the
 * largest declared finite nonnegative value applies.
 */
export function buildNetTraceClearanceLookup(
  circuitJson: readonly AnyCircuitElement[],
  connMap: Pick<ConnectivityMap, "getNetConnectedToId">,
): NetTraceClearanceLookup {
  const clearanceBySourceNetId = new Map<string, number>()
  const maxClearanceByConnectivityNetId = new Map<string, number>()
  const sourceNetIdByViaId = new Map<string, string>()
  let maxDeclaredClearance = 0

  for (const element of circuitJson) {
    if (element.type === "source_net") {
      const clearance = getValidMinTraceClearance(
        (element as SourceNetWithMinTraceClearance).min_trace_clearance,
      )
      if (clearance === undefined) continue

      maxDeclaredClearance = Math.max(maxDeclaredClearance, clearance)
      clearanceBySourceNetId.set(
        element.source_net_id,
        mergeMax(clearanceBySourceNetId.get(element.source_net_id), clearance)!,
      )

      const connectivityNetId = connMap.getNetConnectedToId(
        element.source_net_id,
      )
      if (connectivityNetId) {
        maxClearanceByConnectivityNetId.set(
          connectivityNetId,
          mergeMax(
            maxClearanceByConnectivityNetId.get(connectivityNetId),
            clearance,
          )!,
        )
      }
      continue
    }

    if (element.type === "pcb_via") {
      const sourceNetId = (element as PcbViaWithSourceNet).source_net_id
      if (sourceNetId) {
        sourceNetIdByViaId.set(element.pcb_via_id, sourceNetId)
      }
    }
  }

  return {
    connMap,
    clearanceBySourceNetId,
    maxClearanceByConnectivityNetId,
    sourceNetIdByViaId,
    maxDeclaredClearance,
  }
}

export function getTraceNetCandidateIds(
  trace: PcbTrace | undefined,
): Array<string | undefined> {
  if (!trace) return []
  const routePortIds: Array<string | undefined> = []
  for (const point of trace.route) {
    if (point.route_type !== "wire") continue
    if (point.start_pcb_port_id) routePortIds.push(point.start_pcb_port_id)
    if (point.end_pcb_port_id) routePortIds.push(point.end_pcb_port_id)
  }
  return [trace.pcb_trace_id, trace.source_trace_id, ...routePortIds]
}

export function getViaNetCandidateIds(via: PcbVia): Array<string | undefined> {
  return [
    via.pcb_via_id,
    via.pcb_trace_id,
    (via as PcbViaWithSourceNet).source_net_id,
  ]
}

export function resolveNetTraceClearance(
  lookup: NetTraceClearanceLookup,
  candidateIds: readonly (string | undefined)[],
): number {
  if (lookup.maxDeclaredClearance === 0) return 0

  let resolved = 0
  for (const id of candidateIds) {
    if (!id) continue

    const direct = lookup.clearanceBySourceNetId.get(id)
    if (direct !== undefined) {
      resolved = Math.max(resolved, direct)
    }

    const netId = lookup.connMap.getNetConnectedToId(id)
    if (netId) {
      const netClearance = lookup.maxClearanceByConnectivityNetId.get(netId)
      if (netClearance !== undefined) {
        resolved = Math.max(resolved, netClearance)
      }
    }

    const viaSourceNetId = lookup.sourceNetIdByViaId.get(id)
    if (viaSourceNetId) {
      const viaDirect = lookup.clearanceBySourceNetId.get(viaSourceNetId)
      if (viaDirect !== undefined) {
        resolved = Math.max(resolved, viaDirect)
      }
      const viaNetId = lookup.connMap.getNetConnectedToId(viaSourceNetId)
      if (viaNetId) {
        const viaNetClearance =
          lookup.maxClearanceByConnectivityNetId.get(viaNetId)
        if (viaNetClearance !== undefined) {
          resolved = Math.max(resolved, viaNetClearance)
        }
      }
    }
  }

  return resolved
}

export type NetTraceClearanceResolver = {
  maxDeclaredClearance: number
  /** Effective net clearance (mm) for a trace, memoized per pcb_trace_id. */
  getTraceClearance: (trace: PcbTrace | undefined) => number
  /** Effective net clearance (mm) for a pad/via, memoized per element ID. */
  getElementClearance: (
    elementId: string,
    getCandidateIds: () => readonly (string | undefined)[],
  ) => number
}

/**
 * Wraps a lookup with per-element memoization so clearance checks resolve each
 * trace/pad/via at most once. When no net declares `min_trace_clearance`, every
 * call returns 0 without walking routes or building candidate ID lists.
 */
export function createNetTraceClearanceResolver(
  lookup: NetTraceClearanceLookup,
): NetTraceClearanceResolver {
  const clearanceByTraceId = new Map<string, number>()
  const clearanceByElementId = new Map<string, number>()

  return {
    maxDeclaredClearance: lookup.maxDeclaredClearance,
    getTraceClearance: (trace) => {
      if (lookup.maxDeclaredClearance === 0 || !trace) return 0
      const cached = clearanceByTraceId.get(trace.pcb_trace_id)
      if (cached !== undefined) return cached
      const resolved = resolveNetTraceClearance(
        lookup,
        getTraceNetCandidateIds(trace),
      )
      clearanceByTraceId.set(trace.pcb_trace_id, resolved)
      return resolved
    },
    getElementClearance: (elementId, getCandidateIds) => {
      if (lookup.maxDeclaredClearance === 0) return 0
      const cached = clearanceByElementId.get(elementId)
      if (cached !== undefined) return cached
      const resolved = resolveNetTraceClearance(lookup, getCandidateIds())
      clearanceByElementId.set(elementId, resolved)
      return resolved
    },
  }
}

/**
 * Returns every physical copper layer spanned by a via's barrel (including
 * intermediate inner layers between `from_layer` and `to_layer` or between
 * the outermost listed layers on multilayer boards).
 */
export function getViaSpannedLayers(
  via: PcbVia,
  board: PcbBoard | undefined,
): string[] {
  const innerLayers = all_layers.filter((layer) => layer.startsWith("inner"))
  const numLayers =
    typeof board?.num_layers === "number" &&
    Number.isFinite(board.num_layers) &&
    board.num_layers >= 1
      ? board.num_layers
      : undefined
  const stack = [
    "top",
    ...innerLayers.slice(
      0,
      numLayers !== undefined ? Math.max(0, numLayers - 2) : undefined,
    ),
    ...(numLayers === 1 ? [] : ["bottom"]),
  ]

  const declaredLayers = new Set<string>()
  if (Array.isArray(via.layers)) {
    for (const layer of via.layers) declaredLayers.add(layer)
  }
  if (via.from_layer) declaredLayers.add(via.from_layer)
  if (via.to_layer) declaredLayers.add(via.to_layer)

  if (declaredLayers.size === 0) {
    return stack
  }

  const stackIndices: number[] = []
  for (const layer of declaredLayers) {
    const idx = stack.indexOf(layer)
    if (idx >= 0) stackIndices.push(idx)
  }

  if (stackIndices.length >= 2) {
    const minIdx = Math.min(...stackIndices)
    const maxIdx = Math.max(...stackIndices)
    for (let idx = minIdx; idx <= maxIdx; idx += 1) {
      declaredLayers.add(stack[idx]!)
    }
  }

  return Array.from(declaredLayers)
}
