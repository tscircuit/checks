import { getReadableNameForElementId as getReadableNameForElement } from "lib/util/get-readable-names"
import {
  getHoleGeometries,
  getTraceHoleClearance,
} from "../check-hole-clearance/common"
import { checkPcbTraceSelfShorts } from "../check-pcb-trace-self-shorts"
import { cju } from "@tscircuit/circuit-json-util"
import { getPrimaryId } from "@tscircuit/circuit-json-util"
import { segmentToBoundsMinDistance } from "@tscircuit/math-utils"
import { segmentToSegmentMinDistance } from "@tscircuit/math-utils"
import type {
  AnyCircuitElement,
  PcbPlatedHole,
  PcbPort,
  PcbSmtPad,
  PcbTraceError,
  PcbKeepoutOverlapWarning,
} from "circuit-json"
import {
  type ConnectivityMap,
  getFullConnectivityMapFromCircuitJson,
} from "circuit-json-to-connectivity-map"
import { addStartAndEndPortIdsIfMissing } from "lib/add-start-and-end-port-ids-if-missing"
import {
  getTraceObstacleClearance,
  isTraceObstacleOverlap,
} from "lib/check-pad-clearance/common"
import {
  type Bounds,
  SpatialObjectIndex,
} from "lib/data-structures/SpatialIndex"
import {
  DEFAULT_TRACE_MARGIN,
  DEFAULT_TRACE_THICKNESS,
  EPSILON,
  getBoardDrcValue,
  getPcbBoard,
} from "lib/drc-defaults"
import { getLayersOfPcbElement } from "../util/getLayersOfPcbElement"
import { getClosestPointBetweenSegmentAndBounds } from "./getClosestPointBetweenSegmentAndBounds"
import { getClosestPointBetweenSegments } from "./getClosestPointBetweenSegments"
import {
  type Collidable,
  type PcbTraceSegment,
  getCollidableBounds,
} from "./getCollidableBounds"
import { getPcbPortIdsConnectedToTraces } from "./getPcbPortIdsConnectedToTraces"

type PcbComponentConnectionElement = PcbPort | PcbSmtPad | PcbPlatedHole

const GAP_TIE_EPSILON = 1e-12

const isWorseViolation = (nextGap: number, currentGap: number): boolean => {
  const nextIsOverlap = isTraceObstacleOverlap(nextGap)
  const currentIsOverlap = isTraceObstacleOverlap(currentGap)
  if (nextIsOverlap !== currentIsOverlap) return nextIsOverlap
  return nextGap < currentGap - GAP_TIE_EPSILON
}

type RecordedDiagnostic = {
  index: number
  gap: number
  primaryTraceId?: string
}

const getPcbComponentConnectionElementId = (
  element: PcbComponentConnectionElement,
): string => {
  if (element.type === "pcb_port") return element.pcb_port_id
  if (element.type === "pcb_smtpad") return element.pcb_smtpad_id
  return element.pcb_plated_hole_id
}

