import { Box, Circle, Point, Polygon, Segment } from "@flatten-js/core"
import { convertCircuitJsonToFlattenJs } from "@tscircuit/circuit-json-to-flattenjs"
import { getPrimaryId } from "@tscircuit/circuit-json-util"
import {
  all_layers,
  type AnyCircuitElement,
  type LayerRef,
  type PcbBoard,
  type PcbCopperPour,
  type PcbPlatedHole,
  type PcbPort,
  type PcbSmtPad,
  type PcbTrace,
  type PcbTraceRoutePointVia,
  type PcbTraceWarning,
  type PcbVia,
  type SourceTrace,
} from "circuit-json"
import {
  type ConnectivityMap,
  getFullConnectivityMapFromCircuitJson,
} from "circuit-json-to-connectivity-map"
import { formatMm } from "format-si-unit"
import { getPcbPortIdsConnectedToTrace } from "lib/check-each-pcb-trace-non-overlapping/getPcbPortIdsConnectedToTraces"
import { DEFAULT_TRACE_THICKNESS, getBoardDrcValue } from "lib/drc-defaults"
import { getBoardOwnerResolver } from "lib/util/get-board-owner-resolver"
import { getLayersOfPcbElement } from "lib/util/getLayersOfPcbElement"
import { getReadableNameForTrace } from "lib/util/get-readable-names"

const WIDTH_EPSILON = 1e-6
const MIN_UNCOVERED_SEGMENT_LENGTH = 1e-6
const GEOMETRY_EPSILON = 1e-9

type CopperCoverageElement = PcbSmtPad | PcbPlatedHole | PcbVia | PcbCopperPour

type PlanarSegment = {
  x1: number
  y1: number
  x2: number
  y2: number
  layer: LayerRef
  wStart: number
  wEnd: number
}

function getLayerStack(board: PcbBoard | undefined): LayerRef[] {
  const innerCount = board ? Math.max(0, board.num_layers - 2) : undefined
  return [
    "top",
    ...all_layers
      .filter((layer) => layer.startsWith("inner"))
      .slice(0, innerCount),
    ...(board?.num_layers === 1 ? [] : (["bottom"] as const)),
  ]
}

function viaSpansLayer(
  via: PcbTraceRoutePointVia,
  layer: LayerRef,
  stack: LayerRef[],
): boolean {
  if (via.from_layer === layer || via.to_layer === layer) return true
  const fromIdx = stack.indexOf(via.from_layer)
  const toIdx = stack.indexOf(via.to_layer)
  const targetIdx = stack.indexOf(layer)
  if (fromIdx < 0 || toIdx < 0 || targetIdx < 0) return false
  return (
    targetIdx >= Math.min(fromIdx, toIdx) &&
    targetIdx <= Math.max(fromIdx, toIdx)
  )
}

function getPlanarSegments(trace: PcbTrace): PlanarSegment[] {
  const segments: PlanarSegment[] = []
  for (let i = 0; i < trace.route.length - 1; i++) {
    const a = trace.route[i]
    const b = trace.route[i + 1]

    let layer: LayerRef
    let wStart: number
    let wEnd: number

    if (a.route_type === "wire" && b.route_type === "wire") {
      if (a.layer !== b.layer) continue
      if (a.is_inside_copper_pour && b.is_inside_copper_pour) continue
      layer = a.layer
      if (a.start_width !== undefined && a.end_width !== undefined) {
        wStart = a.start_width
        wEnd = a.end_width
      } else if (trace.route_thickness_mode === "interpolated") {
        wStart = a.width
        wEnd = b.width
      } else {
        wStart = a.width
        wEnd = a.width
      }
    } else if (a.route_type === "wire" && b.route_type === "via") {
      if (a.is_inside_copper_pour && b.is_inside_copper_pour) continue
      layer = a.layer
      wStart = a.start_width ?? a.width
      wEnd = a.end_width ?? a.width
    } else if (a.route_type === "via" && b.route_type === "wire") {
      if (a.is_inside_copper_pour && b.is_inside_copper_pour) continue
      layer = b.layer
      wStart = b.width
      wEnd = b.width
    } else {
      continue
    }

    if (![a.x, a.y, b.x, b.y, wStart, wEnd].every(Number.isFinite)) continue
    if (Math.hypot(b.x - a.x, b.y - a.y) <= GEOMETRY_EPSILON) continue

    segments.push({
      x1: a.x,
      y1: a.y,
      x2: b.x,
      y2: b.y,
      layer,
      wStart,
      wEnd,
    })
  }
  return segments
}