export function checkEachPcbTraceNonOverlapping(
  circuitJson: AnyCircuitElement[],
  {
    connMap,
    minClearance,
  }: {
    connMap?: ConnectivityMap
    minClearance?: number
  } = {},
): (PcbTraceError | PcbKeepoutOverlapWarning)[] {
  const errors: (PcbTraceError | PcbKeepoutOverlapWarning)[] =
    checkPcbTraceSelfShorts(circuitJson)
  addStartAndEndPortIdsIfMissing(circuitJson)
  connMap ??= getFullConnectivityMapFromCircuitJson(circuitJson)
  const board = getPcbBoard(circuitJson)
  minClearance ??=
    getBoardDrcValue(board, "min_trace_to_pad_edge_clearance") ??
    DEFAULT_TRACE_MARGIN

  const pcbTraces = cju(circuitJson).pcb_trace.list()
  const pcbTraceSegments = pcbTraces.flatMap((pcbTrace) => {
    const segments: PcbTraceSegment[] = []
    for (let i = 0; i < pcbTrace.route.length - 1; i++) {
      const p1 = pcbTrace.route[i]
      const p2 = pcbTrace.route[i + 1]
      if (
        (p1.route_type !== "wire" && p1.route_type !== "via") ||
        (p2.route_type !== "wire" && p2.route_type !== "via")
      )
        continue
      const wire = p1.route_type === "wire" ? p1 : p2
      if (wire.route_type !== "wire") continue
      if (
        p1.route_type === "wire" &&
        p2.route_type === "wire" &&
        p1.layer !== p2.layer
      )
        continue
      segments.push({
        type: "pcb_trace_segment",
        pcb_trace_id: pcbTrace.pcb_trace_id,
        _pcbTrace: pcbTrace,
        // A wire owns the outgoing segment; the next wire can start a wider
        // segment without widening this one. Keep this segment's taper bounds.
        thickness: Math.max(
          wire.width ?? DEFAULT_TRACE_THICKNESS,
          wire.start_width ?? 0,
          wire.end_width ?? 0,
        ),
        layer: wire.layer,
        x1: p1.x,
        y1: p1.y,
        x2: p2.x,
        y2: p2.y,
      } as PcbTraceSegment)
    }
    return segments
  })
  const pcbSmtPads = cju(circuitJson).pcb_smtpad.list()
  const pcbPlatedHoles = cju(circuitJson).pcb_plated_hole.list()
  const pcbPorts = cju(circuitJson).pcb_port.list()
  const pcbHoles = cju(circuitJson).pcb_hole.list()
  const holeGeometryById = new Map(
    getHoleGeometries(circuitJson).map((geometry) => [
      geometry.elementId,
      geometry,
    ]),
  )
  const pcbVias = cju(circuitJson).pcb_via.list()
  const pcbKeepouts = cju(circuitJson)
    .pcb_keepout.list()
    .filter((keepout) => !keepout.allow_traces)

  const pcbComponentConnectionElements: PcbComponentConnectionElement[] = [
    ...pcbPorts,
    ...pcbSmtPads,
    ...pcbPlatedHoles,
  ]
  const excludedConnectionIdsByKeepoutId = new Map<string, string[]>()
  for (const keepout of pcbKeepouts) {
    const excludedPcbComponentIds = new Set(
      keepout.excluded_pcb_component_ids ?? [],
    )
    if (excludedPcbComponentIds.size === 0) continue

    excludedConnectionIdsByKeepoutId.set(
      keepout.pcb_keepout_id,
      pcbComponentConnectionElements
        .filter(
          (element) =>
            element.pcb_component_id &&
            excludedPcbComponentIds.has(element.pcb_component_id),
        )
        .map(getPcbComponentConnectionElementId),
    )
  }

  const allObjects: Collidable[] = [
    ...pcbTraceSegments,
    ...pcbSmtPads,
    ...pcbPlatedHoles,
    ...pcbHoles,
    ...pcbVias,
    ...pcbKeepouts,
  ]

  const spatialIndex = new SpatialObjectIndex<Collidable>({
    objects: allObjects,
    getBounds: getCollidableBounds,
  })

  const getReadableName = (id: string) =>
    getReadableNameForElement(circuitJson, id)

  const constructErrorMessage = (
    traceName: string,
    otherName: string,
    gap: number,
  ) => {
    if (isTraceObstacleOverlap(gap)) {
      return `PCB trace ${traceName} overlaps with ${otherName} (accidental contact)`
    }

    return `PCB trace ${traceName} is too close to ${otherName} (gap: ${gap.toFixed(3)}mm)`
  }

  const recordedByKey = new Map<string, RecordedDiagnostic>()

  const upsertDiagnostic = (
    key: string,
    gap: number,
    diagnostic: PcbTraceError | PcbKeepoutOverlapWarning,
    primaryTraceId?: string,
  ) => {
    const existing = recordedByKey.get(key)
    if (existing) {
      errors[existing.index] = diagnostic
      existing.gap = gap
      return
    }
    recordedByKey.set(key, {
      index: errors.length,
      gap,
      primaryTraceId,
    })
    errors.push(diagnostic)
  }

  // For each segment, check it if overlaps with anything collidable
  for (const segmentA of pcbTraceSegments) {
    const requiredMargin = minClearance
    const bounds = getCollidableBounds(segmentA)
    const nearbyObjects = spatialIndex.getObjectsInBounds(
      bounds,
      requiredMargin + segmentA.thickness / 2,
    )
    if (segmentA.x1 === segmentA.x2 && segmentA.y1 === segmentA.y2) continue

    for (const obj of nearbyObjects) {
      // ignore obstacles not on the trace's layer (except vias)
      if (!getLayersOfPcbElement(obj).includes(segmentA.layer)) {
        continue
      }
      if (
        obj.type === "pcb_keepout" &&
        (excludedConnectionIdsByKeepoutId.get(obj.pcb_keepout_id) ?? []).some(
          (connectionId) =>
            connMap.areIdsConnected(segmentA.pcb_trace_id, connectionId),
        )
      ) {
        continue
      }
      if (obj.type === "pcb_trace_segment") {
        const segmentB = obj

        if (segmentA.layer !== segmentB.layer) continue

        // Check if the segments are overlapping
        if (
          connMap.areIdsConnected(segmentA.pcb_trace_id, segmentB.pcb_trace_id)
        )
          continue

        const gap =
          segmentToSegmentMinDistance(
            { x: segmentA.x1, y: segmentA.y1 },
            { x: segmentA.x2, y: segmentA.y2 },
            { x: segmentB.x1, y: segmentB.y1 },
            { x: segmentB.x2, y: segmentB.y2 },
          ) -
          segmentA.thickness / 2 -
          segmentB.thickness / 2
        if (gap > minClearance - EPSILON) continue

        const pairKey =
          segmentA.pcb_trace_id < segmentB.pcb_trace_id
            ? `trace:${segmentA.pcb_trace_id}\0${segmentB.pcb_trace_id}`
            : `trace:${segmentB.pcb_trace_id}\0${segmentA.pcb_trace_id}`
        const existing = recordedByKey.get(pairKey)
        if (existing && !isWorseViolation(gap, existing.gap)) continue

        const primaryTrace =
          existing?.primaryTraceId === segmentB.pcb_trace_id
            ? segmentB._pcbTrace
            : segmentA._pcbTrace
        const otherTrace =
          existing?.primaryTraceId === segmentB.pcb_trace_id
            ? segmentA._pcbTrace
            : segmentB._pcbTrace
        const pcb_trace_error_id = `overlap_${primaryTrace.pcb_trace_id}_${otherTrace.pcb_trace_id}`

        upsertDiagnostic(
          pairKey,
          gap,
          {
            type: "pcb_trace_error",
            error_type: "pcb_trace_error",
            message: constructErrorMessage(
              getReadableName(primaryTrace.pcb_trace_id),
              getReadableName(otherTrace.pcb_trace_id),
              gap,
            ),
            pcb_trace_id: primaryTrace.pcb_trace_id,
            source_trace_id: "",
            pcb_trace_error_id,
            pcb_component_ids: [],
            center: getClosestPointBetweenSegments(segmentA, segmentB),
            pcb_port_ids: getPcbPortIdsConnectedToTraces([
              primaryTrace,
              otherTrace,
            ]),
          },
          primaryTrace.pcb_trace_id,
        )
        continue
      }

      const primaryObjId = getPrimaryId(obj as any)
      if (
        connMap.areIdsConnected(
          segmentA.pcb_trace_id,
          "pcb_trace_id" in obj ? (obj.pcb_trace_id as string) : primaryObjId,
        )
      )
        continue

      if (
        obj.type === "pcb_smtpad" ||
        obj.type === "pcb_plated_hole" ||
        obj.type === "pcb_via"
      ) {
        const { gap, center } = getTraceObstacleClearance(segmentA, obj)
        if (!isTraceObstacleOverlap(gap)) continue

        const pcb_trace_error_id = `overlap_${segmentA.pcb_trace_id}_${primaryObjId}`
        const key = `obstacle:${segmentA.pcb_trace_id}\0${primaryObjId}`
        const existing = recordedByKey.get(key)
        if (existing && !isWorseViolation(gap, existing.gap)) continue
        upsertDiagnostic(key, gap, {
          type: "pcb_trace_error",
          error_type: "pcb_trace_error",
          message: constructErrorMessage(
            getReadableName(segmentA.pcb_trace_id),
            `${obj.type} "${getReadableName(primaryObjId)}"`,
            gap,
          ),
          pcb_trace_id: segmentA.pcb_trace_id,
          center,
          source_trace_id: "",
          pcb_trace_error_id,
          pcb_component_ids: [
            "pcb_component_id" in obj
              ? (obj.pcb_component_id as string)
              : undefined,
          ].filter(Boolean) as string[],
          pcb_port_ids: [
            ...getPcbPortIdsConnectedToTraces([segmentA._pcbTrace]),
            "pcb_port_id" in obj ? obj.pcb_port_id : undefined,
          ].filter(Boolean) as string[],
        })
        continue
      }

      if (obj.type === "pcb_hole") {
        const { gap, center } = getTraceHoleClearance(
          segmentA,
          holeGeometryById.get(obj.pcb_hole_id)!,
        )
        if (!isTraceObstacleOverlap(gap)) continue
        const pcb_trace_error_id = `overlap_${segmentA.pcb_trace_id}_${primaryObjId}`
        const key = `obstacle:${segmentA.pcb_trace_id}\0${primaryObjId}`
        const existing = recordedByKey.get(key)
        if (existing && !isWorseViolation(gap, existing.gap)) continue
        upsertDiagnostic(key, gap, {
          type: "pcb_trace_error",
          error_type: "pcb_trace_error",
          message: constructErrorMessage(
            getReadableName(segmentA.pcb_trace_id),
            `${obj.type} "${getReadableName(primaryObjId)}"`,
            gap,
          ),
          pcb_trace_id: segmentA.pcb_trace_id,
          source_trace_id: segmentA._pcbTrace.source_trace_id ?? "",
          pcb_trace_error_id,
          pcb_component_ids: obj.pcb_component_id ? [obj.pcb_component_id] : [],
          pcb_port_ids: getPcbPortIdsConnectedToTraces([segmentA._pcbTrace]),
          center,
        })
        continue
      }

      // Handle generic case of hitting the bounds of any collidable obstacle
      // using the bounds of the collidable obstacle
      const gap =
        segmentToBoundsMinDistance(
          { x: segmentA.x1, y: segmentA.y1 },
          { x: segmentA.x2, y: segmentA.y2 },
          getCollidableBounds(obj),
        ) -
        segmentA.thickness / 2
      if (gap + EPSILON < requiredMargin) {
        const pcb_trace_error_id = `overlap_${segmentA.pcb_trace_id}_${primaryObjId}`
        const key = `obstacle:${segmentA.pcb_trace_id}\0${primaryObjId}`
        const existing = recordedByKey.get(key)
        if (existing && !isWorseViolation(gap, existing.gap)) continue
        if (obj.type === "pcb_keepout" && obj.warning_only) {
          upsertDiagnostic(key, gap, {
            type: "pcb_keepout_overlap_warning",
            warning_type: "pcb_keepout_overlap_warning",
            pcb_keepout_overlap_warning_id: `pcb_keepout_overlap_warning_${pcb_trace_error_id}`,
            pcb_keepout_id: obj.pcb_keepout_id,
            pcb_trace_ids: [segmentA.pcb_trace_id],
            message: `PCB trace ${getReadableName(segmentA.pcb_trace_id)} violates advisory PCB keepout "${getReadableNameForElement(circuitJson, obj.pcb_keepout_id)}"`,
            center: getClosestPointBetweenSegmentAndBounds(
              segmentA,
              getCollidableBounds(obj),
            ),
            subcircuit_id:
              segmentA._pcbTrace.subcircuit_id ?? obj.subcircuit_id,
          })
          continue
        }
        upsertDiagnostic(key, gap, {
          type: "pcb_trace_error",
          error_type: "pcb_trace_error",
          message: constructErrorMessage(
            getReadableName(segmentA.pcb_trace_id),
            `${obj.type} "${getReadableName(getPrimaryId(obj))}"`,
            gap,
          ),
          pcb_trace_id: segmentA.pcb_trace_id,
          source_trace_id: "",
          pcb_trace_error_id,
          pcb_component_ids: [
            "pcb_component_id" in obj ? obj.pcb_component_id : undefined,
          ].filter(Boolean) as string[],
          center: getClosestPointBetweenSegmentAndBounds(
            segmentA,
            getCollidableBounds(obj),
          ),
          pcb_port_ids: [
            ...getPcbPortIdsConnectedToTraces([segmentA._pcbTrace]),
            "pcb_port_id" in obj ? obj.pcb_port_id : undefined,
          ].filter(Boolean) as string[],
        })
      }
    }
  }
  return errors
}