function getElementNetId(
  connMap: ConnectivityMap,
  element: CopperCoverageElement,
  elementId: string,
): string | undefined {
  const direct = connMap.getNetConnectedToId(elementId)
  if (direct) return direct
  if ("source_net_id" in element && element.source_net_id) {
    return (
      connMap.getNetConnectedToId(element.source_net_id) ??
      element.source_net_id
    )
  }
  return undefined
}

function getTraceNetId(
  connMap: ConnectivityMap,
  trace: PcbTrace,
  sourceTrace: SourceTrace | undefined,
): string | undefined {
  const direct = connMap.getNetConnectedToId(trace.pcb_trace_id)
  if (direct) return direct
  for (const netId of sourceTrace?.connected_source_net_ids ?? []) {
    return connMap.getNetConnectedToId(netId) ?? netId
  }
  return undefined
}

function canElementShieldTrace(
  connMap: ConnectivityMap,
  traceId: string,
  traceNet: string | undefined,
  element: CopperCoverageElement,
  elementId: string,
): boolean {
  if (connMap.areIdsConnected(traceId, elementId)) return true
  if (
    "source_net_id" in element &&
    element.source_net_id &&
    connMap.areIdsConnected(traceId, element.source_net_id)
  ) {
    return true
  }
  const elNet = getElementNetId(connMap, element, elementId)
  // Unattributed copper elements in standalone fixtures may still shield a
  // trace, whereas copper explicitly on a different net must not mask a defect.
  if (!traceNet || !elNet) return true
  return traceNet === elNet
}

function getElementLayers(element: CopperCoverageElement): LayerRef[] {
  if (element.type === "pcb_copper_pour") return [element.layer]
  return getLayersOfPcbElement(element as any) as LayerRef[]
}

/**
 * Checks exposed PCB trace copper outside pads, vias, and copper pours against
 * each board's `min_trace_width` (falling back to `DEFAULT_TRACE_THICKNESS`).
 */
export function checkPcbTraceMinWidth(
  circuitJson: AnyCircuitElement[],
  {
    connMap,
    minTraceWidth,
  }: {
    connMap?: ConnectivityMap
    minTraceWidth?: number
  } = {},
): PcbTraceWarning[] {
  if (
    minTraceWidth !== undefined &&
    (!Number.isFinite(minTraceWidth) || minTraceWidth <= 0)
  ) {
    throw new Error("Minimum trace width must be finite and positive")
  }

  const boards: PcbBoard[] = []
  const boardsById = new Map<string, PcbBoard>()
  const pcbPortsById = new Map<string, PcbPort>()
  const pcbPortsBySourcePortId = new Map<string, PcbPort[]>()
  const sourceTracesById = new Map<string, SourceTrace>()
  const pcbTraces: PcbTrace[] = []
  const coverageElements: CopperCoverageElement[] = []

  for (const element of circuitJson) {
    if (element.type === "pcb_board") {
      boards.push(element)
      boardsById.set(element.pcb_board_id, element)
    } else if (element.type === "pcb_port") {
      pcbPortsById.set(element.pcb_port_id, element)
      const list = pcbPortsBySourcePortId.get(element.source_port_id) ?? []
      list.push(element)
      pcbPortsBySourcePortId.set(element.source_port_id, list)
    } else if (element.type === "source_trace") {
      sourceTracesById.set(element.source_trace_id, element)
    } else if (element.type === "pcb_trace") {
      pcbTraces.push(element)
    } else if (
      element.type === "pcb_smtpad" ||
      element.type === "pcb_plated_hole" ||
      element.type === "pcb_via" ||
      element.type === "pcb_copper_pour"
    ) {
      coverageElements.push(element)
    }
  }

  if (pcbTraces.length === 0) return []

  const getBoardOwner = getBoardOwnerResolver(circuitJson)
  let resolvedConnMap = connMap
  const getConnMap = () => {
    resolvedConnMap ??= getFullConnectivityMapFromCircuitJson(circuitJson)
    return resolvedConnMap
  }

  const elementShapeCache = new Map<string, Polygon[]>()
  const coverageElementsByLayer = new Map<LayerRef, CopperCoverageElement[]>()

  const getCoverageElementsForLayer = (layer: LayerRef) => {
    let list = coverageElementsByLayer.get(layer)
    if (!list) {
      list = coverageElements.filter((el) =>
        getElementLayers(el).includes(layer),
      )
      coverageElementsByLayer.set(layer, list)
    }
    return list
  }

  const getElementShapes = (
    element: CopperCoverageElement,
    layer: LayerRef,
  ): Polygon[] => {
    const id = getPrimaryId(element)
    const key = `${id}:${layer}`
    const cached = elementShapeCache.get(key)
    if (cached) return cached

    let shapes: Polygon[] = []
    try {
      const converted = convertCircuitJsonToFlattenJs(circuitJson, {
        elementIds: [id],
        layers: [layer],
        roles: ["copper"],
        includeDrillHoles: false,
      })
      shapes = converted.elements.flatMap((el) => el.shapes)
    } catch {
      shapes = []
    }

    if (
      shapes.length === 0 &&
      element.type === "pcb_via" &&
      Number.isFinite(element.x) &&
      Number.isFinite(element.y) &&
      Number.isFinite(element.outer_diameter) &&
      element.outer_diameter > 0
    ) {
      shapes = [
        new Polygon(
          new Circle(
            new Point(element.x, element.y),
            element.outer_diameter / 2,
          ),
        ),
      ]
    }

    elementShapeCache.set(key, shapes)
    return shapes
  }

  const resolveOwningBoard = (
    trace: PcbTrace,
    sourceTrace: SourceTrace | undefined,
    tracePortIds: string[],
  ): PcbBoard | undefined => {
    const directOwner = getBoardOwner(trace)
    if (directOwner) return boardsById.get(directOwner)

    for (const portId of tracePortIds) {
      const port = pcbPortsById.get(portId)
      if (!port) continue
      const portOwner = getBoardOwner(port)
      if (portOwner) return boardsById.get(portOwner)
    }

    for (const sourcePortId of sourceTrace?.connected_source_port_ids ?? []) {
      for (const port of pcbPortsBySourcePortId.get(sourcePortId) ?? []) {
        const portOwner = getBoardOwner(port)
        if (portOwner) return boardsById.get(portOwner)
      }
    }

    return boards[0]
  }

  const resolveConnectedPortsAndComponents = (
    trace: PcbTrace,
    sourceTrace: SourceTrace | undefined,
    routePortIds: string[],
  ) => {
    const portIdSet = new Set<string>(routePortIds)
    for (const sourcePortId of sourceTrace?.connected_source_port_ids ?? []) {
      for (const port of pcbPortsBySourcePortId.get(sourcePortId) ?? []) {
        portIdSet.add(port.pcb_port_id)
      }
    }

    const componentIdSet = new Set<string>()
    if (trace.pcb_component_id) componentIdSet.add(trace.pcb_component_id)
    for (const portId of portIdSet) {
      const port = pcbPortsById.get(portId)
      if (port?.pcb_component_id) componentIdSet.add(port.pcb_component_id)
    }

    return {
      pcbPortIds: Array.from(portIdSet),
      pcbComponentIds: Array.from(componentIdSet),
    }
  }

  const warnings: PcbTraceWarning[] = []

  for (const trace of pcbTraces) {
    if (trace.route.length < 2) continue

    const segments = getPlanarSegments(trace)
    if (segments.length === 0) continue

    const routePortIds = getPcbPortIdsConnectedToTrace(trace)
    const sourceTrace = trace.source_trace_id
      ? sourceTracesById.get(trace.source_trace_id)
      : undefined
    const owningBoard = resolveOwningBoard(trace, sourceTrace, routePortIds)

    const requiredWidth =
      minTraceWidth ??
      getBoardDrcValue(owningBoard, "min_trace_width") ??
      DEFAULT_TRACE_THICKNESS
    if (
      !requiredWidth ||
      !Number.isFinite(requiredWidth) ||
      requiredWidth <= 0
    ) {
      continue
    }

    let undersized:
      | {
          width: number
          center: { x: number; y: number }
        }
      | undefined

    let inlineViaShapesByLayer: Map<LayerRef, Polygon[]> | undefined
    const getInlineViaShapes = (layer: LayerRef): Polygon[] => {
      if (!inlineViaShapesByLayer) {
        inlineViaShapesByLayer = new Map()
        const stack = getLayerStack(owningBoard)
        for (const pt of trace.route) {
          if (
            pt.route_type !== "via" ||
            !Number.isFinite(pt.x) ||
            !Number.isFinite(pt.y) ||
            !Number.isFinite(pt.outer_diameter) ||
            (pt.outer_diameter ?? 0) <= 0
          ) {
            continue
          }
          const shape = new Polygon(
            new Circle(new Point(pt.x, pt.y), pt.outer_diameter! / 2),
          )
          for (const candidateLayer of stack) {
            if (!viaSpansLayer(pt, candidateLayer, stack)) continue
            const existing = inlineViaShapesByLayer.get(candidateLayer) ?? []
            existing.push(shape)
            inlineViaShapesByLayer.set(candidateLayer, existing)
          }
        }
      }
      return inlineViaShapesByLayer.get(layer) ?? []
    }

    for (const seg of segments) {
      if (Math.min(seg.wStart, seg.wEnd) + WIDTH_EPSILON >= requiredWidth) {
        continue
      }

      const length = Math.hypot(seg.x2 - seg.x1, seg.y2 - seg.y1)
      let tLow = 0
      let tHigh = 1
      if (seg.wStart !== seg.wEnd) {
        const tCross = (requiredWidth - seg.wStart) / (seg.wEnd - seg.wStart)
        if (seg.wStart >= requiredWidth) tLow = Math.max(0, tCross)
        if (seg.wEnd >= requiredWidth) tHigh = Math.min(1, tCross)
      }
      if ((tHigh - tLow) * length <= MIN_UNCOVERED_SEGMENT_LENGTH) continue

      const map = getConnMap()
      const traceNet = getTraceNetId(map, trace, sourceTrace)
      const segBox = new Box(
        Math.min(seg.x1, seg.x2) - 1e-6,
        Math.min(seg.y1, seg.y2) - 1e-6,
        Math.max(seg.x1, seg.x2) + 1e-6,
        Math.max(seg.y1, seg.y2) + 1e-6,
      )

      const candidateShapes: Polygon[] = []
      for (const el of getCoverageElementsForLayer(seg.layer)) {
        const elId = getPrimaryId(el)
        if (
          !canElementShieldTrace(map, trace.pcb_trace_id, traceNet, el, elId)
        ) {
          continue
        }
        for (const shape of getElementShapes(el, seg.layer)) {
          if (!shape.isEmpty() && shape.box.intersect(segBox)) {
            candidateShapes.push(shape)
          }
        }
      }
      for (const shape of getInlineViaShapes(seg.layer)) {
        if (!shape.isEmpty() && shape.box.intersect(segBox)) {
          candidateShapes.push(shape)
        }
      }

      const startPt = new Point(seg.x1, seg.y1)
      const endPt = new Point(seg.x2, seg.y2)
      const flattenSeg = new Segment(startPt, endPt)

      const rawCuts = [tLow, tHigh]
      for (const shape of candidateShapes) {
        for (const hit of shape.intersect(flattenSeg)) {
          const t = startPt.distanceTo(hit)[0] / length
          if (t > tLow + GEOMETRY_EPSILON && t < tHigh - GEOMETRY_EPSILON) {
            rawCuts.push(t)
          }
        }
      }
      rawCuts.sort((a, b) => a - b)

      const cuts: number[] = []
      for (const cut of rawCuts) {
        if (
          cuts.length === 0 ||
          cut - cuts[cuts.length - 1] > GEOMETRY_EPSILON
        ) {
          cuts.push(cut)
        }
      }

      for (let k = 0; k < cuts.length - 1; k++) {
        const t0 = cuts[k]
        const t1 = cuts[k + 1]
        if ((t1 - t0) * length <= MIN_UNCOVERED_SEGMENT_LENGTH) continue

        const tm = (t0 + t1) / 2
        const mid = new Point(
          seg.x1 + (seg.x2 - seg.x1) * tm,
          seg.y1 + (seg.y2 - seg.y1) * tm,
        )
        if (candidateShapes.some((shape) => shape.contains(mid))) continue

        const w0 = seg.wStart + (seg.wEnd - seg.wStart) * t0
        const w1 = seg.wStart + (seg.wEnd - seg.wStart) * t1
        const subMinWidth = Math.min(w0, w1)
        if (subMinWidth + WIDTH_EPSILON >= requiredWidth) continue

        if (!undersized || subMinWidth < undersized.width) {
          undersized = {
            width: subMinWidth,
            center: { x: mid.x, y: mid.y },
          }
        }
      }
    }

    if (!undersized) continue

    const { pcbPortIds, pcbComponentIds } = resolveConnectedPortsAndComponents(
      trace,
      sourceTrace,
      routePortIds,
    )
    const traceName = getReadableNameForTrace(circuitJson, trace.pcb_trace_id)

    warnings.push({
      type: "pcb_trace_warning",
      pcb_trace_warning_id: `pcb_trace_min_width_warning_${trace.pcb_trace_id}`,
      warning_type: "pcb_trace_warning",
      message: `Trace [${traceName}] has width ${formatMm(undersized.width)} below the minimum trace width of ${formatMm(requiredWidth)}`,
      center: undersized.center,
      pcb_trace_id: trace.pcb_trace_id,
      source_trace_id: trace.source_trace_id ?? "",
      pcb_component_ids: pcbComponentIds,
      pcb_port_ids: pcbPortIds,
      ...(trace.subcircuit_id ? { subcircuit_id: trace.subcircuit_id } : {}),
    })
  }

  return warnings
}
